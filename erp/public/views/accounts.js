// Accounts: invoices and quotes with a printable sheet, money received, expenses and bills (photos read by the AI),
// recurring invoices, the price list, and the reports (VAT, profit, who owes what) with CSV for Zoho Books.
import { $, api, state, scoped, head, tiles, table, list, row, bars, facts, section, split, tag, etag, btn, ask, dialog, closeDialog, act, writer, can, note, day, when,
  money, label, today, setParams, entityField, dropzone, upload, shrink, toast, ENTITY } from "/ui.js";

if (!document.querySelector('link[href="/views/accounts.css"]')) document.head.append($("link", { rel: "stylesheet", href: "/views/accounts.css" }));

const STATUS = { draft: ["Draft", ""], sent: ["Sent", "navy"], "part-paid": ["Part paid", "gold"], paid: ["Paid", "green"], credited: ["Credited", ""], issued: ["Issued", "navy"], void: ["Void", "late"], accepted: ["Accepted", "green"], declined: ["Declined", "late"], unpaid: ["To pay", "gold"] };
const status = (s, overdue) => (overdue > 0 ? tag(`${overdue} days late`, "late") : tag(...(STATUS[s] || [label(s || ""), ""])));
const METHODS = { "bank-transfer": "Bank transfer", card: "Card", cash: "Cash", cheque: "Cheque", "payment-link": "Payment link", other: "Other" };
const field = (text, input, hint, cls = "") => $("label", { className: cls }, text, input, hint && $("small", { textContent: hint }));
const input = (props) => $("input", { type: "text", ...props });
const select = (opts, value) => $("select", {}, ...opts.map(([v, t]) => $("option", { value: v, textContent: t, selected: String(v) === String(value ?? "") })));
const pick = (k, opts, v, all) => { const s = select([["", all], ...opts], v); s.ariaLabel = all; s.onchange = () => setParams({ [k]: s.value, id: "" }); return s; };
const searchBox = (q, text) => $("span", { className: "inline" }, input({ type: "search", placeholder: text, value: q || "", onchange: (e) => setParams({ q: e.target.value }) }));
const fail = (e) => toast(e.message, "bad");
const amt = (n) => money(n).replace(/^AED /, "");
const r2 = (n) => Math.round((+n || 0) * 100) / 100;
async function copy(text) { try { await navigator.clipboard.writeText(text); toast("Copied."); } catch { toast("This browser would not copy it. Select the text and copy it by hand.", "bad"); } }
let refData = null; // categories and payment methods come from the server once
async function ref() { if (!refData) { const r = await api("GET", scoped("accounts-report")); refData = { categories: r.categories }; } return refData; }

// ---------- the line editor shared by invoices, quotes and recurring invoices ----------
function lineEditor(entity, start) {
  const box = $("div", { className: "lines" }), sum = $("p", { className: "sum" }), rows = $("div");
  let services = [];
  const total = () => { let net = 0, vat = 0, gov = 0;
    for (const r of rows.children) { const n = r2((+r.qty.value || 0) * (+r.price.value || 0)); if (r.gov.checked) gov += n; else { net += n; vat += r2(n * (+r.vat.value || 0) / 100); } }
    sum.replaceChildren("Fees ", $("b", { textContent: money(r2(net)) }), " · VAT ", $("b", { textContent: money(r2(vat)) }), gov ? [" · Government fees ", $("b", { textContent: money(r2(gov)) })] : "", " · Total ", $("b", { textContent: money(r2(net + vat + gov)) })); };
  const add = (l = {}) => {
    const svc = select([["", "Write my own"], ...services.map((s) => [s.id, s.name])], l.service_id), desc = input({ value: l.description || "", required: true });
    const qty = input({ type: "number", min: "0", step: "any", value: l.qty ?? 1 }), price = input({ type: "number", step: "0.01", value: l.unit_price ?? "" });
    const vat = input({ type: "number", min: "0", max: "100", step: "any", value: l.vat_rate ?? 5 }), gov = $("input", { type: "checkbox", checked: !!l.gov_fee });
    const r = $("div", { className: "line" }, field("Service", svc, null, "wide"), field("Description", desc, null, "wide"), field("Qty", qty), field("Price", price), field("VAT %", vat),
      $("label", { className: "check" }, gov, "Government fee"), btn("Remove", () => { r.remove(); total(); }, "ghost small"));
    Object.assign(r, { svc, desc, qty, price, vat, gov });
    svc.onchange = () => { const s = services.find((x) => String(x.id) === svc.value); if (!s) return; desc.value = s.name; price.value = s.price; gov.checked = !!s.gov_fee; vat.value = s.gov_fee ? 0 : s.vat_rate; vat.disabled = gov.checked; total(); };
    gov.onchange = () => { if (gov.checked) vat.value = 0; vat.disabled = gov.checked; total(); }; vat.disabled = gov.checked;
    for (const i of [qty, price, vat]) i.oninput = total;
    rows.append(r); total();
  };
  const load = async (e) => { services = (await api("GET", `services?entity=${e}&active=1`)).services; for (const r of rows.children) { const v = r.svc.value; r.svc.replaceChildren(...select([["", "Write my own"], ...services.map((s) => [s.id, s.name])], v).children); } };
  box.append($("h3", { textContent: "Lines" }), rows, btn("Add a line", () => add(), "ghost small"), sum,
    $("small", { className: "note", textContent: "Government fees paid for the client are charged at cost, outside the scope of VAT." }));
  const ready = load(entity).then(() => { (start?.length ? start : [{}]).forEach(add); });
  return { node: box, ready, load, value: () => [...rows.children].map((r) => ({ service_id: r.svc.value ? +r.svc.value : undefined, description: r.desc.value, qty: r.qty.value, unit_price: r.price.value, vat_rate: r.vat.value, gov_fee: r.gov.checked })) };
}

