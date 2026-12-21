// Accounts: services, quotes, tax invoices, credit notes, payments received, expenses and bills, recurring invoices and the reports.
// Credit notes (decision 247): against one issued invoice, full or part; issuing one lowers the invoice's balance ("applied"), and what is
// beyond the open balance is owed back to the client until a refund is recorded. They lower revenue, VAT and fees in the period issued.
// The ledger of record stays in Zoho Books: this module raises the documents, chases the money and exports CSV for import.
// Money is AED rounded to the fils with kit.round2. VAT is worked out per line (5% unless the line says otherwise);
// government fees passed through at cost are outside the scope of VAT and shown on their own line of the totals.
const CATEGORIES = ["Government fees", "Rent and office", "Salaries and staff", "Marketing", "Software and subscriptions", "Travel and transport", "Professional fees",
  "Bank charges", "Telecoms and utilities", "Meals and entertainment", "Equipment", "Other"];
const METHODS = ["bank-transfer", "card", "cash", "cheque", "payment-link", "other"];
const GOV = "Government fees", PREFIX = { shortlist: "SL", atc: "ATC", loosegravel360: "LG", brickandmortarglobal: "BMG" }, NAME = { shortlist: "Shortlist", atc: "Africa Trade Connect", loosegravel360: "LooseGravel360", brickandmortarglobal: "Brick & Mortar Global" };
const YES = [true, 1, "1", "true", "on", "yes"];
const str = { type: ["string", "null"] }, numb = { type: ["number", "null"] };
const daysFrom = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const fmt = (n, cur = "AED") => `${cur} ${Number(n || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const words = (s) => String(s || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !["llc", "fze", "fzco", "ltd", "the", "and", "trading", "general"].includes(w));
const currency = (kit, entity) => kit.setting(entity, "company.currency", "AED") || "AED";
const marks = (list) => list.map(() => "?").join(",") || "''";
/** `n` months on, on the anchor day (default: the date's own day), or the month's last day when it is shorter: a retainer on the 31st stays at month end. */
function addMonths(date, n, anchor) {
  const [y, m, d] = date.split("-").map(Number), first = new Date(Date.UTC(y, m - 1 + n, 1)), last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(+anchor || d, last)).padStart(2, "0")}`;
}
const EVERY = { month: 1, quarter: 3, year: 12 };
/** A three-letter currency code, or null. */
const curCode = (v) => { const c = String(v ?? "").trim().toUpperCase(); return /^[A-Z]{3}$/.test(c) ? c : null; };
const RECENT_DAYS = 7; // a reminder sent within this many days is not sent again
const monthName = (ym) => new Date(ym + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

// ---------- lines and totals ----------
function cleanLines(kit, json, entity) {
  const list = typeof json === "string" ? kit.parse(json, null) : json ?? [];
  if (!Array.isArray(list)) kit.fail(400, "Lines must be a list");
  if (list.length > 100) kit.fail(400, "A document can have up to 100 lines");
  return list.map((l) => {
    const svc = l?.service_id ? kit.sql.all("SELECT * FROM services WHERE id = ? AND entity = ?", +l.service_id, entity)[0] : null;
    const description = String(l?.description || svc?.name || "").trim().slice(0, 500) || kit.fail(400, "Every line needs a description");
    const blank = (v) => v == null || v === "";
    const qty = blank(l.qty) ? 1 : Number(l.qty), unit_price = blank(l.unit_price) ? Number(svc?.price ?? 0) : Number(l.unit_price);
    if (!(qty > 0) || !Number.isFinite(unit_price)) kit.fail(400, `"${description.slice(0, 40)}": quantity and price must be numbers`);
    const gov_fee = blank(l.gov_fee) ? !!svc?.gov_fee : YES.includes(l.gov_fee);
    const vat_rate = gov_fee ? 0 : blank(l.vat_rate) ? Number(svc?.vat_rate ?? 5) : Number(l.vat_rate);
    if (!(vat_rate >= 0 && vat_rate <= 100)) kit.fail(400, `"${description.slice(0, 40)}": the VAT rate must be between 0 and 100`);
    const net = kit.round2(qty * unit_price), vat = kit.round2(net * vat_rate / 100);
    return { service_id: svc?.id ?? null, service: svc?.name ?? (l.service ? String(l.service).slice(0, 200) : null), description, qty, unit_price, vat_rate, gov_fee, net, vat, total: kit.round2(net + vat) };
  });
}
function totals(kit, lines) {
  const sum = (f, keep) => kit.round2(lines.filter(keep).reduce((n, l) => n + l[f], 0));
  const subtotal = sum("net", (l) => !l.gov_fee), gov_fees = sum("net", (l) => l.gov_fee), vat = sum("vat", () => true), total = kit.round2(subtotal + gov_fees + vat);
  if (total < 0) kit.fail(400, "The total cannot be below zero");
  return { lines: JSON.stringify(lines), subtotal, gov_fees, vat, total };
}
const clientName = (kit, id, entity) => { try { return kit.sql.all("SELECT name FROM clients WHERE id = ? AND entity = ?", +id, entity)[0]?.name || null; } catch { return null; } }; // the clients module may not be there
function number(kit, kind, entity, date) {
  const year = date.slice(0, 4), pre = kit.setting(entity, `accounts.${kind}_prefix`, { invoice: "INV", quote: "QUO", credit: "CN" }[kind]);
  return `${pre}-${PREFIX[entity]}-${year}-${String(kit.nextNumber(`${kind}.${entity}.${year}`)).padStart(4, "0")}`;
}
/** Shared by quotes and invoices: number on creation, totals whenever the lines change. Status and money columns are never set by a caller. */
const prepareDoc = (kind) => (kit, row, before) => {
  const entity = before?.entity || row.entity;
  if (before?.status === "void") kit.fail(400, "A void invoice cannot be changed");
  if (before && kind === "invoice" && before.status !== "draft") { // a tax invoice that went out keeps its date, buyer and currency (void it and raise a new one)
    for (const f of ["issue_date", "bill_to", "bill_trn", "bill_address", "currency"]) if (row[f] !== undefined && (row[f] ?? null) !== (before[f] ?? null)) kit.fail(400, `The ${f.replace(/_/g, " ")} of an invoice that went out cannot change. Void it and raise a new one.`);
  }
  if (row.currency !== undefined) { if (before && before.status !== "draft") delete row.currency; else row.currency = curCode(row.currency) || (row.currency == null ? currency(kit, entity) : kit.fail(400, "The currency is a three-letter code, e.g. AED or USD")); }
  if (row.lines !== undefined || !before) {
    if (before && kind === "invoice" && before.status !== "draft") kit.fail(400, "Only a draft can have its lines changed. Void this invoice and raise a new one.");
    Object.assign(row, totals(kit, cleanLines(kit, row.lines, entity)));
  }
  if (!before) {
    row.issue_date ??= kit.today;
    row.number = number(kit, kind, entity, row.issue_date);
    row.currency = row.currency || currency(kit, entity); row.status = "draft";
    if (row.client_id && !row.bill_to) row.bill_to = clientName(kit, row.client_id, entity);
    if (!row.bill_to) kit.fail(400, "Say who this is for (bill to)");
    if (kind === "invoice") row.due_date ??= kit.addDays(row.issue_date, +kit.setting(entity, "accounts.terms_days", 14) || 0);
    else row.valid_until ??= kit.addDays(row.issue_date, 30);
  }
  if (kind === "invoice") {
    const due = row.due_date ?? before?.due_date, issued = row.issue_date ?? before?.issue_date;
    if (due && issued && due < issued) kit.fail(400, "The due date cannot be before the invoice date");
    if (row.total !== undefined) row.balance = kit.round2(row.total - (before?.paid || 0) - (before?.credited || 0));
  }
};

// ---------- invoices and the money received against them ----------
/** Makes an invoice's paid, balance and status agree with its payments. The payments table is the truth. */
function settle(kit, id, skip = 0) {
  const inv = kit.sql.all("SELECT * FROM invoices WHERE id = ?", +id)[0];
  if (!inv || inv.status === "void") return inv || null;
  const paid = kit.round2(kit.sql.all("SELECT COALESCE(SUM(amount), 0) AS n FROM payments WHERE invoice_id = ? AND id != ?", inv.id, +skip)[0].n);
  const credited = kit.round2(kit.sql.all("SELECT COALESCE(SUM(applied), 0) AS n FROM credit_notes WHERE invoice_id = ? AND status = 'issued'", inv.id)[0].n), balance = kit.round2(inv.total - paid - credited);
  const status = paid > 0 && balance <= 0 ? "paid" : credited > 0 && balance <= 0 ? "credited" : paid > 0 ? "part-paid" : inv.status === "draft" ? "draft" : "sent";
  if (paid === inv.paid && credited === (inv.credited || 0) && balance === inv.balance && status === inv.status) return inv;
  kit.sql.run("UPDATE invoices SET paid = ?, credited = ?, balance = ?, status = ?, updated_at = ? WHERE id = ?", paid, credited, balance, status, kit.now(), inv.id);
  kit.log("settle", "invoices", inv.id, inv.entity, { paid: inv.paid, credited: inv.credited || 0, balance: inv.balance, status: inv.status }, { paid, credited, balance, status }, "accounts");
  return { ...inv, paid, credited, balance, status };
}
/** Heals invoices whose payments were removed behind the module's back (the kernel's Undo deletes a row directly). */
function reconcile(kit) {
  for (const r of kit.sql.all(`SELECT i.id FROM invoices i WHERE i.status != 'void' AND (ROUND(i.paid * 100) != ROUND(COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id = i.id), 0) * 100)
      OR ROUND(i.credited * 100) != ROUND(COALESCE((SELECT SUM(applied) FROM credit_notes c WHERE c.invoice_id = i.id AND c.status = 'issued'), 0) * 100))`)) settle(kit, r.id);
}
function mark(kit, inv, set, action) {
  kit.sql.run(`UPDATE invoices SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), kit.now(), inv.id);
  kit.log(action, "invoices", inv.id, inv.entity, Object.fromEntries(Object.keys(set).map((k) => [k, inv[k] ?? null])), set, "accounts");
  return kit.get("invoices", inv.id);
}
const overdueDays = (inv, today) => (["sent", "part-paid"].includes(inv.status) && inv.due_date && inv.due_date < today ? daysFrom(inv.due_date, today) : 0);
const stageOf = (days) => (days >= 30 ? 3 : days >= 14 ? 2 : days >= 3 ? 1 : 0);
/** The wording that goes to a client: stage 0 sends the invoice, 1 to 3 are the reminders (3, 14 and 30 days late). */
function message(kit, inv, stage = 0) {
  const from = kit.setting(inv.entity, "company.legal_name", NAME[inv.entity]), amount = fmt(stage ? inv.balance : inv.total, inv.currency), days = overdueDays(inv, kit.today);
  const due = new Date(inv.due_date + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const bank = kit.setting(inv.entity, "company.bank", ""), pay = bank ? `\n\nPayment details:\n${bank}` : "";
  const text = [
    [`Invoice ${inv.number} from ${from}`, `Please find our invoice ${inv.number} for ${amount}, due on ${due}. Please quote the invoice number with your payment.${pay}\n\nThank you for working with us.`],
    [`A gentle reminder: invoice ${inv.number}`, `This is a gentle reminder that invoice ${inv.number} for ${amount} was due on ${due}. If you have already paid, thank you, and please ignore this note.${pay}`],
    [`Invoice ${inv.number} is ${days} days past due`, `Our records show that invoice ${inv.number} for ${amount} is now ${days} days past its due date of ${due}. Could you let us know when we can expect payment, or whether anything is holding it up? We are glad to help.${pay}`],
    [`Invoice ${inv.number}: payment needed this week`, `Invoice ${inv.number} for ${amount} is now ${days} days overdue. Please arrange payment this week, or call us so that we can agree a way forward together.${pay}`],
  ][stage];
  return { to: inv.bill_email || null, subject: text[0], body: `Dear ${inv.bill_to},\n\n${text[1]}\n\nKind regards,\n${from}` };
}
function queueMessage(kit, inv, msg, title) {
  return kit.outbox.add("accounts.message", { entity: inv.entity, title, payload: { ...msg, invoice: inv.number }, ref_type: "invoice", ref_id: inv.id, area: "accounts" });
}
const openInvoice = (kit, id, entity) => { const inv = kit.sql.all("SELECT * FROM invoices WHERE id = ?", +id)[0]; if (!inv || inv.entity !== entity) kit.fail(400, "The invoice in this proposal no longer exists"); return inv; };

/** What can still be credited on an invoice: its total less the credit notes already issued (and other drafts are not counted). */
const creditRoom = (kit, inv, skip = 0) => kit.round2(inv.total - kit.sql.all("SELECT COALESCE(SUM(total), 0) AS n FROM credit_notes WHERE invoice_id = ? AND status = 'issued' AND id != ?", inv.id, +skip)[0].n);
const DOC = ["entity", "client_id", "deal_id", "bill_to", "bill_address", "bill_trn", "bill_email", "reference", "issue_date", "lines", "notes", "currency"];
const resources = {
  services: { fields: ["entity", "name", "description", "price", "vat_rate", "gov_fee", "active"], required: ["name"], order: "active DESC, name", numbers: ["price", "vat_rate"], bools: ["gov_fee", "active"],
    filters: ["active", "gov_fee"], search: ["name", "description"], write: ["owner", "manager"],
    prepare: (kit, row, before) => { if (row.price != null) row.price = kit.round2(row.price); if (row.price < 0) kit.fail(400, "The price cannot be below zero");
      if (row.gov_fee ?? before?.gov_fee) row.vat_rate = 0; else if (row.vat_rate != null && !(row.vat_rate >= 0 && row.vat_rate <= 100)) kit.fail(400, "The VAT rate must be between 0 and 100"); } },
  quotes: { fields: [...DOC, "valid_until", "status"], order: "id DESC", enums: { status: ["draft", "sent", "accepted", "declined"] }, dates: ["issue_date", "valid_until"], numbers: ["client_id", "deal_id"], json: ["lines"],
    filters: ["status", "client_id", "deal_id"], search: ["number", "bill_to"],
    prepare: (kit, row, before) => { const status = row.status; if (before?.invoice_id && row.lines !== undefined) kit.fail(400, "This quote is already invoiced"); prepareDoc("quote")(kit, row, before); if (!before && status) row.status = status; },
    actions: {
      "to-invoice": (kit, q, body) => kit.atomic(() => {
        if (q.invoice_id) kit.fail(409, "This quote is already invoiced");
        if (q.status === "declined") kit.fail(400, "A declined quote cannot be invoiced");
        const invoice = kit.create("invoices", { ...Object.fromEntries(DOC.filter((f) => !["issue_date", "notes"].includes(f)).map((f) => [f, q[f]])), notes: q.notes, due_date: body?.due_date, quote_id: q.id });
        kit.sql.run("UPDATE quotes SET status = 'accepted', invoice_id = ?, updated_at = ? WHERE id = ?", invoice.id, kit.now(), q.id);
        kit.log("to-invoice", "quotes", q.id, q.entity, { status: q.status }, { status: "accepted", invoice_id: invoice.id }, "accounts");
        return { invoice, record: kit.get("quotes", q.id) };
      }),
    } },
  invoices: { fields: [...DOC, "due_date", "quote_id", "recurring_id"], order: "id DESC", dates: ["issue_date", "due_date"], numbers: ["client_id", "deal_id", "quote_id", "recurring_id"], json: ["lines"],
    filters: ["status", "client_id", "deal_id"], search: ["number", "bill_to", "reference"],
    prepare: prepareDoc("invoice"), after: (kit, rec) => { settle(kit, rec.id); },
    shape: (rec, kit) => ({ ...rec, overdue_days: overdueDays(rec, kit.today) }),
    beforeDelete: (kit, inv) => { if (inv.status !== "draft" || inv.paid > 0) kit.fail(400, "Only an unpaid draft can be deleted. Void the invoice instead, so the numbering stays complete."); },
    actions: {
      /** A person marks the invoice as sent (they print or attach it themselves) and gets the wording to send with it. */
      send: (kit, inv) => { if (inv.status === "void") kit.fail(400, "This invoice is void"); if (!(inv.total > 0)) kit.fail(400, "Add at least one line first");
        const record = inv.status === "draft" ? mark(kit, inv, { status: "sent", sent_at: kit.now() }, "send") : inv; return { record, message: message(kit, record, 0) }; },
      remind: (kit, inv) => { const days = overdueDays(inv, kit.today); if (!days) kit.fail(400, "This invoice is not overdue"); return { stage: Math.max(1, stageOf(days)), message: message(kit, inv, Math.max(1, stageOf(days))) }; },
      void: (kit, inv, body) => { kit.canWrite(["owner", "manager"]); if (inv.paid > 0) kit.fail(400, "Remove its payments first"); if (inv.status === "void") kit.fail(409, "Already void");
        if (kit.sql.all("SELECT 1 FROM credit_notes WHERE invoice_id = ? AND status != 'void'", inv.id).length) kit.fail(400, "Void or delete its credit notes first");
        const reason = String(body?.reason || "").trim().slice(0, 500) || kit.fail(400, "A reason is needed");
        kit.sql.run("UPDATE expenses SET billed_invoice_id = NULL WHERE billed_invoice_id = ?", inv.id);
        return { record: mark(kit, inv, { status: "void", balance: 0, void_reason: reason }, "void") }; },
      pay: (kit, inv, body) => kit.atomic(() => { const payment = kit.create("payments", { ...body, invoice_id: inv.id, entity: inv.entity }); return { payment, record: kit.get("invoices", inv.id) }; }),
      /** Puts billable expenses on a draft invoice: government fees at cost with no VAT, everything else net of VAT plus 5%. */
      "add-expenses": (kit, inv, body) => kit.atomic(() => {
        const ids = (Array.isArray(body?.expense_ids) ? body.expense_ids : []).map(Number).filter(Boolean); if (!ids.length) kit.fail(400, "Choose at least one expense");
        const list = kit.sql.all(`SELECT * FROM expenses WHERE id IN (${marks(ids)}) AND entity = ? AND billable = 1 AND billed_invoice_id IS NULL`, ...ids, inv.entity);
        if (list.length !== ids.length) kit.fail(400, "One of those expenses is not billable or is already on an invoice");
        const record = kit.update("invoices", inv.id, { lines: [...inv.lines, ...list.map((e) => { const gov = e.category === GOV;
          return { description: `${e.description || e.vendor}${gov ? " (government fee, at cost)" : ""}`, qty: 1, unit_price: gov ? e.amount : kit.round2(e.amount - e.vat), gov_fee: gov, vat_rate: gov ? 0 : 5 }; })] });
        kit.sql.run(`UPDATE expenses SET billed_invoice_id = ?, updated_at = ? WHERE id IN (${marks(ids)})`, inv.id, kit.now(), ...ids);
        return { record };
      }),
    } },
  payments: { fields: ["entity", "invoice_id", "date", "amount", "method", "reference", "payer", "notes", "file_id"], required: ["invoice_id", "amount"], order: "date DESC, id DESC", enums: { method: METHODS }, dates: ["date"],
    numbers: ["invoice_id", "amount", "file_id"], filters: ["invoice_id", "method"], search: ["reference", "payer"], defaults: { method: "bank-transfer" },
    prepare: (kit, row, before) => {
      if (before) { delete row.amount; delete row.invoice_id; return; } // to correct an amount, remove the payment and record it again
      const inv = settle(kit, row.invoice_id);
      if (!inv || !kit.mine.includes(inv.entity)) kit.fail(400, "That invoice does not exist");
      if (inv.status === "void") kit.fail(400, "This invoice is void");
      row.entity = inv.entity; row.amount = kit.round2(row.amount); row.date ??= kit.today;
      if (!(row.amount > 0)) kit.fail(400, "The amount must be more than zero");
      if (row.amount > kit.round2(inv.total - inv.paid - (inv.credited || 0))) kit.fail(400, `That is more than the balance of ${fmt(kit.round2(inv.total - inv.paid - (inv.credited || 0)), inv.currency)}`);
    },
    after: (kit, rec) => { settle(kit, rec.invoice_id); },
    beforeDelete: (kit, rec) => { settle(kit, rec.invoice_id, rec.id); } },
  /** Credit notes: drafts change; issuing applies them to the invoice; what is beyond its open balance is owed back until refunded. */
  "credit-notes": { table: "credit_notes", fields: ["entity", "invoice_id", "issue_date", "reason", "lines", "notes"], required: ["invoice_id"], order: "id DESC", dates: ["issue_date"],
    numbers: ["invoice_id"], json: ["lines"], filters: ["status", "invoice_id", "client_id"], search: ["number", "bill_to", "reason"],
    prepare: (kit, row, before) => {
      if (before && before.status !== "draft") kit.fail(400, "An issued credit note never changes. Void it and raise a new one.");
      if (before && row.invoice_id !== undefined && +row.invoice_id !== before.invoice_id) kit.fail(400, "A credit note stays with its invoice");
      const inv = settle(kit, before?.invoice_id ?? row.invoice_id);
      if (!inv || !kit.mine.includes(inv.entity)) kit.fail(400, "That invoice does not exist");
      if (["draft", "void"].includes(inv.status)) kit.fail(400, inv.status === "void" ? "This invoice is void" : "Only an invoice that went out can be credited; change the draft instead");
      if (!before) {
        Object.assign(row, { entity: inv.entity, client_id: inv.client_id, bill_to: inv.bill_to, bill_address: inv.bill_address, bill_trn: inv.bill_trn, currency: inv.currency, status: "draft", applied: 0, refunded: 0 });
        row.issue_date ??= kit.today; row.number = number(kit, "credit", inv.entity, row.issue_date);
        if (row.issue_date < inv.issue_date) kit.fail(400, "A credit note cannot be dated before its invoice");
        if (row.lines === undefined || (Array.isArray(row.lines) && !row.lines.length)) row.lines = kit.parse(inv.lines, []); // a full credit by default
      }
      if (row.reason !== undefined || !before) row.reason = String(row.reason ?? before?.reason ?? "").trim().slice(0, 500) || kit.fail(400, "Say why the invoice is credited");
      if (row.lines !== undefined) { Object.assign(row, totals(kit, cleanLines(kit, row.lines, inv.entity))); if (!(row.total > 0)) kit.fail(400, "Add at least one line"); }
      const room = creditRoom(kit, inv, before?.id), total = row.total ?? before?.total;
      if (total > room) kit.fail(400, `That is more than can still be credited on ${inv.number}: ${fmt(room, inv.currency)}`);
    },
    shape: (rec, kit) => ({ ...rec, to_refund: kit.round2((rec.total || 0) - (rec.applied || 0) - (rec.refunded || 0)), invoice_number: kit.sql.all("SELECT number FROM invoices WHERE id = ?", rec.invoice_id)[0]?.number || null }),
    beforeDelete: (kit, c) => { if (c.status !== "draft") kit.fail(400, "Only a draft credit note can be deleted. Void an issued one instead, so the numbering stays complete."); },
    actions: {
      /** Issue it: it is applied to what is still open on the invoice; the rest is owed back to the client. */
      issue: (kit, c) => kit.atomic(() => {
        kit.canWrite(); if (c.status !== "draft") kit.fail(409, "Already issued");
        const inv = settle(kit, c.invoice_id); if (["draft", "void"].includes(inv.status)) kit.fail(400, "This invoice cannot be credited now");
        if (c.total > creditRoom(kit, inv, c.id)) kit.fail(400, `That is more than can still be credited on ${inv.number}`);
        const applied = kit.round2(Math.min(c.total, Math.max(0, inv.balance)));
        kit.sql.run("UPDATE credit_notes SET status = 'issued', applied = ?, issued_at = ?, updated_at = ? WHERE id = ?", applied, kit.now(), kit.now(), c.id);
        kit.log("issue", "credit-notes", c.id, c.entity, { status: "draft" }, { status: "issued", applied, invoice: inv.number }, "accounts");
        settle(kit, inv.id);
        return { record: kit.get("credit-notes", c.id), invoice: kit.get("invoices", inv.id) };
      }),
      /** Record the money paid back to the client (up to what is owed back). */
      refund: (kit, c, body) => {
        kit.canWrite(["owner", "manager"]); if (c.status !== "issued") kit.fail(400, "Issue the credit note first");
        const owed = kit.round2(c.total - c.applied - c.refunded), amount = kit.round2(body?.amount ?? owed), date = kit.isDate(body?.date) ? body.date : kit.today;
        if (!(amount > 0)) kit.fail(400, "Nothing is owed back on this credit note");
        if (amount > owed) kit.fail(400, `That is more than is owed back: ${fmt(owed, c.currency)}`);
        if (body?.method && !METHODS.includes(body.method)) kit.fail(400, `How: one of ${METHODS.join(", ")}`);
        const set = { refunded: kit.round2(c.refunded + amount), refund_date: date, refund_method: body?.method || "bank-transfer", refund_reference: body?.reference ? String(body.reference).slice(0, 200) : c.refund_reference };
        kit.sql.run("UPDATE credit_notes SET refunded = ?, refund_date = ?, refund_method = ?, refund_reference = ?, updated_at = ? WHERE id = ?", set.refunded, set.refund_date, set.refund_method, set.refund_reference, kit.now(), c.id);
        kit.log("refund", "credit-notes", c.id, c.entity, { refunded: c.refunded }, { refunded: set.refunded, amount, date }, "accounts");
        return { record: kit.get("credit-notes", c.id) };
      },
      void: (kit, c, body) => kit.atomic(() => {
        kit.canWrite(["owner", "manager"]); if (c.status !== "issued") kit.fail(400, c.status === "void" ? "Already void" : "A draft is simply deleted");
        if (c.refunded > 0) kit.fail(400, "Money was already paid back on this credit note");
        const reason = String(body?.reason || "").trim().slice(0, 500) || kit.fail(400, "A reason is needed");
        kit.sql.run("UPDATE credit_notes SET status = 'void', applied = 0, void_reason = ?, updated_at = ? WHERE id = ?", reason, kit.now(), c.id);
        kit.log("void", "credit-notes", c.id, c.entity, { status: "issued", applied: c.applied }, { status: "void", reason }, "accounts");
        settle(kit, c.invoice_id);
        return { record: kit.get("credit-notes", c.id) };
      }),
    } },
  expenses: { fields: ["entity", "kind", "vendor", "vendor_trn", "reference", "category", "description", "date", "due_date", "amount", "vat", "vat_reclaim", "status", "paid_date", "paid_by", "file_id", "client_id", "deal_id",
      "billable", "notes"], required: ["vendor", "amount"], order: "date DESC, id DESC", enums: { kind: ["expense", "bill"], category: CATEGORIES, status: ["paid", "unpaid"] }, dates: ["date", "due_date", "paid_date"],
    numbers: ["amount", "vat", "file_id", "client_id", "deal_id"], bools: ["billable", "vat_reclaim"], filters: ["status", "kind", "category", "billable", "client_id"], search: ["vendor", "description", "reference"],
    defaults: { kind: "expense", category: "Other", vat: 0, vat_reclaim: 1, billable: 0 },
    prepare: (kit, row, before) => {
      const amount = row.amount ?? before?.amount, vat = row.vat ?? before?.vat ?? 0;
      if (row.amount != null) row.amount = kit.round2(row.amount); if (row.vat != null) row.vat = kit.round2(row.vat);
      if (!(amount > 0)) kit.fail(400, "The amount must be more than zero");
      if (vat < 0 || vat > amount) kit.fail(400, "The VAT cannot be more than the amount (the amount is the total paid, VAT included)");
      if (!before) { row.date ??= kit.today; row.currency = currency(kit, row.entity); row.status ??= row.kind === "bill" ? "unpaid" : "paid"; }
      if (row.status === "paid" && before?.status !== "paid") row.paid_date ??= before ? kit.today : row.date;
      if ((row.category ?? before?.category) === GOV) { row.vat = 0; row.vat_reclaim = 0; }
    },
    after: (kit, rec, before) => { // an unpaid bill with a due date shows under Expiries until it is paid
      if (!before && rec.status === "unpaid" && rec.due_date) kit.create("dated-items", { entity: rec.entity, kind: "bill", title: `Pay ${rec.vendor}: ${fmt(rec.amount, rec.currency)}`, expires: rec.due_date, reference: rec.reference, ref_type: "expense", ref_id: rec.id });
      if (rec.status === "paid" && before?.status === "unpaid") kit.sql.run("UPDATE dated_items SET status = 'closed', updated_at = ? WHERE ref_type = 'expense' AND ref_id = ? AND status = 'active'", kit.now(), rec.id);
    },
    beforeDelete: (kit, rec) => { if (rec.billed_invoice_id) kit.fail(400, "This expense is on an invoice"); kit.sql.run("DELETE FROM dated_items WHERE ref_type = 'expense' AND ref_id = ?", rec.id); } },
  "recurring-invoices": { table: "recurring_invoices", fields: ["entity", "name", "client_id", "bill_to", "bill_address", "bill_trn", "bill_email", "lines", "every", "next_date", "active", "notes"], required: ["name", "bill_to", "next_date"],
    order: "active DESC, next_date", enums: { every: ["month", "quarter", "year"] }, dates: ["next_date"], numbers: ["client_id"], bools: ["active"], json: ["lines"], filters: ["active"], defaults: { every: "month", active: 1 },
    prepare: (kit, row, before) => { if (row.lines !== undefined || !before) { const t = totals(kit, cleanLines(kit, row.lines, before?.entity || row.entity)); row.lines = t.lines; row.total = t.total; }
      if (row.next_date && row.next_date !== before?.next_date) row.anchor_day = +row.next_date.slice(8); } }, // the day it repeats on, kept when a short month pulls the date back
};

// ---------- reports ----------
const lineSplit = (kit, inv) => { const o = { taxable: 0, zero: 0 }; for (const l of kit.parse(inv.lines, [])) if (!l.gov_fee) o[l.vat_rate > 0 ? "taxable" : "zero"] += l.net; return { taxable: kit.round2(o.taxable), zero: kit.round2(o.zero) }; };
/** The figures for one period (issue date for invoices, receipt date for expenses) over some entities. */
function figures(kit, entities, from, to) {
  const r2 = kit.round2, em = marks(entities);
  const invoices = kit.sql.all(`SELECT * FROM invoices WHERE entity IN (${em}) AND status NOT IN ('draft','void') AND issue_date BETWEEN ? AND ? ORDER BY issue_date`, ...entities, from, to);
  const expenses = kit.sql.all(`SELECT * FROM expenses WHERE entity IN (${em}) AND date BETWEEN ? AND ? ORDER BY date`, ...entities, from, to);
  const credits = kit.sql.all(`SELECT * FROM credit_notes WHERE entity IN (${em}) AND status = 'issued' AND issue_date BETWEEN ? AND ? ORDER BY issue_date`, ...entities, from, to);
  const refunds = r2(kit.sql.all(`SELECT COALESCE(SUM(refunded), 0) AS n FROM credit_notes WHERE entity IN (${em}) AND status = 'issued' AND refund_date BETWEEN ? AND ?`, ...entities, from, to)[0].n);
  const sum = (list, f) => r2(list.reduce((n, x) => n + (typeof f === "function" ? f(x) : x[f] || 0), 0));
  const cost = (e) => (e.category === GOV ? 0 : e.amount - (e.vat_reclaim ? e.vat : 0)); // what the expense really costs the firm
  const split = invoices.map((i) => lineSplit(kit, i)), csplit = credits.map((c) => lineSplit(kit, c)), revenue = r2(sum(invoices, "subtotal") - sum(credits, "subtotal")), spend = sum(expenses, cost);
  const output_vat = r2(sum(invoices, "vat") - sum(credits, "vat")), input_vat = sum(expenses.filter((e) => e.vat_reclaim), "vat");
  const group = (rows, key, val) => { const m = new Map(); for (const x of rows) m.set(key(x), (m.get(key(x)) || 0) + val(x)); return [...m].map(([label, value]) => ({ label, value: r2(value) })).sort((a, b) => b.value - a.value); };
  return { from, to, revenue, expenses: spend, profit: r2(revenue - spend), invoices: invoices.length,
    collected: r2(kit.sql.all(`SELECT COALESCE(SUM(amount), 0) AS n FROM payments WHERE entity IN (${em}) AND date BETWEEN ? AND ?`, ...entities, from, to)[0].n - refunds),
    credit_notes: { count: credits.length, total: sum(credits, "total"), vat: sum(credits, "vat"), refunded: refunds },
    gov_fees: { billed: r2(sum(invoices, "gov_fees") - sum(credits, "gov_fees")), paid: sum(expenses.filter((e) => e.category === GOV), "amount") },
    vat: { taxable_sales: r2(sum(split, "taxable") - sum(csplit, "taxable")), zero_rated_sales: r2(sum(split, "zero") - sum(csplit, "zero")), out_of_scope: r2(sum(invoices, "gov_fees") - sum(credits, "gov_fees")), output_vat, purchases: sum(expenses.filter((e) => e.vat_reclaim && e.vat > 0), (e) => e.amount - e.vat), input_vat, net: r2(output_vat - input_vat) },
    by_service: group([...invoices.flatMap((i) => kit.parse(i.lines, []).filter((l) => !l.gov_fee)), ...credits.flatMap((c) => kit.parse(c.lines, []).filter((l) => !l.gov_fee).map((l) => ({ ...l, net: -l.net })))],
      (l) => l.service || "Other work", (l) => l.net).filter((g) => g.value !== 0),
    by_category: group(expenses, (e) => e.category, (e) => e.amount) };
}
const BUCKETS = ["Not yet due", "1-30 days", "31-60 days", "61-90 days", "Over 90 days"];
function aging(kit, entities) {
  const open = kit.sql.all(`SELECT * FROM invoices WHERE entity IN (${marks(entities)}) AND status IN ('sent','part-paid') AND balance > 0 ORDER BY due_date`, ...entities);
  const rows = open.map((i) => { const days = Math.max(0, daysFrom(i.due_date, kit.today)); return { id: i.id, number: i.number, entity: i.entity, bill_to: i.bill_to, due_date: i.due_date, balance: i.balance, days, bucket: days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4 }; });
  return { buckets: BUCKETS.map((label, b) => ({ label, value: kit.round2(rows.filter((r) => r.bucket === b).reduce((n, r) => n + r.balance, 0)), count: rows.filter((r) => r.bucket === b).length })),
    total: kit.round2(rows.reduce((n, r) => n + r.balance, 0)), overdue: kit.round2(rows.filter((r) => r.bucket).reduce((n, r) => n + r.balance, 0)), rows };
}
function report(kit, q) {
  reconcile(kit);
  const sc = kit.scope, today = kit.today, from = kit.isDate(q.from) ? q.from : today.slice(0, 4) + "-01-01", to = kit.isDate(q.to) ? q.to : today;
  if (to < from) kit.fail(400, "The period ends before it starts");
  const months = []; for (let i = 11; i >= 0; i--) { const start = addMonths(today.slice(0, 8) + "01", -i), f = figures(kit, sc, start, kit.addDays(addMonths(start, 1), -1));
    months.push({ month: start.slice(0, 7), label: monthName(start.slice(0, 7)), revenue: f.revenue, expenses: f.expenses, collected: f.collected }); }
  return { today, currency: "AED", ...figures(kit, sc, from, to), aging: aging(kit, sc), by_month: months,
    by_entity: sc.map((e) => { const f = figures(kit, [e], from, to); return { entity: e, label: NAME[e], revenue: f.revenue, expenses: f.expenses, profit: f.profit, vat_net: f.vat.net, unpaid: aging(kit, [e]).total }; }),
    bills_to_pay: kit.round2(kit.sql.all(`SELECT COALESCE(SUM(amount), 0) AS n FROM expenses WHERE entity IN (${marks(sc)}) AND status = 'unpaid'`, ...sc)[0].n) };
}

// ---------- CSV for Zoho Books (Sales > Invoices > Import, Purchases > Expenses > Import) ----------
const cell = (v) => { let s = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (head, rows) => [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
const ZOHO_STATUS = { draft: "Draft", sent: "Sent", "part-paid": "PartiallyPaid", paid: "Paid", credited: "Closed", void: "Void" };
function exportCsv(kit, what, q) {
  const sc = kit.scope, from = kit.isDate(q.from) ? q.from : "0000-01-01", to = kit.isDate(q.to) ? q.to : "9999-12-31";
  let text;
  if (what === "invoices") {
    const list = kit.sql.all(`SELECT * FROM invoices WHERE entity IN (${marks(sc)}) AND status != 'draft' AND issue_date BETWEEN ? AND ? ORDER BY issue_date, id`, ...sc, from, to);
    text = csv(["Invoice Date", "Invoice Number", "Invoice Status", "Customer Name", "Tax Registration Number", "Due Date", "Currency Code", "Reference#", "Item Name", "Item Desc", "Quantity", "Item Price", "Item Tax", "Item Tax %", "Item Tax Amount", "Item Total", "Notes", "Entity"],
      list.flatMap((i) => kit.parse(i.lines, []).map((l) => [i.issue_date, i.number, ZOHO_STATUS[i.status], i.bill_to, i.bill_trn, i.due_date, i.currency, i.reference, l.service || l.description, l.description, l.qty, l.unit_price,
        l.gov_fee ? "Out of Scope" : l.vat_rate > 0 ? "Standard Rate" : "Zero Rate", l.vat_rate, l.vat, l.net, i.notes, NAME[i.entity]])));
  } else if (what === "expenses") {
    const list = kit.sql.all(`SELECT * FROM expenses WHERE entity IN (${marks(sc)}) AND date BETWEEN ? AND ? ORDER BY date, id`, ...sc, from, to);
    text = csv(["Expense Date", "Expense Account", "Paid Through", "Vendor", "Vendor TRN", "Expense Description", "Expense Amount", "Is Inclusive Tax", "Tax Name", "Tax Percentage", "Tax Amount", "Currency Code", "Reference#", "Is Billable", "Customer Name", "Status", "Entity"],
      list.map((e) => [e.date, e.category, e.paid_by || (e.status === "unpaid" ? "Accounts Payable" : "Petty Cash"), e.vendor, e.vendor_trn, e.description, e.amount, "true", e.vat > 0 ? "Standard Rate" : "", e.vat > 0 ? 5 : "", e.vat, e.currency, e.reference,
        e.billable ? "true" : "false", e.client_id ? clientName(kit, e.client_id, e.entity) : "", e.status, NAME[e.entity]]));
  } else if (what === "credit-notes") { // Zoho Books: Sales > Credit Notes > Import
    const list = kit.sql.all(`SELECT c.*, i.number AS invoice_number FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id WHERE c.entity IN (${marks(sc)}) AND c.status != 'draft' AND c.issue_date BETWEEN ? AND ? ORDER BY c.issue_date, c.id`, ...sc, from, to);
    text = csv(["Credit Note Date", "Credit Note Number", "Credit Note Status", "Customer Name", "Tax Registration Number", "Invoice#", "Reason", "Currency Code", "Item Name", "Item Desc", "Quantity", "Item Price", "Item Tax", "Item Tax %", "Item Tax Amount", "Item Total", "Refunded", "Entity"],
      list.flatMap((c) => kit.parse(c.lines, []).map((l) => [c.issue_date, c.number, c.status === "void" ? "Void" : c.total - c.applied - c.refunded > 0.005 ? "Open" : "Closed", c.bill_to, c.bill_trn, c.invoice_number, c.reason, c.currency,
        l.service || l.description, l.description, l.qty, l.unit_price, l.gov_fee ? "Out of Scope" : l.vat_rate > 0 ? "Standard Rate" : "Zero Rate", l.vat_rate, l.vat, l.net, c.refunded, NAME[c.entity]])));
  } else kit.fail(404, "Export invoices, credit notes or expenses");
  kit.log("export", what, null, sc.length === 1 ? sc[0] : null, null, { from: q.from || null, to: q.to || null }, "accounts");
  return { status: 200, data: null, binary: { bytes: new TextEncoder().encode("﻿" + text), mime: "text/csv", name: `desk-${what}-${kit.today}.csv` } };
}

// ---------- reading photos: receipts, supplier invoices and payment proofs ----------
const intakeExpense = (kind) => (kit, { file, fields, entity, confidence }) => {
  const amount = kit.round2(fields.amount), vendor = String(fields.vendor || "").trim();
  if (!vendor || !(amount > 0)) kit.fail(400, "The vendor or the amount could not be read");
  const doubts = [], date = kit.isDate(fields.date) ? fields.date : (doubts.push("no date could be read, so today's was used"), kit.today);
  let vat = kit.round2(fields.vat || 0); const cur = currency(kit, entity);
  if (fields.currency && String(fields.currency).toUpperCase() !== cur) doubts.push(`the amount is in ${fields.currency}, not ${cur}`);
  if (vat > kit.round2(amount * 5 / 105) + 0.05) doubts.push("the VAT is more than 5% of the total"); if (vat > amount) vat = 0;
  if (kit.sql.all("SELECT 1 FROM expenses WHERE entity = ? AND lower(vendor) = lower(?) AND date = ? AND amount = ?", entity, vendor, date, amount).length) doubts.push("an expense with the same vendor, date and amount is already recorded");
  const category = CATEGORIES.includes(fields.category) ? fields.category : "Other", bill = kind === "bill";
  const p = kit.act({ entity, kind: "expense.create", title: `${bill ? "Bill" : "Receipt"}: ${vendor} ${fmt(amount, cur)}`, body: doubts.length ? `Check before approving: ${doubts.join("; ")}.` : null, dedupe: `expense.file.${file.id}`,
    confidence: Math.min(confidence ?? 0.5, doubts.length ? 0.5 : 1), payload: { kind, vendor, vendor_trn: fields.vendor_trn, reference: fields.reference || fields.invoice_number, category, description: fields.description, date,
      due_date: bill && kit.isDate(fields.due_date) ? fields.due_date : undefined, amount, vat, status: bill ? "unpaid" : "paid", paid_by: fields.paid_by, file_id: file.id, notes: `Read from ${file.name}` } });
  if (p?.status === "auto") return { summary: `Recorded ${fmt(amount, cur)} to ${vendor} under ${category}${bill && fields.due_date ? `, due ${fields.due_date}` : ""}.`, ref_type: "expense", ref_id: p.result.id, links: [{ label: vendor, go: "#/accounts/Expenses" }] };
  return { summary: `${vendor} ${fmt(amount, cur)}: waiting in Approvals${doubts.length ? ` (${doubts.join("; ")})` : ""}.`, review: true, links: [{ label: "Approvals", go: "#/automation/Approvals" }] };
};
/** Finds the open invoice a payment belongs to: by invoice number first, then by amount and payer. Returns { inv, score, why }. */
function matchInvoice(kit, fields, entity) {
  const amount = kit.round2(fields.amount), text = norm(`${fields.invoice_number || ""} ${fields.reference || ""}`);
  const open = kit.sql.all(`SELECT * FROM invoices WHERE entity IN (${kit.marks}) AND status IN ('sent','part-paid') AND balance > 0 ORDER BY due_date`, ...kit.mine);
  const named = open.filter((i) => text.includes(norm(i.number)));
  if (named.length === 1) return amount <= named[0].balance ? { inv: named[0], score: 0.95, why: "the invoice number is on it" } : { inv: named[0], score: 0.3, why: "the invoice number is on it, but the amount is more than the balance" };
  const same = open.filter((i) => i.balance === amount), pw = words(fields.payer), known = same.filter((i) => words(i.bill_to).some((w) => pw.includes(w)));
  if (known.length === 1) return { inv: known[0], score: 0.9, why: "the amount and the payer match" };
  const here = same.filter((i) => i.entity === entity);
  if (!known.length && here.length === 1) return { inv: here[0], score: 0.6, why: "only the amount matches" };
  return { inv: null, score: 0, why: same.length > 1 ? "more than one open invoice has this amount" : "no open invoice has this number or amount" };
}
const intake = {
  receipt: { label: "Receipt or till slip", hint: "A shop, taxi, fuel, restaurant or online payment receipt for something the firm bought. amount is the total paid including VAT; vat is the VAT shown (0 if none).",
    fields: { vendor: str, vendor_trn: str, date: str, amount: numb, vat: numb, currency: str, category: { type: ["string", "null"], enum: [...CATEGORIES, null] }, description: str, reference: str, paid_by: { ...str, description: "cash, card, bank transfer, as printed" } },
    apply: intakeExpense("expense") },
  supplier_invoice: { label: "Supplier invoice or bill to pay", hint: "An invoice addressed to the firm by a supplier, landlord, authority or freelancer, usually with a due date. amount is the total including VAT.",
    fields: { vendor: str, vendor_trn: str, invoice_number: str, date: str, due_date: str, amount: numb, vat: numb, currency: str, category: { type: ["string", "null"], enum: [...CATEGORIES, null] }, description: str },
    apply: intakeExpense("bill") },
  payment_proof: { label: "Proof of a payment received", hint: "A bank transfer screenshot, deposit slip or remittance advice showing money paid to the firm by a client. Copy any invoice number written in the reference or narration.",
    fields: { payer: str, amount: numb, date: str, reference: str, invoice_number: str, method: { type: ["string", "null"], enum: [...METHODS, null] }, currency: str },
    apply(kit, { file, fields, entity, confidence, hint }) {
      const amount = kit.round2(fields.amount); if (!(amount > 0)) kit.fail(400, "The amount could not be read");
      const chosen = hint?.invoice_id ? kit.sql.all(`SELECT * FROM invoices WHERE id = ? AND entity IN (${kit.marks})`, +hint.invoice_id, ...kit.mine)[0] : null;
      const { inv, score, why } = chosen ? { inv: chosen, score: 1, why: "you chose this invoice" } : matchInvoice(kit, fields, entity);
      if (!inv) { // ask which invoice, from the open ones with this amount (or this client's open ones)
        const cands = kit.sql.all(`SELECT * FROM invoices WHERE entity IN (${kit.marks}) AND status IN ('sent','part-paid') AND balance >= ? ORDER BY balance = ? DESC, due_date LIMIT 6`, ...kit.mine, amount, amount);
        return { summary: `Payment of ${fmt(amount)}${fields.payer ? ` from ${fields.payer}` : ""}: ${why}.`, review: true, links: [{ label: "Invoices", go: "#/accounts/Invoices" }],
          question: cands.length ? { title: `Which invoice is this payment of ${fmt(amount)}${fields.payer ? ` from ${fields.payer}` : ""} for?`,
            options: cands.map((i) => ({ label: `${i.number} · ${i.bill_to} · balance ${fmt(i.balance, i.currency)}`, hint: { invoice_id: i.id } })) } : null };
      }
      const foreign = fields.currency && String(fields.currency).toUpperCase() !== inv.currency;
      const p = kit.act({ entity: inv.entity, kind: "payment.record", title: `Payment of ${fmt(amount, inv.currency)} for ${inv.number} (${inv.bill_to})`, body: `Matched because ${why}.${foreign ? ` The proof is in ${fields.currency}.` : ""}`, dedupe: `payment.file.${file.id}`,
        confidence: Math.min(confidence ?? 0.5, foreign ? 0.5 : score), payload: { invoice_id: inv.id, amount, date: kit.isDate(fields.date) ? fields.date : kit.today, method: METHODS.includes(fields.method) ? fields.method : "bank-transfer",
          reference: fields.reference, payer: fields.payer, file_id: file.id } });
      const go = [{ label: inv.number, go: `#/accounts/Invoices?id=${inv.id}` }];
      if (p?.status === "auto") return { summary: `Recorded ${fmt(amount, inv.currency)} against ${inv.number} (${inv.bill_to}).`, ref_type: "invoice", ref_id: inv.id, links: go };
      return { summary: `Payment of ${fmt(amount, inv.currency)} looks like ${inv.number} (${why}): waiting in Approvals.`, review: true, ref_type: "invoice", ref_id: inv.id, links: go };
    } },
};