/** New or changed invoice / quote. kind: "invoices" | "quotes". */
async function editDoc(kind, doc, preset = {}) {
  const v = doc || { entity: state.entity || state.me.entities[0], issue_date: today(), ...preset }, isInv = kind === "invoices";
  const ent = !doc && state.me.entities.length > 1 && select(state.me.entities.map((e) => [e, ENTITY[e]]), v.entity);
  const f = { bill_to: input({ value: v.bill_to || "", required: true }), bill_email: input({ type: "email", value: v.bill_email || "" }), bill_trn: input({ value: v.bill_trn || "" }),
    bill_address: $("textarea", { rows: 2, value: v.bill_address || "" }), reference: input({ value: v.reference || "" }), issue_date: input({ type: "date", value: v.issue_date || today() }),
    end: input({ type: "date", value: (isInv ? v.due_date : v.valid_until) || "" }), notes: $("textarea", { rows: 2, value: v.notes || "" }) };
  const lines = lineEditor(v.entity, v.lines); await lines.ready;
  if (ent) ent.onchange = () => lines.load(ent.value);
  const editable = !doc || doc.status === "draft" || (!isInv && !doc.invoice_id);
  dialog(doc ? `Change ${doc.number}` : isInv ? "New invoice" : "New quote", [
    ent && field("Entity", ent), $("div", { className: "two" }, field("Bill to", f.bill_to), field("Email", f.bill_email, "Where the invoice and reminders go"), field("Client TRN", f.bill_trn), field("Their reference", f.reference),
      field(isInv ? "Invoice date" : "Quote date", f.issue_date), field(isInv ? "Due date" : "Valid until", f.end, doc ? null : isInv ? "Empty: the usual payment terms" : "Empty: 30 days")),
    field("Address", f.bill_address), editable ? lines.node : note("The lines of a sent invoice cannot change. Void it and raise a new one."), field("Notes on the document", f.notes),
  ], async () => {
    const body = { bill_to: f.bill_to.value, bill_email: f.bill_email.value, bill_trn: f.bill_trn.value, bill_address: f.bill_address.value, reference: f.reference.value, notes: f.notes.value, issue_date: f.issue_date.value || undefined, [isInv ? "due_date" : "valid_until"]: f.end.value || undefined };
    if (editable) body.lines = lines.value();
    if (!doc) { Object.assign(body, { entity: ent ? ent.value : v.entity, client_id: v.client_id, deal_id: v.deal_id }); const { record } = await api("POST", kind, body); setTimeout(() => setParams({ id: record.id })); }
    else await api("PATCH", `${kind}/${doc.id}`, body);
  }, { wide: true });
}

/** The wording to send with an invoice or a reminder: copy it, or ask for it to be emailed once someone approves. */
function messageDialog(inv, msg, kind, extra = {}) {
  const body = $("textarea", { className: "msgbox", value: msg.body });
  dialog(msg.subject, [facts([["To", msg.to || "No email on the invoice: add one with Change, or send it yourself"], ["Subject", msg.subject]]), body,
    $("div", { className: "a" }, btn("Copy the wording", () => copy(`${msg.subject}\n\n${body.value}`), "ghost small"))],
    async () => { await api("POST", "proposals", { entity: inv.entity, kind, title: `${kind === "invoice.send" ? "Send" : "Remind about"} ${inv.number} to ${inv.bill_to}`, body: body.value, payload: { invoice_id: inv.id, message: body.value, ...extra } });
      toast("Waiting in Approvals. Once approved it goes to the outbox."); }, { save: "Ask to email it", wide: true });
}

// ---------- the printable sheet ----------
function sheet(data, kind) {
  const d = data.doc, s = data.seller, isInv = kind === "invoice", isCn = kind === "credit", cur = d.currency || "AED";
  const stamp = d.status === "paid" ? $("span", { className: "stamp ok", textContent: "Paid" }) : d.status === "credited" ? $("span", { className: "stamp ok", textContent: "Credited" }) : d.status === "void" ? $("span", { className: "stamp", textContent: "Void" }) : d.overdue_days > 0 ? $("span", { className: "stamp", textContent: `${d.overdue_days} days overdue` }) : null;
  const pairs = isCn ? [["Credit note date", day(d.issue_date)], data.invoice && ["Against invoice", `${data.invoice.number} of ${day(data.invoice.issue_date)}`], ["Reason", d.reason]].filter(Boolean)
    : [[isInv ? "Invoice date" : "Quote date", day(d.issue_date)], isInv ? ["Due date", day(d.due_date)] : ["Valid until", day(d.valid_until)], d.reference && ["Your reference", d.reference]].filter(Boolean);
  const t = (a, b, cls = "") => [$("span", { className: cls, textContent: a }), $("span", { className: cls, textContent: b })];
  return $("article", { className: "sheet" },
    $("div", { className: "sheet-top" }, $("div", {}, $("h1", { textContent: isCn ? (d.status === "draft" ? "Draft tax credit note" : "Tax credit note") : isInv ? (d.status === "draft" ? "Draft tax invoice" : "Tax invoice") : "Quotation" }), $("div", { className: "no", textContent: d.number }), stamp),
      $("div", { className: "who right" }, $("b", { textContent: s.name }), [s.address, s.trn && `TRN ${s.trn}`, s.phone, s.email].filter(Boolean).join("\n"))),
    $("div", { className: "sheet-mid" }, $("div", { className: "who" }, $("span", { className: "k", textContent: "Bill to" }), $("b", { textContent: d.bill_to }), [d.bill_address, d.bill_trn && `TRN ${d.bill_trn}`].filter(Boolean).join("\n")),
      $("dl", {}, ...pairs.flatMap(([k, v]) => [$("dt", { textContent: k }), $("dd", { textContent: v })]))),
    table([{ label: "Description", get: (l) => [l.description, l.gov_fee ? $("small", { textContent: "Government fee, at cost, outside the scope of VAT" }) : l.service && l.service !== l.description ? $("small", { textContent: l.service }) : null] },
      { label: "Qty", get: (l) => String(l.qty), num: true }, { label: "Price", get: (l) => amt(l.unit_price), num: true }, { label: "VAT", get: (l) => (l.gov_fee ? "n/a" : `${l.vat_rate}%`), num: true },
      { label: "Amount", get: (l) => amt(l.net), num: true }], d.lines || [], { empty: "No lines yet." }),
    $("div", { className: "sheet-totals" }, ...t("Fees before VAT", money(d.subtotal, cur)), ...t("VAT", money(d.vat, cur)), ...(d.gov_fees ? t("Government fees (no VAT)", money(d.gov_fees, cur)) : []),
      ...t(isCn ? "Total credited" : "Total", money(d.total, cur), "big"), ...(isInv && d.credited ? t("Credited", money(d.credited, cur)) : []),
      ...(isInv && (d.paid || d.credited) ? [...(d.paid ? t("Paid", money(d.paid, cur)) : []), ...t("Balance due", money(d.balance, cur), "big")] : []),
      ...(isCn && d.status === "issued" ? [...t("Set against the invoice", money(d.applied, cur)), ...(d.total > d.applied ? t(d.to_refund > 0 ? "To refund" : "Refunded", money(d.to_refund > 0 ? d.to_refund : d.refunded, cur)) : [])] : [])),
    $("div", { className: "sheet-foot" }, d.notes && $("div", { textContent: d.notes }), isInv && s.bank && $("div", {}, $("span", { className: "k", textContent: "Payment details" }), s.bank),
      isInv && $("div", { textContent: `Please quote ${d.number} with your payment.` }), isCn && $("div", { textContent: "This credit note reduces the invoice named above, including its VAT." })));
}