/** Earlier-stage (and same-stage) reminder proposals still waiting for this invoice are closed: one reminder goes out, not two. */
function closeOlderReminders(kit, inv, stage, keep) {
  const old = kit.sql.all("SELECT id, status FROM proposals WHERE kind = 'invoice.reminder' AND status = 'pending' AND entity = ? AND id != ? AND CAST(json_extract(payload, '$.invoice_id') AS INTEGER) = ? AND COALESCE(CAST(json_extract(payload, '$.stage') AS INTEGER), 1) <= ?",
    inv.entity, +keep || 0, inv.id, stage);
  for (const o of old) {
    kit.sql.run("UPDATE proposals SET status = 'rejected', decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ?", kit.now(), `Closed: reminder ${stage} for ${inv.number} was handled`, kit.now(), o.id);
    kit.log("reject", "proposals", o.id, inv.entity, { status: "pending" }, { status: "rejected", note: "a later reminder was handled" }, "accounts");
  }
}

// ---------- what agents, the AI reader and approvals may do ----------
const executable = {
  "invoice.create": { auto: false, chat: true, label: "Raise a draft invoice", payload: "{ client_id?, deal_id?, bill_to, bill_address?, bill_trn?, bill_email?, reference?, issue_date?, due_date?, notes?, lines: [{ service_id? (from GET /api/services), description, qty, unit_price (before VAT), vat_rate (5 or 0), gov_fee (true for government fees at cost) }] }", run(kit, p) {
    if (p.deal_id && kit.sql.all("SELECT 1 FROM invoices WHERE deal_id = ? AND entity = ? AND status != 'void'", +p.deal_id, p.entity).length) kit.fail(400, "This deal already has an invoice");
    const rec = p.recurring_id ? kit.sql.all("SELECT * FROM recurring_invoices WHERE id = ? AND entity = ?", +p.recurring_id, p.entity)[0] || kit.fail(400, "That recurring invoice no longer exists") : null;
    const inv = kit.create("invoices", p);
    if (rec) kit.sql.run("UPDATE recurring_invoices SET next_date = ?, last_invoice_id = ?, updated_at = ? WHERE id = ?", addMonths(rec.next_date, EVERY[rec.every] || 1, rec.anchor_day), inv.id, kit.now(), rec.id);
    return { resource: "invoices", id: inv.id, number: inv.number };
  } },
  "invoice.send": { auto: false, outward: true, label: "Send an invoice to the client", payload: "{ invoice_id, message? }", run(kit, p) {
    const inv = openInvoice(kit, p.invoice_id, p.entity);
    if (inv.status === "void" || !(inv.total > 0)) kit.fail(400, "This invoice cannot be sent");
    if (inv.status !== "draft" && !p.again) { // approving a second "send it?" must not email the client twice
      const last = kit.sql.all("SELECT id FROM outbox WHERE ref_type = 'invoice' AND ref_id = ? AND kind = 'accounts.message' AND title LIKE 'Send invoice %' AND status IN ('queued','sending','sent','halted','held') AND created_at > ? ORDER BY id DESC LIMIT 1",
        inv.id, new Date(Date.now() - RECENT_DAYS * 864e5).toISOString())[0];
      if (last) return { resource: "invoices", id: inv.id, skipped: `Invoice ${inv.number} was already sent to the client (message ${last.id}); not sent again.`, outbox: last.id };
    }
    const sent = inv.status === "draft" ? mark(kit, inv, { status: "sent", sent_at: kit.now() }, "send") : inv;
    return { resource: "invoices", id: inv.id, outbox: queueMessage(kit, sent, { ...message(kit, sent, 0), ...(p.message ? { body: String(p.message).slice(0, 4000) } : {}) }, `Send invoice ${inv.number} to ${inv.bill_to}`) };
  } },
  "invoice.reminder": { auto: false, outward: true, label: "Remind a client about an overdue invoice", payload: "{ invoice_id, stage? (1-3), message? }", run(kit, p, proposal) {
    const inv = settle(kit, openInvoice(kit, p.invoice_id, p.entity).id);
    if (!overdueDays(inv, kit.today)) kit.fail(400, "This invoice is no longer overdue");
    const stage = Math.max(1, Math.min(3, +p.stage || 1)), msg = { ...message(kit, inv, stage), ...(p.message ? { body: String(p.message).slice(0, 4000) } : {}) };
    const last = inv.reminder_stage || 0, recent = inv.reminded_at && Date.parse(inv.reminded_at) > Date.now() - RECENT_DAYS * 864e5, lately = inv.reminded_at && Date.parse(inv.reminded_at) > Date.now() - 30 * 864e5;
    closeOlderReminders(kit, inv, stage, proposal?.id);
    if ((recent && last <= stage) || (lately && last > stage)) return { resource: "invoices", id: inv.id, skipped: `Reminder ${last} for ${inv.number} went out on ${inv.reminded_at.slice(0, 10)}; this one was not sent.` };
    const outbox = queueMessage(kit, inv, { ...msg, stage }, `Reminder ${stage} for ${inv.number} to ${inv.bill_to}`);
    mark(kit, inv, { reminded_at: kit.now(), reminders: (inv.reminders || 0) + 1, reminder_stage: stage }, "remind");
    return { resource: "invoices", id: inv.id, outbox };
  } },
  "payment.record": { auto: true, chat: true, label: "Record a payment received", payload: "{ invoice_id, amount, date?, method?, reference?, payer? }", run(kit, p) { openInvoice(kit, p.invoice_id, p.entity); return { resource: "payments", id: kit.create("payments", p).id, invoice_id: +p.invoice_id }; } },
  "expense.create": { auto: true, chat: true, label: "Record an expense or a bill", payload: "{ kind: expense|bill, vendor, vendor_trn?, reference?, category?, description?, date?, due_date?, amount (VAT included), vat?, status: paid|unpaid, paid_by?, client_id?, billable? }", run: (kit, p) => ({ resource: "expenses", id: kit.create("expenses", p).id }) },
  "month.close": { auto: true, label: "File the month-end summary", run(kit, p) { kit.log("digest", "accounts", null, p.entity, null, p, "accounts"); return { digest: p.month }; } },
};