async function invoicePage(id) {
  const data = await api("GET", `accounts-sheet/invoice/${id}`), d = data.doc, w = writer(), boss = can("owner", "manager");
  const back = btn("All invoices", () => setParams({ id: "" }), "ghost");
  const pay = () => ask(`Money received for ${d.number}`, [{ key: "amount", label: `Amount (balance ${money(d.balance, d.currency)})`, type: "number", value: d.balance, required: true }, { key: "date", label: "Date received", type: "date", value: today() },
    { key: "method", label: "How", options: Object.entries(METHODS).map(([value, l]) => ({ value, label: l })), value: "bank-transfer" }, { key: "reference", label: "Bank reference" }, { key: "payer", label: "Paid by" }],
    (v) => api("POST", `invoices/${d.id}/pay`, { ...v, amount: +v.amount }));
  const addExp = () => { const boxes = data.billable.map((e) => $("label", { className: "check" }, $("input", { type: "checkbox", value: String(e.id) }), `${day(e.date)} · ${e.vendor} · ${e.category} · ${money(e.amount, e.currency)}`));
    dialog("Charge expenses to this client", [note("Government fees go on at cost with no VAT; anything else at its price before VAT, plus 5%."), ...boxes],
      () => api("POST", `invoices/${d.id}/add-expenses`, { expense_ids: boxes.map((b) => b.firstChild).filter((c) => c.checked).map((c) => +c.value) }), { save: "Add to the invoice" }); };
  const actions = [back, btn("Print or save as PDF", () => print(), "ghost"),
    w && d.status === "draft" && btn("Change", () => editDoc("invoices", d)),
    w && d.status !== "void" && btn(d.status === "draft" ? "Mark as sent" : "Wording to send", () => api("POST", `invoices/${d.id}/send`, {}).then((r) => { state.refresh(); messageDialog(r.record, r.message, "invoice.send"); }).catch(fail)),
    w && ["sent", "part-paid"].includes(d.status) && btn("Record money received", pay, "gold"),
    w && d.overdue_days > 0 && btn("Reminder", () => api("POST", `invoices/${d.id}/remind`, {}).then((r) => messageDialog(d, r.message, "invoice.reminder", { stage: r.stage })).catch(fail), "ghost"),
    w && d.status === "draft" && data.billable.length && btn(`Add expenses (${data.billable.length})`, addExp, "ghost"),
    w && data.credit_room > 0 && btn("Credit note", () => creditDialog(d, data.credit_room), "ghost"),
    boss && d.status !== "void" && !d.paid && d.status !== "draft" && btn("Void", () => ask(`Void ${d.number}`, [{ key: "reason", label: "Why", required: true }], (v) => api("POST", `invoices/${d.id}/void`, v), { save: "Void it" }), "no"),
    boss && d.status === "draft" && btn("Delete", act(async () => { if (confirm(`Delete draft ${d.number}?`)) { await api("DELETE", `invoices/${d.id}`); setParams({ id: "" }); } }), "no")];
  return [head(d.number, ...actions.filter(Boolean)), sheet(data, "invoice"),
    split(section("Money received", list(data.payments, (p) => row(money(p.amount, d.currency), [day(p.date), METHODS[p.method] || p.method, p.reference, p.payer].filter(Boolean).join(" · "),
        boss && btn("Remove", act(async () => { if (confirm("Remove this payment? The invoice balance goes back up.")) await api("DELETE", `payments/${p.id}`); }), "ghost small")), "Nothing received yet.")),
      data.credit_notes.length > 0 && section("Credit notes", list(data.credit_notes, (c) => row(`${c.number} · ${money(c.total, c.currency)}`,
        [status(c.status), c.reason, c.status === "issued" && c.to_refund > 0 ? tag(`${money(c.to_refund, c.currency)} to refund`, "gold") : null, c.refunded ? `refunded ${money(c.refunded, c.currency)}` : null].filter(Boolean),
        btn("Open", () => { location.hash = `#/accounts/Credit notes?id=${c.id}`; }, "ghost small")))),
      section("Emails and reminders", list(data.messages, (m) => row(m.title, [tag(label(m.status)), when(m.sent_at || m.created_at)]), "Nothing queued. Approved emails and reminders appear here."),
        facts([["Reminders sent", d.reminders || null], ["Last reminder", d.reminded_at && when(d.reminded_at)], ["Void because", d.void_reason]])))];
}

/** A credit note against an invoice: the invoice's lines to start with (a full credit); change them for a part credit. */
async function creditDialog(inv, room) {
  const reason = input({ required: true, placeholder: "e.g. visa application withdrawn" }), date = input({ type: "date", value: today() });
  const lines = lineEditor(inv.entity, inv.lines); await lines.ready;
  dialog(`Credit note against ${inv.number}`, [note(`Up to ${money(room, inv.currency)} can still be credited. ${room < inv.total ? "Part of this invoice is already credited: change the lines to what is credited now." : "Keep the lines for a full credit, or change them for a part."} Issuing it lowers what the client owes; anything already paid beyond that is owed back to them.`),
    $("div", { className: "two" }, field("Why", reason), field("Credit note date", date)), lines.node],
  async () => { const { record } = await api("POST", "credit-notes", { invoice_id: inv.id, reason: reason.value, issue_date: date.value || undefined, lines: lines.value() });
    toast(`Draft ${record.number} made. Check it, then press Issue.`); setTimeout(() => { location.hash = `#/accounts/Credit notes?id=${record.id}`; }); }, { save: "Make the draft", wide: true });
}
async function creditPage(id) {
  const data = await api("GET", `accounts-sheet/credit/${id}`), d = data.doc, w = writer(), boss = can("owner", "manager");
  const refund = () => ask(`Refund on ${d.number}`, [{ key: "amount", label: `Amount paid back (owed ${money(d.to_refund, d.currency)})`, type: "number", value: d.to_refund, required: true },
    { key: "date", label: "Date", type: "date", value: today() }, { key: "method", label: "How", options: Object.entries(METHODS).map(([value, l]) => ({ value, label: l })), value: "bank-transfer" }, { key: "reference", label: "Bank reference" }],
    (v) => api("POST", `credit-notes/${d.id}/refund`, { ...v, amount: +v.amount }));
  return [head(d.number, btn("All credit notes", () => setParams({ id: "" }), "ghost"), btn("Print or save as PDF", () => print(), "ghost"),
      data.invoice && btn(`Open ${data.invoice.number}`, () => { location.hash = `#/accounts/Invoices?id=${data.invoice.id}`; }, "ghost"),
      w && d.status === "draft" && btn("Issue", act(() => api("POST", `credit-notes/${d.id}/issue`, {}).then(() => toast("Issued. The invoice balance is updated."))), "gold"),
      w && d.status === "draft" && btn("Change the reason", () => ask(`Reason for ${d.number}`, [{ key: "reason", label: "Why", value: d.reason, required: true }], (v) => api("PATCH", `credit-notes/${d.id}`, v)), "ghost"),
      boss && d.status === "issued" && d.to_refund > 0 && btn("Refund paid", refund, "gold"),
      boss && d.status === "issued" && !d.refunded && btn("Void", () => ask(`Void ${d.number}`, [{ key: "reason", label: "Why", required: true }], (v) => api("POST", `credit-notes/${d.id}/void`, v), { save: "Void it" }), "no"),
      boss && d.status === "draft" && btn("Delete", act(async () => { if (confirm(`Delete draft ${d.number}?`)) { await api("DELETE", `credit-notes/${d.id}`); setParams({ id: "" }); } }), "no")),
    sheet(data, "credit"),
    d.status === "issued" && facts([["Refund date", d.refund_date && day(d.refund_date)], ["Refunded by", d.refund_method && METHODS[d.refund_method]], ["Refund reference", d.refund_reference]]),
    d.void_reason && note(`Void because: ${d.void_reason}`)].filter(Boolean);
}

async function quotePage(id) {
  const data = await api("GET", `accounts-sheet/quote/${id}`), d = data.doc, w = writer();
  const toInv = () => api("POST", `quotes/${d.id}/to-invoice`, {}).then((r) => { toast(`Invoice ${r.invoice.number} raised as a draft.`); location.hash = `#/accounts/Invoices?id=${r.invoice.id}`; }).catch(fail);
  return [head(d.number, btn("All quotes", () => setParams({ id: "" }), "ghost"), btn("Print or save as PDF", () => print(), "ghost"),
      w && !d.invoice_id && btn("Change", () => editDoc("quotes", d)),
      w && !d.invoice_id && d.status !== "sent" && d.status !== "declined" && btn("Mark as sent", act(() => api("PATCH", `quotes/${d.id}`, { status: "sent" })), "ghost"),
      w && !d.invoice_id && d.status !== "declined" && btn("Accepted: raise the invoice", toInv, "gold"),
      w && !d.invoice_id && d.status !== "declined" && btn("Declined", act(() => api("PATCH", `quotes/${d.id}`, { status: "declined" })), "no"),
      d.invoice_id && btn("Open the invoice", () => { location.hash = `#/accounts/Invoices?id=${d.invoice_id}`; }, "ghost")),
    sheet(data, "quote")];
}

// ---------- expenses ----------
async function sendPhotos(files, entity) {
  let n = 0;
  for (const f of files) { try { const blob = await upload(await shrink(f)); await api("POST", "inbox", { blob_id: blob.id, entity: entity || undefined, note: "Sent from Accounts: a receipt, a bill to pay or proof of a payment." }); n++; } catch (e) { toast(`${f.name}: ${e.message}`, "bad"); } }
  if (n) toast(`${n} sent. ${state.me.ai ? "The Desk is reading them; each one appears here or in Approvals." : "Stored; they are read once the AI key is connected."}`);
  await state.refresh();
  if (n && state.me.ai) for (const ms of [6000, 15000, 30000]) setTimeout(() => location.hash.includes("accounts") && state.refresh(), ms);
}
async function editExpense(e) {
  const { categories } = await ref(), v = e || { kind: "expense", date: today(), category: "Other", vat_reclaim: true };
  ask(e ? `Change: ${e.vendor}` : "New expense or bill", [...(e ? [] : entityField()),
    { key: "kind", label: "What", options: [{ value: "expense", label: "Expense, already paid" }, { value: "bill", label: "Bill to pay" }], value: v.kind },
    { key: "vendor", label: "Paid to", value: v.vendor, required: true }, { key: "category", label: "Category", options: categories, value: v.category },
    { key: "amount", label: "Total paid, VAT included", type: "number", value: v.amount, required: true }, { key: "vat", label: "VAT in it", type: "number", value: v.vat ?? 0, hint: "0 if the receipt shows none" },
    { key: "date", label: "Date", type: "date", value: v.date }, { key: "due_date", label: "Due date (bills)", type: "date", value: v.due_date },
    { key: "reference", label: "Their invoice or receipt number", value: v.reference }, { key: "description", label: "What for", value: v.description },
    { key: "paid_by", label: "Paid through", value: v.paid_by, placeholder: "e.g. company card, petty cash" }, { key: "vat_reclaim", label: "Reclaim the VAT on our return", type: "checkbox", value: !!v.vat_reclaim },
    { key: "billable", label: "Charge this to a client", type: "checkbox", value: !!v.billable }, { key: "notes", label: "Notes", type: "textarea", value: v.notes }],
    (x) => { const body = { ...x, amount: +x.amount, vat: +x.vat || 0, date: x.date || undefined, due_date: x.due_date || undefined }; return e ? api("PATCH", `expenses/${e.id}`, body) : api("POST", "expenses", body); });
}
async function openExpense(e) {
  const file = e.file_id ? await api("GET", `files/${e.file_id}`).then((r) => r.record).catch(() => null) : null;
  dialog(`${e.vendor}: ${money(e.amount, e.currency)}`, [facts([["Entity", ENTITY[e.entity]], ["What", e.kind === "bill" ? "Bill" : "Expense"], ["Status", e.status === "paid" ? `Paid${e.paid_date ? " on " + day(e.paid_date) : ""}` : "To pay"],
      ["Date", day(e.date)], ["Due", e.due_date && day(e.due_date)], ["Category", e.category], ["VAT in it", money(e.vat, e.currency)], ["VAT reclaimed", e.vat_reclaim ? "Yes" : "No"], ["Reference", e.reference], ["Supplier TRN", e.vendor_trn],
      ["What for", e.description], ["Paid through", e.paid_by], ["Charged to a client", e.billable ? (e.billed_invoice_id ? "Yes, on an invoice" : "Yes, not yet invoiced") : null], ["Notes", e.notes]]),
    file?.blob_id && $("p", {}, $("a", { href: `/api/blobs/${file.blob_id}`, target: "_blank", rel: "noopener", textContent: "Open the photo or file" })),
    writer() && $("div", { className: "a" }, btn("Change", () => { closeDialog(); editExpense(e); }, "ghost small"),
      e.status === "unpaid" && btn("Mark as paid today", act(async () => { await api("PATCH", `expenses/${e.id}`, { status: "paid" }); closeDialog(); }), "small"),
      can("owner", "manager") && !e.billed_invoice_id && btn("Remove", act(async () => { if (confirm("Remove this expense?")) { await api("DELETE", `expenses/${e.id}`); closeDialog(); } }), "no small"))], null, { wide: true });
}