const agents = [
  { id: "collections", name: "Collections", about: "Chases overdue invoices with polite reminders at 3, 14 and 30 days, adds a call task from the second reminder, and asks to send drafts left sitting.",
    run(kit) {
      reconcile(kit); const out = [], owner = kit.sql.all("SELECT id FROM users WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")[0]?.id;
      for (const inv of kit.sql.all("SELECT * FROM invoices WHERE status IN ('sent','part-paid') AND balance > 0 AND due_date < ? ORDER BY due_date", kit.today)) {
        const days = daysFrom(inv.due_date, kit.today), stage = stageOf(days); if (!stage) continue;
        const msg = message(kit, inv, stage);
        if (stage >= 3) { // a month late: ask the team what to do instead of queueing a third reminder by itself
          out.push({ entity: inv.entity, kind: "question", title: `${inv.number} for ${inv.bill_to} is ${days} days late (${fmt(inv.balance, inv.currency)} unpaid). What next?`, dedupe: `invoice.q.${inv.id}`, quiet_days: 400,
            body: "Pick one; the Desk does it.", options: [
              { label: "Send the final reminder", do: { kind: "invoice.reminder", title: `Final reminder: ${inv.number}, ${inv.bill_to}`, payload: { invoice_id: inv.id, stage: 3, to: msg.to } } },
              { label: "Add a task to call them", task: { title: `Call ${inv.bill_to} about ${inv.number}: ${fmt(inv.balance, inv.currency)}, ${days} days late`, due: kit.today, owner_id: owner, ref_type: "invoice", ref_id: inv.id } },
              { label: "They have paid: add a task to record it", task: { title: `Record the payment for ${inv.number} (${inv.bill_to})`, due: kit.today, owner_id: owner, ref_type: "invoice", ref_id: inv.id } },
              { label: "Ask me again in a week", later: 7 }] });
          continue;
        }
        out.push({ entity: inv.entity, kind: "invoice.reminder", title: `Reminder ${stage} of 3: ${inv.number}, ${inv.bill_to}, ${fmt(inv.balance, inv.currency)}, ${days} days late`, body: `${msg.subject}\n\n${msg.body}`, text: msg.body,
          payload: { invoice_id: inv.id, stage, to: msg.to }, dedupe: `invoice.reminder.${inv.id}.${stage}`, quiet_days: 400 });
        if (stage >= 2) out.push({ entity: inv.entity, kind: "task.create", title: `Call ${inv.bill_to} about ${inv.number} (${days} days late)`, dedupe: `invoice.chase.${inv.id}.${stage}`, quiet_days: 400,
          payload: { title: `Call ${inv.bill_to} about invoice ${inv.number}: ${fmt(inv.balance, inv.currency)}, ${days} days late`, due: kit.today, owner_id: owner, ref_type: "invoice", ref_id: inv.id } });
      }
      for (const inv of kit.sql.all("SELECT * FROM invoices WHERE status = 'draft' AND total > 0 AND created_at < ? ORDER BY id", kit.addDays(kit.today, -2))) {
        const msg = message(kit, inv, 0);
        out.push({ entity: inv.entity, kind: "invoice.send", title: `Draft ${inv.number} for ${inv.bill_to} (${fmt(inv.total, inv.currency)}) has not gone out: send it?`, body: `${msg.subject}\n\n${msg.body}`, text: msg.body,
          payload: { invoice_id: inv.id, to: msg.to }, dedupe: `invoice.send.${inv.id}`, quiet_days: 30 });
      }
      return out;
    } },
  { id: "month-close", name: "Month close", about: "In the first days of each month, files a summary of last month for each entity: invoiced, expenses, VAT position and what is still unpaid.",
    run(kit) {
      if (+kit.today.slice(8) > (+kit.setting("*", "accounts.close_days", 5) || 5)) return [];
      reconcile(kit); const start = addMonths(kit.today.slice(0, 8) + "01", -1), end = kit.addDays(kit.today.slice(0, 8) + "01", -1), month = start.slice(0, 7), out = [];
      for (const entity of kit.mine) {
        const f = figures(kit, [entity], start, end), a = aging(kit, [entity]);
        if (!f.invoices && !f.expenses && !a.total) continue;
        out.push({ entity, kind: "month.close", dedupe: `month.close.${entity}.${month}`, quiet_days: 400,
          title: `${monthName(month)} close, ${NAME[entity]}: invoiced ${fmt(f.revenue)}, expenses ${fmt(f.expenses)}, VAT ${f.vat.net >= 0 ? "to pay" : "to reclaim"} ${fmt(Math.abs(f.vat.net))}, unpaid ${fmt(a.total)}`,
          body: `Invoices raised: ${f.invoices}. Money received: ${fmt(f.collected)}. Profit before government fees passed through: ${fmt(f.profit)}. Overdue: ${fmt(a.overdue)}.`,
          payload: { month, revenue: f.revenue, expenses: f.expenses, profit: f.profit, collected: f.collected, output_vat: f.vat.output_vat, input_vat: f.vat.input_vat, vat_net: f.vat.net, unpaid: a.total, overdue: a.overdue } });
      }
      return out;
    } },
  { id: "recurring", name: "Recurring invoices", about: "Raises the next draft of each recurring invoice (retainers, renewals) on its date, for approval.",
    run: (kit) => skipRejected(kit).map((r) => ({ entity: r.entity, kind: "invoice.create", dedupe: `recurring.${r.id}.${r.next_date}`, quiet_days: 400,
      title: `Recurring invoice: ${r.name} for ${r.bill_to} (${fmt(r.total)})`, body: `Due to be raised on ${r.next_date}; repeats every ${r.every}.`,
      payload: { recurring_id: r.id, client_id: r.client_id, bill_to: r.bill_to, bill_address: r.bill_address, bill_trn: r.bill_trn, bill_email: r.bill_email, lines: kit.parse(r.lines, []), notes: r.notes } })) },
];