const docCols = (kind) => [{ label: "Number", get: (d) => d.number }, { label: "For", get: (d) => d.bill_to }, { label: "Entity", get: (d) => etag(d.entity) },
  { label: "Date", get: (d) => day(d.issue_date) }, kind === "invoices" ? { label: "Due", get: (d) => day(d.due_date) } : { label: "Valid until", get: (d) => day(d.valid_until) },
  { label: "Status", get: (d) => status(d.status, d.overdue_days) }, { label: "Total", get: (d) => money(d.total, d.currency), num: true },
  ...(kind === "invoices" ? [{ label: "Balance", get: (d) => (d.status === "void" ? "" : money(d.balance, d.currency)), num: true }] : [])];

export default { id: "accounts", label: "Accounts", group: "Departments", area: "accounts", tabs: {
  Overview: async () => {
    const [{ tiles: t }, r] = await Promise.all([api("GET", scoped("dashboard")).then((d) => d.sections.find((s) => s.id === "accounts") || { tiles: [] }), api("GET", scoped("accounts-report"))]);
    const late = r.aging.rows.filter((x) => x.bucket).sort((a, b) => b.days - a.days);
    return [head("Accounts", writer() && btn("New invoice", () => editDoc("invoices"), "gold"), writer() && btn("New expense", () => editExpense(), "ghost")),
      tiles(t),
      writer() && dropzone("Drop receipts, bills and payment proofs", (fs) => sendPhotos(fs, state.entity)),
      note("Photos of receipts and supplier bills become expenses; a bank transfer screenshot is matched to its invoice. Anything the Desk is unsure about waits in Automation, Approvals."),
      split(section("Overdue", table([{ label: "Invoice", get: (x) => x.number }, { label: "For", get: (x) => x.bill_to }, { label: "Late", get: (x) => `${x.days} days` }, { label: "Balance", get: (x) => money(x.balance), num: true }], late,
          { onRow: (x) => { location.hash = `#/accounts/Invoices?id=${x.id}`; }, empty: "Nothing is overdue. Invoices past their due date appear here, and the Collections agent drafts the reminders." })),
        section("Who owes what", bars(r.aging.buckets.map((b) => ({ label: b.label, value: b.value, note: `${b.count}` })), { unit: "AED " })))];
  },
  Invoices: async ({ params }) => {
    if (params.id) return invoicePage(params.id);
    const s = params.status || "", q = params.q || "";
    const all = (await api("GET", scoped(`invoices${q ? "?q=" + encodeURIComponent(q) : ""}`))).invoices;
    const rows = all.filter((i) => !s || (s === "open" ? ["sent", "part-paid"].includes(i.status) : s === "overdue" ? i.overdue_days > 0 : i.status === s));
    return [head("Invoices", searchBox(q, "Number or client"), pick("status", [["draft", "Drafts"], ["open", "Unpaid"], ["overdue", "Overdue"], ["paid", "Paid"], ["credited", "Credited"], ["void", "Void"]], s, "Every invoice"),
        writer() && btn("New invoice", () => editDoc("invoices"), "gold")),
      table(docCols("invoices"), rows, { onRow: (i) => setParams({ id: i.id }), empty: s || q ? "Nothing matches." : "No invoices yet. Raise one with New invoice; a won sale raises its draft by itself." })];
  },
  "Credit notes": async ({ params }) => {
    if (params.id) return creditPage(params.id);
    const s = params.status || "", { "credit-notes": items } = await api("GET", scoped(`credit-notes${s ? "?status=" + s : ""}`));
    return [head("Credit notes", pick("status", [["draft", "Drafts"], ["issued", "Issued"], ["void", "Void"]], s, "Every credit note")),
      note("A credit note is raised from its invoice (open the invoice, then Credit note). It lowers what the client owes, and the VAT and revenue of the period it is issued in."),
      table([{ label: "Number", get: (c) => c.number }, { label: "Invoice", get: (c) => c.invoice_number }, { label: "For", get: (c) => c.bill_to }, { label: "Entity", get: (c) => etag(c.entity) },
        { label: "Date", get: (c) => day(c.issue_date) }, { label: "Status", get: (c) => (c.status === "issued" && c.to_refund > 0 ? tag("To refund", "gold") : status(c.status)) }, { label: "Total", get: (c) => money(c.total, c.currency), num: true }],
        items, { onRow: (c) => setParams({ id: c.id }), empty: s ? "Nothing matches." : "No credit notes yet." })];
  },
  Quotes: async ({ params }) => {
    if (params.id) return quotePage(params.id);
    const s = params.status || "", { quotes } = await api("GET", scoped(`quotes${s ? "?status=" + s : ""}`));
    return [head("Quotes", pick("status", [["draft", "Drafts"], ["sent", "Sent"], ["accepted", "Accepted"], ["declined", "Declined"]], s, "Every quote"), writer() && btn("New quote", () => editDoc("quotes"), "gold")),
      table(docCols("quotes"), quotes, { onRow: (x) => setParams({ id: x.id }), empty: s ? "Nothing matches." : "No quotes yet. An accepted quote becomes an invoice in one tap." })];
  },
  Expenses: async ({ params }) => {
    const { categories } = await ref(), p = { status: params.status || "", kind: params.kind || "", category: params.category || "", q: params.q || "" };
    const qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v)).toString(), { expenses } = await api("GET", scoped("expenses" + (qs ? "?" + qs : "")));
    const sum = r2(expenses.reduce((n, e) => n + e.amount, 0));
    return [head("Expenses and bills", searchBox(p.q, "Supplier or reference"), pick("kind", [["expense", "Expenses"], ["bill", "Bills"]], p.kind, "Expenses and bills"),
        pick("status", [["unpaid", "To pay"], ["paid", "Paid"]], p.status, "Paid or not"), pick("category", categories.map((c) => [c, c]), p.category, "Every category"),
        writer() && btn("New", () => editExpense(), "gold")),
      writer() && dropzone("Drop receipts and bills", (fs) => sendPhotos(fs, state.entity)),
      table([{ label: "Date", get: (e) => day(e.date) }, { label: "Paid to", get: (e) => e.vendor }, { label: "Entity", get: (e) => etag(e.entity) }, { label: "Category", get: (e) => e.category },
        { label: "Status", get: (e) => (e.status === "unpaid" ? tag(e.due_date ? `To pay by ${day(e.due_date)}` : "To pay", e.due_date && e.due_date < today() ? "late" : "gold") : e.billable ? tag(e.billed_invoice_id ? "Charged on" : "To charge", "navy") : "") },
        { label: "VAT", get: (e) => amt(e.vat), num: true }, { label: "Amount", get: (e) => money(e.amount, e.currency), num: true }], expenses,
        { onRow: openExpense, empty: Object.values(p).some(Boolean) ? "Nothing matches." : "No expenses yet. Drop a photo of a receipt above, or add one with New." }),
      expenses.length > 0 && note(`${expenses.length} shown, ${money(sum)} in all.`)];
  },
  Recurring: async () => {
    const { "recurring-invoices": items } = await api("GET", scoped("recurring-invoices"));
    const edit = async (r) => { const v = r || { entity: state.entity || state.me.entities[0], every: "month", next_date: today(), active: 1 };
      const ent = !r && state.me.entities.length > 1 && select(state.me.entities.map((e) => [e, ENTITY[e]]), v.entity);
      const f = { name: input({ value: v.name || "", required: true }), bill_to: input({ value: v.bill_to || "", required: true }), bill_email: input({ type: "email", value: v.bill_email || "" }),
        every: select([["month", "Every month"], ["quarter", "Every quarter"], ["year", "Every year"]], v.every), next: input({ type: "date", value: v.next_date, required: true }), active: $("input", { type: "checkbox", checked: !!v.active }) };
      const lines = lineEditor(v.entity, v.lines); await lines.ready; if (ent) ent.onchange = () => lines.load(ent.value);
      dialog(r ? `Change: ${r.name}` : "New recurring invoice", [ent && field("Entity", ent), $("div", { className: "two" }, field("Name", f.name, "e.g. PRO retainer"), field("Bill to", f.bill_to), field("Email", f.bill_email), field("Repeats", f.every), field("Next invoice on", f.next)),
        $("label", { className: "check" }, f.active, "Active"), lines.node], () => { const body = { name: f.name.value, bill_to: f.bill_to.value, bill_email: f.bill_email.value, every: f.every.value, next_date: f.next.value, active: f.active.checked, lines: lines.value() };
        return r ? api("PATCH", `recurring-invoices/${r.id}`, body) : api("POST", "recurring-invoices", { ...body, entity: ent ? ent.value : v.entity }); }, { wide: true }); };
    return [head("Recurring invoices", writer() && btn("New", () => edit(), "gold")),
      note("On the date, the Recurring agent raises the draft and asks in Approvals before it is made."),
      table([{ label: "Name", get: (r) => r.name }, { label: "For", get: (r) => r.bill_to }, { label: "Entity", get: (r) => etag(r.entity) }, { label: "Repeats", get: (r) => label(r.every) },
        { label: "Next", get: (r) => (r.active ? day(r.next_date) : tag("Paused")) }, { label: "Total", get: (r) => money(r.total), num: true }], items,
        { onRow: writer() ? edit : null, empty: "No recurring invoices yet. Add retainers and yearly renewals here so they are never forgotten." })];
  },
  Services: async () => {
    const { services } = await api("GET", scoped("services")), boss = can("owner", "manager");
    const edit = (s) => ask(s ? `Change: ${s.name}` : "New service", [...(s ? [] : entityField()), { key: "name", label: "Name", value: s?.name, required: true }, { key: "description", label: "Description", type: "textarea", value: s?.description },
      { key: "price", label: "Price before VAT", type: "number", value: s?.price ?? 0 }, { key: "vat_rate", label: "VAT %", type: "number", value: s?.vat_rate ?? 5 },
      { key: "gov_fee", label: "Government fee, charged at cost with no VAT", type: "checkbox", value: !!s?.gov_fee }, { key: "active", label: "Offered", type: "checkbox", value: s ? !!s.active : true }],
      (v) => { const body = { ...v, price: +v.price || 0, vat_rate: +v.vat_rate || 0 }; return s ? api("PATCH", `services/${s.id}`, body) : api("POST", "services", body); });
    return [head("Services and prices", boss && btn("New service", () => edit(), "gold")),
      table([{ label: "Service", get: (s) => s.name }, { label: "Entity", get: (s) => etag(s.entity) }, { label: "VAT", get: (s) => (s.gov_fee ? "Government fee" : `${s.vat_rate}%`) },
        { label: "Offered", get: (s) => (s.active ? "" : tag("No")) }, { label: "Price", get: (s) => money(s.price), num: true }], services,
        { onRow: boss ? edit : null, empty: "No services yet. Each one fills an invoice line with its name, price and VAT." })];
  },
  Reports: async ({ params }) => {
    const from = params.from || today().slice(0, 4) + "-01-01", to = params.to || today();
    const r = await api("GET", scoped(`accounts-report?from=${from}&to=${to}`)), v = r.vat;
    const date = (k, val) => $("span", { className: "inline" }, input({ type: "date", value: val, ariaLabel: k === "from" ? "From" : "To", onchange: (e) => setParams({ [k]: e.target.value }) }));
    const csv = (what, text) => $("a", { className: "b ghost", href: "/api/" + scoped(`accounts-export/${what}?from=${from}&to=${to}`), download: `desk-${what}.csv`, textContent: text });
    return [head("Reports", date("from", from), date("to", to), csv("invoices", "Invoices CSV"), csv("credit-notes", "Credit notes CSV"), csv("expenses", "Expenses CSV")),
      note("Figures use the invoice date and the receipt date; drafts and void invoices are left out. The ledger of record is Zoho Books: import the CSV files there."),
      tiles([{ label: "Invoiced, before VAT", value: money(r.revenue), hint: `${r.invoices} invoices${r.credit_notes?.count ? `, less ${r.credit_notes.count} credit note${r.credit_notes.count === 1 ? "" : "s"}` : ""}`, tone: "gold" }, { label: "Expenses", value: money(r.expenses), hint: "Real cost, reclaimed VAT and government fees left out" },
        { label: "Profit", value: money(r.profit), tone: r.profit < 0 ? "red" : "green" }, { label: "Money received", value: money(r.collected) }]),
      split(section("VAT return", facts([["Standard-rated sales", money(v.taxable_sales)], ["Zero-rated sales", money(v.zero_rated_sales)], ["Government fees (outside scope)", money(v.out_of_scope)],
          ["VAT on sales", money(v.output_vat)], ["Purchases with VAT", money(v.purchases)], ["VAT on purchases", money(v.input_vat)], [v.net >= 0 ? "VAT to pay" : "VAT to reclaim", money(Math.abs(v.net))]]),
          note("Check every figure against Zoho Books before filing with the tax authority.")),
        section("Government fees", facts([["Charged to clients", money(r.gov_fees.billed)], ["Paid to authorities", money(r.gov_fees.paid)]]),
          note("These should roughly match over time; a gap means a fee was paid and not charged on."))),
      section("Last twelve months", table([{ label: "Month", get: (m) => m.label }, { label: "Invoiced", get: (m) => amt(m.revenue), num: true }, { label: "Expenses", get: (m) => amt(m.expenses), num: true }, { label: "Received", get: (m) => amt(m.collected), num: true }], [...r.by_month].reverse())),
      split(section("Fees by service", bars(r.by_service.slice(0, 10), { unit: "AED " })), section("Spending by category", bars(r.by_category.slice(0, 10), { unit: "AED " }))),
      r.by_entity.length > 1 && section("By entity", table([{ label: "Entity", get: (e) => e.label }, { label: "Invoiced", get: (e) => amt(e.revenue), num: true }, { label: "Expenses", get: (e) => amt(e.expenses), num: true },
        { label: "Profit", get: (e) => amt(e.profit), num: true }, { label: "VAT net", get: (e) => amt(e.vat_net), num: true }, { label: "Unpaid", get: (e) => amt(e.unpaid), num: true }], r.by_entity)),
      section("Who owes what", table([{ label: "Invoice", get: (x) => x.number }, { label: "For", get: (x) => x.bill_to }, { label: "Due", get: (x) => day(x.due_date) }, { label: "Late", get: (x) => (x.days ? `${x.days} days` : "") }, { label: "Balance", get: (x) => money(x.balance), num: true }],
        r.aging.rows, { onRow: (x) => { location.hash = `#/accounts/Invoices?id=${x.id}`; }, empty: "Nobody owes anything right now." }))];
  },
} };