/** The recurring invoices due today; one whose draft was rejected moves on to its next date (that cycle is skipped), so it is raised again next time. */
function skipRejected(kit) {
  const out = [];
  for (let r of kit.sql.all("SELECT * FROM recurring_invoices WHERE active = 1 AND next_date <= ? ORDER BY next_date", kit.today)) {
    for (let n = 0; n < 60; n++) {
      const p = kit.sql.all("SELECT status FROM proposals WHERE dedupe = ? ORDER BY id DESC LIMIT 1", `recurring.${r.id}.${r.next_date}`)[0];
      if (p?.status !== "rejected") break;
      const next = addMonths(r.next_date, EVERY[r.every] || 1, r.anchor_day);
      kit.sql.run("UPDATE recurring_invoices SET next_date = ?, updated_at = ? WHERE id = ?", next, kit.now(), r.id);
      kit.log("skip", "recurring-invoices", r.id, r.entity, { next_date: r.next_date }, { next_date: next, why: "the draft was rejected" }, "accounts");
      r = { ...r, next_date: next };
    }
    if (r.next_date <= kit.today) out.push(r);
  }
  return out;
}

/** A sale that is signed (Shortlist) or completed (ATC) should be invoiced: raise the draft, or ask Accounts to. */
const INVOICE_AT = ["Engagement signed", "Funded"];
function onDeal(kit, deal, before) {
  const p = kit.PIPELINES[deal.pipeline];
  if (!p || p.area !== "sales" || !(deal.value > 0) || deal.stage === before?.stage || !(INVOICE_AT.includes(deal.stage) || deal.stage === p.won)) return;
  if (kit.sql.all("SELECT 1 FROM invoices WHERE deal_id = ? AND status != 'void'", deal.id).length) return;
  const company = deal.company_id && kit.sql.all("SELECT name FROM companies WHERE id = ?", deal.company_id)[0], contact = deal.contact_id && kit.sql.all("SELECT name, email FROM contacts WHERE id = ?", deal.contact_id)[0];
  const what = deal.entity === "atc" ? "Introduction fee" : deal.data?.service_line || "Professional services";
  const payload = { deal_id: deal.id, client_id: deal.client_id || undefined, bill_to: company?.name || contact?.name || deal.title, bill_email: contact?.email || undefined, reference: deal.ref, currency: curCode(deal.currency) || undefined,
    lines: [{ description: `${what}: ${deal.title}`, qty: 1, unit_price: deal.value, vat_rate: 5 }] };
  try { // someone who already works in Accounts gets the draft at once; anyone else asks Accounts through Approvals
    if (kit.has("accounts") && (kit.system || kit.can("owner", "manager", "staff"))) kit.create("invoices", { ...payload, entity: deal.entity });
    else kit.act({ entity: deal.entity, kind: "invoice.create", title: `Invoice ${payload.bill_to}: ${fmt(deal.value, deal.currency || "AED")} (${deal.ref} reached "${deal.stage}")`,
      body: "Check the lines (fees, government fees, VAT) before it goes out.", payload, dedupe: `invoice.deal.${deal.id}` });
  } catch (e) { if (!e?.status) throw e; } // a refusal here must never block the deal itself
}

function sheet(kit, req) {
  const kind = req.id === "quote" ? "quotes" : req.id === "invoice" ? "invoices" : req.id === "credit" ? "credit-notes" : kit.fail(404, "Not found");
  if (kind === "invoices") settle(kit, req.sub);
  const doc = kit.get(kind, req.sub), e = doc.entity, set = (k) => kit.setting(e, `company.${k}`, "") || "";
  return kit.ok({ doc, seller: { name: set("legal_name") || NAME[e], trn: set("trn"), address: set("address"), phone: set("phone"), email: set("email"), bank: set("bank") },
    payments: kind === "invoices" ? kit.sql.all("SELECT * FROM payments WHERE invoice_id = ? ORDER BY date, id", doc.id) : [],
    messages: kind === "invoices" ? kit.sql.all("SELECT id, title, status, payload, created_at, sent_at FROM outbox WHERE ref_type = 'invoice' AND ref_id = ? ORDER BY id DESC", doc.id).map((o) => ({ ...o, payload: kit.parse(o.payload, {}) })) : [],
    billable: kind === "invoices" && doc.status === "draft" ? kit.sql.all("SELECT * FROM expenses WHERE entity = ? AND billable = 1 AND billed_invoice_id IS NULL ORDER BY date", e) : [],
    credit_notes: kind === "invoices" ? kit.sql.all("SELECT * FROM credit_notes WHERE invoice_id = ? ORDER BY id", doc.id).map((c) => resources["credit-notes"].shape(c, kit)) : [],
    credit_room: kind === "invoices" && !["draft", "void"].includes(doc.status) ? creditRoom(kit, doc) : 0,
    invoice: kind === "credit-notes" ? kit.sql.all("SELECT id, number, issue_date, total FROM invoices WHERE id = ?", doc.invoice_id)[0] || null : null });
}

export default {
  id: "accounts", label: "Accounts", area: "accounts",
  schema: `
CREATE TABLE IF NOT EXISTS services (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, description TEXT, price REAL NOT NULL DEFAULT 0, vat_rate REAL NOT NULL DEFAULT 5,
  gov_fee INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS quotes (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, number TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'draft', client_id INTEGER, deal_id INTEGER, bill_to TEXT, bill_address TEXT,
  bill_trn TEXT, bill_email TEXT, reference TEXT, issue_date TEXT, valid_until TEXT, lines TEXT, subtotal REAL NOT NULL DEFAULT 0, gov_fees REAL NOT NULL DEFAULT 0, vat REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0,
  currency TEXT, notes TEXT, invoice_id INTEGER, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, number TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'draft', client_id INTEGER, deal_id INTEGER, quote_id INTEGER, recurring_id INTEGER,
  bill_to TEXT, bill_address TEXT, bill_trn TEXT, bill_email TEXT, reference TEXT, issue_date TEXT, due_date TEXT, lines TEXT, subtotal REAL NOT NULL DEFAULT 0, gov_fees REAL NOT NULL DEFAULT 0, vat REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, balance REAL NOT NULL DEFAULT 0, currency TEXT, notes TEXT, sent_at TEXT, reminded_at TEXT, reminders INTEGER NOT NULL DEFAULT 0, void_reason TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, invoice_id INTEGER NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL, method TEXT, reference TEXT, payer TEXT, notes TEXT,
  file_id INTEGER, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'expense', vendor TEXT NOT NULL, vendor_trn TEXT, reference TEXT, category TEXT NOT NULL DEFAULT 'Other',
  description TEXT, date TEXT NOT NULL, due_date TEXT, amount REAL NOT NULL, vat REAL NOT NULL DEFAULT 0, vat_reclaim INTEGER NOT NULL DEFAULT 1, currency TEXT, status TEXT NOT NULL DEFAULT 'paid', paid_date TEXT, paid_by TEXT,
  file_id INTEGER, client_id INTEGER, deal_id INTEGER, billable INTEGER NOT NULL DEFAULT 0, billed_invoice_id INTEGER, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS recurring_invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, client_id INTEGER, bill_to TEXT, bill_address TEXT, bill_trn TEXT, bill_email TEXT, lines TEXT,
  total REAL NOT NULL DEFAULT 0, every TEXT NOT NULL DEFAULT 'month', next_date TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, last_invoice_id INTEGER, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS credit_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, number TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'draft', invoice_id INTEGER NOT NULL, client_id INTEGER,
  bill_to TEXT, bill_address TEXT, bill_trn TEXT, issue_date TEXT, reason TEXT, lines TEXT, subtotal REAL NOT NULL DEFAULT 0, gov_fees REAL NOT NULL DEFAULT 0, vat REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0,
  applied REAL NOT NULL DEFAULT 0, refunded REAL NOT NULL DEFAULT 0, refund_date TEXT, refund_method TEXT, refund_reference TEXT, currency TEXT, notes TEXT, issued_at TEXT, void_reason TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS credit_notes_invoice ON credit_notes (invoice_id, status);
CREATE INDEX IF NOT EXISTS invoices_open ON invoices (status, due_date);
CREATE INDEX IF NOT EXISTS payments_invoice ON payments (invoice_id);
CREATE INDEX IF NOT EXISTS expenses_date ON expenses (entity, date);
`,
  columns: { invoices: { credited: "REAL NOT NULL DEFAULT 0", reminder_stage: "INTEGER NOT NULL DEFAULT 0" }, recurring_invoices: { anchor_day: "INTEGER" } },
  backfill(sql) { sql.run("UPDATE recurring_invoices SET anchor_day = CAST(substr(next_date, 9, 2) AS INTEGER) WHERE anchor_day IS NULL"); },
  resources,
  routes: {
    "accounts-report": (kit, req) => kit.ok({ ...report(kit, req.q), categories: CATEGORIES, methods: METHODS }),
    "accounts-export": (kit, req) => exportCsv(kit, req.id, req.q),
    "accounts-sheet": sheet,
  },
  executable, agents, intake, onDeal,
  connectors: { "accounts.message": { label: "Invoice emails and reminders", about: "Approved invoice emails and payment reminders wait here; until an email service is connected, copy the wording from the invoice and send it yourself.", needs: ["ACCOUNTS_EMAIL_KEY"] } },
  tiles(kit) {
    reconcile(kit); const sc = kit.scope, a = aging(kit, sc), late = a.rows.filter((r) => r.bucket).length, m = figures(kit, sc, kit.today.slice(0, 8) + "01", kit.today);
    const bills = kit.sql.all(`SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM expenses WHERE entity IN (${marks(sc)}) AND status = 'unpaid'`, ...sc)[0];
    return [{ label: "Owed to us", value: fmt(a.total), hint: `${a.rows.length} unpaid invoice${a.rows.length === 1 ? "" : "s"}`, go: "#/accounts/Invoices?status=open" },
      { label: "Overdue", value: fmt(a.overdue), hint: `${late} invoice${late === 1 ? "" : "s"} past the due date`, go: "#/accounts/Invoices?status=overdue", tone: late ? "red" : "green" },
      { label: "Invoiced this month", value: fmt(m.revenue), hint: `${fmt(m.collected)} received`, go: "#/accounts/Reports", tone: "gold" },
      { label: "Bills to pay", value: fmt(bills.total), hint: `${bills.n} unpaid bill${bills.n === 1 ? "" : "s"}`, go: "#/accounts/Expenses?status=unpaid" }];
  },
  search(kit, term, like) {
    const out = [], q = (table, where) => kit.sql.all(`SELECT * FROM ${table} WHERE entity IN (${kit.marks}) AND (${where}) ORDER BY id DESC LIMIT 6`, ...kit.mine, ...where.split("?").slice(1).map(() => like));
    for (const i of q("invoices", "number LIKE ? OR bill_to LIKE ? OR reference LIKE ?")) out.push({ type: "Invoice", title: `${i.number} · ${i.bill_to}`, sub: `${i.status} · ${fmt(i.total, i.currency)}`, entity: i.entity, go: `#/accounts/Invoices?id=${i.id}` });
    for (const x of q("quotes", "number LIKE ? OR bill_to LIKE ?")) out.push({ type: "Quote", title: `${x.number} · ${x.bill_to}`, sub: `${x.status} · ${fmt(x.total, x.currency)}`, entity: x.entity, go: `#/accounts/Quotes?id=${x.id}` });
    for (const c of q("credit_notes", "number LIKE ? OR bill_to LIKE ?")) out.push({ type: "Credit note", title: `${c.number} · ${c.bill_to}`, sub: `${c.status} · ${fmt(c.total, c.currency)}`, entity: c.entity, go: `#/accounts/Credit notes?id=${c.id}` });
    for (const e of q("expenses", "vendor LIKE ? OR description LIKE ? OR reference LIKE ?")) out.push({ type: "Expense", title: `${e.vendor} · ${fmt(e.amount, e.currency)}`, sub: `${e.category} · ${e.date}`, entity: e.entity, go: "#/accounts/Expenses" });
    return out;
  },
  seed(kit) {
    const t = kit.today, s = (entity, name, price, extra = {}) => kit.create("services", { entity, name, price, ...extra });
    const setup = s("shortlist", "Company formation, free zone (Sample)", 6500, { description: "Name reservation, licence application and incorporation papers" });
    const licence = s("shortlist", "Trade licence fee, government (Sample)", 12500, { gov_fee: 1, description: "Paid to the authority on the client's behalf, at cost" });
    const visa = s("shortlist", "Residence visa processing (Sample)", 1800), pro = s("shortlist", "PRO services retainer, monthly (Sample)", 1500);
    const intro = s("atc", "Introduction fee (Sample)", 15000, { description: "Fee for a completed introduction" });
    const line = (svc, qty = 1) => ({ service_id: svc.id, qty });
    const quote = kit.create("quotes", { entity: "shortlist", bill_to: "Sample Founder FZ-LLC", bill_email: "founder@example.com", lines: [line(setup), line(licence), line(visa, 2)], notes: "Sample quote. Government fees are charged at cost." });
    kit.update("quotes", quote.id, { status: "sent" });
    const mk = (body, sent = true) => { const inv = kit.create("invoices", body); return sent ? resources.invoices.actions.send(kit, inv).record : inv; };
    const paid = mk({ entity: "shortlist", bill_to: "Sample Trading LLC", bill_trn: "Sample TRN", issue_date: kit.addDays(t, -40), due_date: kit.addDays(t, -26), lines: [line(setup), line(licence)] });
    kit.create("payments", { invoice_id: paid.id, amount: paid.total, date: kit.addDays(t, -30), method: "bank-transfer", reference: "Sample transfer" });
    const late = mk({ entity: "shortlist", bill_to: "Sample Bakery LLC", bill_email: "accounts@example.com", issue_date: kit.addDays(t, -34), due_date: kit.addDays(t, -20), lines: [line(visa, 3), line(pro)] });
    kit.create("payments", { invoice_id: late.id, amount: 2000, date: kit.addDays(t, -18), method: "card", reference: "Sample part payment" });
    mk({ entity: "atc", bill_to: "Sample Importer Ltd", issue_date: kit.addDays(t, -5), due_date: kit.addDays(t, 9), lines: [line(intro)] });
    mk({ entity: "shortlist", bill_to: "Sample Studio FZE", lines: [line(pro)] }, false);
    const x = (entity, vendor, category, amount, vat, days, extra = {}) => kit.create("expenses", { entity, vendor, category, amount, vat, date: kit.addDays(t, -days), description: "Sample", ...extra });
    x("shortlist", "Sample Business Centre", "Rent and office", 5250, 250, 28); x("shortlist", "Sample Free Zone Authority", GOV, 12500, 0, 38, { billable: 1 });
    x("shortlist", "Sample Software Co", "Software and subscriptions", 420, 20, 12); x("atc", "Sample Airline", "Travel and transport", 2310, 0, 9);
    x("shortlist", "Sample Print Shop", "Marketing", 1050, 50, 3, { kind: "bill", due_date: kit.addDays(t, 11), reference: "Sample bill" });
    kit.create("recurring-invoices", { entity: "shortlist", name: "PRO retainer (Sample)", bill_to: "Sample Bakery LLC", lines: [line(pro)], every: "month", next_date: kit.addDays(t, 6) });
  },
  exportTables: ["services", "quotes", "invoices", "credit_notes", "payments", "expenses", "recurring_invoices"],
};
