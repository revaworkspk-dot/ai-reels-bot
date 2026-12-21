// Client subscriptions (owners' request, 8 Dec 2026): everything we buy or manage for a client (email, Microsoft 365 / Google Workspace,
// domains, software, phone lines...), with the login email and login type, who pays and with which card, the price and when it renews.
// When Shortlist pays with its own card or bank, the client owes Shortlist: each charge becomes a billable expense on Shortlist's side
// (Accounts: put it on the client's next invoice) and, when the client has books, an entry in them (cost against 2175 Due to Shortlist).
// "Owed to Shortlist" adds up, per client, the charges not yet invoiced and the unpaid invoices.
// Card details: only a name for the card ("Shortlist Amex ending 1234"); a full card number is refused.
const CYCLES = { monthly: 1, quarterly: 3, yearly: 12, "one-off": 0 };
const PAYERS = { "shortlist-card": "Shortlist's card", "shortlist-bank": "Shortlist's bank", "client-card": "Client's card", "client-bank": "Client's bank", other: "Other" };
const LOGIN_TYPES = ["email", "business_app", "government", "bank", "social", "device", "other"];
const KINDS = ["email", "office-suite", "domain", "hosting", "software", "phone", "government", "other"];
const fmt = (n, cur = "AED") => `${cur} ${Number(n || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const byShortlist = (p) => String(p || "").startsWith("shortlist-");
/** `n` months on, on the anchor day (default: the date's own day) or the month's last day when shorter: a renewal on the 31st stays at month end. */
function addMonths(date, n, anchor) {
  const [y, m, d] = date.split("-").map(Number), first = new Date(Date.UTC(y, m - 1 + n, 1)), last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(+anchor || d, last)).padStart(2, "0")}`;
}
/** AED per unit of a currency (the dirham is pegged to the US dollar). Owners can add or change rates in the setting "fx.aed_per", e.g. {"EUR": 4.0}. */
const AED_PER = { AED: 1, USD: 3.6725 };
const rateFor = (kit, cur) => { const set = kit.setting("*", "fx.aed_per", null) || {}, r = +(set[cur] ?? AED_PER[cur]); return r > 0 ? r : null; };
/** VAT 5% lines that balance to the fils: the largest net whose net + VAT (as the books work it out) is not over the amount, and what is left over. */
function vatSplit(kit, amount) {
  let net = kit.round2(amount / 1.05) + 0.02;
  for (let i = 0; i < 6; i++, net = kit.round2(net - 0.01)) { const vat = kit.round2(net * 5 / 100); if (kit.round2(net + vat) <= amount) return { net: kit.round2(net), vat, rest: kit.round2(amount - net - vat) }; }
  return { net: kit.round2(amount / 1.05), vat: kit.round2(amount - kit.round2(amount / 1.05)), rest: 0 };
}
const client = (kit, id) => { try { return kit.sql.all(`SELECT * FROM clients WHERE id = ? AND entity IN (${kit.marks})`, +id, ...kit.mine)[0] || null; } catch { return null; } };
/** Our own company in the clients register (its subscriptions are not recharged): the client whose name is the entity's legal name. */
function isSelf(kit, c) {
  if (!c) return false;
  const legal = String(kit.setting(c.entity, "company.legal_name", "") || "").toLowerCase().replace(/[^a-z0-9]/g, ""), name = String(c.name).toLowerCase().replace(/[^a-z0-9]/g, "");
  const own = { shortlist: "shortlist", atc: "africatradeconnect" }[c.entity]; // also when no legal name is set: "Shortlist Consultancy FZE" is our own
  return (!!legal && (name === legal || name.startsWith(legal) || legal.startsWith(name))) || (!!own && name.startsWith(own));
}
/** Keeps the renewal date under Expiries / Renewals (dated_items kind "subscription"). */
function syncDate(kit, s) {
  const open = kit.sql.all("SELECT * FROM dated_items WHERE ref_type = 'subscription' AND ref_id = ? AND status = 'active'", s.id)[0];
  const want = s.status === "active" && s.renews_on ? { title: `${s.name} renews (${s.client_name || "our own"})`, expires: s.renews_on } : null;
  if (!want) { if (open) kit.sql.run("UPDATE dated_items SET status = 'closed', updated_at = ? WHERE id = ?", kit.now(), open.id); return; }
  if (open) kit.sql.run("UPDATE dated_items SET title = ?, expires = ?, updated_at = ? WHERE id = ?", want.title, want.expires, kit.now(), open.id);
  else kit.create("dated-items", { entity: s.entity, kind: "subscription", title: want.title, expires: want.expires, authority: s.provider, ref_type: "subscription", ref_id: s.id });
}

/** Records one charge: Shortlist's billable expense when we paid, and the entry in the client's books when it has books. */
function charge(kit, s, body = {}) {
  const given = kit.round2(body.amount ?? s.amount), date = kit.isDate(body.date) ? body.date : kit.today, paid_by = body.paid_by || s.paid_by;
  if (!(given > 0)) kit.fail(400, "Give the amount charged (VAT included)");
  if (!PAYERS[paid_by]) kit.fail(400, `Paid by is one of: ${Object.keys(PAYERS).join(", ")}`);
  // a charge in another currency is converted to the firm's currency (AED) at the stored rate, or refused: never booked as if it were dirhams
  const cur = String(s.currency || "AED").toUpperCase(), home = String(kit.setting(s.entity, "company.currency", "AED") || "AED").toUpperCase();
  const rate = cur === home ? 1 : home === "AED" ? rateFor(kit, cur) : null;
  if (!rate) kit.fail(400, `This subscription is priced in ${cur} and there is no rate to turn it into ${home}. Add the rate in the setting "fx.aed_per" (e.g. {"${cur}": 4.1}), or record the charge in ${home} by changing the subscription's currency.`);
  const amount = kit.round2(given * rate), gross = s.vat_rate ? amount * s.vat_rate / (100 + s.vat_rate) : 0;
  const vat = kit.round2(body.vat != null ? body.vat * rate : gross);
  if (vat < 0 || vat > amount) kit.fail(400, "The VAT cannot be more than the amount");
  if (kit.sql.all("SELECT 1 FROM subscription_charges WHERE subscription_id = ? AND date = ? AND amount = ?", s.id, date, amount).length) kit.fail(409, "This charge is already recorded");
  const c = s.client_id ? client(kit, s.client_id) : null, recharge = byShortlist(paid_by) && c && !isSelf(kit, c) && s.recharge !== 0;
  const notes = rate !== 1 ? [`${fmt(given, cur)} converted at ${rate} ${home} per ${cur}`] : [];
  let expense_id = null, journal_id = null;
  if (byShortlist(paid_by)) { // Shortlist's side: an expense; billable to the client unless it is our own
    try {
      expense_id = kit.create("expenses", { entity: s.entity, vendor: s.provider || s.name, description: `${s.name}${s.plan ? ` (${s.plan})` : ""}${c ? ` for ${c.name}` : ""}`, date, amount, vat,
        category: "Software and subscriptions", paid_by: PAYERS[paid_by] + (s.card_label ? ` - ${s.card_label}` : ""), client_id: c?.id ?? null, billable: recharge ? 1 : 0, notes: `Subscription #${s.id}` }).id;
    } catch (e) { if (e?.status) notes.push(`not added to Accounts (${e.message})`); else throw e; }
  }
  const book = c ? kit.sql.all("SELECT * FROM book_clients WHERE client_id = ? AND status = 'active'", c.id)[0] : null;
  if (book && !isSelf(kit, c)) { // the client's books: the cost, against what they owe Shortlist or what they paid themselves
    const counter = byShortlist(paid_by) ? "2175" : "1220", head = s.book_head || "6350";
    // a VAT-registered book reclaims 5% VAT: the cost and its VAT line add up to the amount to the fils (a fils left over is booked as cost);
    // a book that is not VAT registered (or VAT at another rate, e.g. abroad) carries the whole amount as the cost, with no VAT line
    const split = vat && book.vat_registered && +s.vat_rate === 5 ? vatSplit(kit, amount) : null;
    const costLines = split ? [{ account_code: head, debit: split.net, vat_code: "SR", description: s.name }, ...(split.rest > 0 ? [{ account_code: head, debit: split.rest, vat_code: "OS", description: `${s.name} (rounding)` }] : [])]
      : [{ account_code: head, debit: amount, vat_code: "OS", description: s.name }];
    try {
      const r = kit.REGISTRY.EXEC["books.post"].run(kit, { entity: book.entity, book_id: book.id, date, memo: `${s.name}${s.plan ? ` (${s.plan})` : ""}: ${PAYERS[paid_by].toLowerCase()}`, reference: `SUB-${s.id}`, party: s.provider || null, source: "subscription",
        lines: [...costLines, { account_code: counter, credit: amount, description: byShortlist(paid_by) ? "Paid by Shortlist for you" : PAYERS[paid_by] }] });
      journal_id = r.id;
    } catch (e) { if (e?.status) notes.push(`not posted to the client's books (${e.message})`); else throw e; }
  }
  const t = kit.now();
  kit.sql.run("INSERT INTO subscription_charges (entity, subscription_id, client_id, date, amount, vat, paid_by, recharge, expense_id, journal_id, notes, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    s.entity, s.id, c?.id ?? null, date, amount, vat, paid_by, recharge ? 1 : 0, expense_id, journal_id, notes.join("; ") || null, kit.user.id, t, t);
  const ch = kit.sql.all("SELECT * FROM subscription_charges WHERE id = last_insert_rowid()")[0];
  const next = CYCLES[s.cycle] && s.renews_on && date >= kit.addDays(s.renews_on, -20) ? addMonths(s.renews_on, CYCLES[s.cycle], s.anchor_day) : s.renews_on; // paid around the renewal date: it moves on one cycle
  if (next !== s.renews_on) kit.sql.run("UPDATE subscriptions SET renews_on = ?, updated_at = ? WHERE id = ?", next, t, s.id);
  kit.log("charge", "subscriptions", s.id, s.entity, null, { charge: ch.id, amount, paid_by, recharge: !!recharge, expense_id, journal_id, renews_on: next }, "clients");
  syncDate(kit, kit.sql.all("SELECT s.*, c.name AS client_name FROM subscriptions s LEFT JOIN clients c ON c.id = s.client_id WHERE s.id = ?", s.id)[0]);
  return { charge: ch, owed_by_client: recharge ? amount : 0, renews_on: next, notes };
}

/** What each client owes Shortlist: charges paid by Shortlist not yet on an invoice, plus unpaid invoices. */
function owed(kit, clientId) {
  const sc = kit.scope, m = sc.map(() => "?").join(",") || "''";
  const where = clientId ? " AND client_id = ?" : "", arg = clientId ? [+clientId] : [];
  let unbilled = [], invoices = [];
  try { unbilled = kit.sql.all(`SELECT client_id, ROUND(SUM(amount), 2) AS amount, COUNT(*) AS n FROM expenses WHERE billable = 1 AND billed_invoice_id IS NULL AND client_id IS NOT NULL AND entity IN (${m})${where} GROUP BY client_id`, ...sc, ...arg); } catch { /* no Accounts */ }
  try { invoices = kit.sql.all(`SELECT client_id, ROUND(SUM(balance), 2) AS amount, COUNT(*) AS n FROM invoices WHERE status IN ('sent','part-paid') AND balance > 0 AND client_id IS NOT NULL AND entity IN (${m})${where} GROUP BY client_id`, ...sc, ...arg); } catch { /* no Accounts */ }
  const ids = [...new Set([...unbilled, ...invoices].map((r) => r.client_id))];
  return ids.map((id) => { const c = client(kit, id), u = unbilled.find((r) => r.client_id === id), i = invoices.find((r) => r.client_id === id);
    return { client_id: id, client: c?.name || `Client ${id}`, to_invoice: u?.amount || 0, charges: u?.n || 0, invoiced_unpaid: i?.amount || 0, invoices: i?.n || 0, total: kit.round2((u?.amount || 0) + (i?.amount || 0)) }; })
    .filter((r) => r.total > 0).sort((a, b) => b.total - a.total);
}

const resources = {
  subscriptions: { area: "clients", fields: ["entity", "client_id", "name", "kind", "provider", "plan", "login_email", "login_type", "vault_item_id", "seats", "amount", "currency", "vat_rate", "cycle",
      "start_date", "renews_on", "auto_renew", "paid_by", "card_label", "recharge", "book_head", "status", "notes"], required: ["name"], order: "status = 'active' DESC, renews_on IS NULL, renews_on",
    enums: { kind: KINDS, login_type: LOGIN_TYPES, cycle: Object.keys(CYCLES), paid_by: Object.keys(PAYERS), status: ["active", "trial", "cancelled"] }, dates: ["start_date", "renews_on"],
    numbers: ["client_id", "vault_item_id", "seats", "amount", "vat_rate"], bools: ["auto_renew", "recharge"], filters: ["client_id", "status", "paid_by", "kind"], search: ["name", "provider", "login_email", "plan"],
    defaults: { kind: "other", cycle: "monthly", paid_by: "client-card", status: "active", auto_renew: 1, recharge: 1, vat_rate: 5, currency: "AED" },
    prepare: (kit, row, before) => {
      if (row.client_id != null) { const c = client(kit, row.client_id) || kit.fail(400, "Pick the client from the clients register"); if (!before) row.entity = c.entity; }
      if (row.login_email) { row.login_email = String(row.login_email).trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(row.login_email)) kit.fail(400, "The login email is not an email address"); }
      if (row.card_label != null) { row.card_label = String(row.card_label).trim().slice(0, 80); if (/\d[\d\s-]{11,}\d/.test(row.card_label)) kit.fail(400, "Never store a card number: give the card a name, e.g. \"Shortlist Amex ending 1234\""); }
      if (row.amount != null) { row.amount = kit.round2(row.amount); if (row.amount < 0) kit.fail(400, "The price cannot be below zero"); }
      if (row.vat_rate != null && !(row.vat_rate >= 0 && row.vat_rate <= 100)) kit.fail(400, "The VAT rate is between 0 and 100");
      if (row.currency) row.currency = String(row.currency).toUpperCase().slice(0, 3);
      if (row.vault_item_id) { let ok = false; try { ok = !!kit.sql.all("SELECT 1 FROM vault_items WHERE id = ?", +row.vault_item_id).length; } catch { /* no vault */ } if (!ok) kit.fail(400, "That vault login was not found"); }
      if (!before) { row.created_by = kit.user.id; if (!row.renews_on && row.start_date && CYCLES[row.cycle ?? "monthly"]) { let d = row.start_date; while (d < kit.today) d = addMonths(d, CYCLES[row.cycle ?? "monthly"], +row.start_date.slice(8)); row.renews_on = d; row.anchor_day = +row.start_date.slice(8); } }
      if (row.renews_on && row.renews_on !== before?.renews_on && !row.anchor_day) row.anchor_day = +row.renews_on.slice(8); // the day it renews on, kept through short months
    },
    after: (kit, rec) => syncDate(kit, { ...rec, client_name: client(kit, rec.client_id)?.name }),
    beforeDelete: (kit, rec) => { if (kit.sql.all("SELECT 1 FROM subscription_charges WHERE subscription_id = ?", rec.id).length) kit.fail(400, "It has charges recorded: set it to cancelled instead"); kit.sql.run("DELETE FROM dated_items WHERE ref_type = 'subscription' AND ref_id = ?", rec.id); },
    shape: (rec, kit) => ({ ...rec, client_name: client(kit, rec.client_id)?.name || null, paid_by_label: PAYERS[rec.paid_by], by_shortlist: byShortlist(rec.paid_by),
      charges: kit.sql.all("SELECT * FROM subscription_charges WHERE subscription_id = ? ORDER BY date DESC, id DESC LIMIT 24", rec.id) }),
    actions: { charge: (kit, s, body) => { kit.canWrite(); return kit.atomic(() => ({ ...charge(kit, s, body), record: kit.get("subscriptions", s.id) })); } } },
};

const PAYLOAD = "{ client_id (GET /api/clients?q=; our own company is in the register too), name (e.g. 'Google Workspace'), kind: email|office-suite|domain|hosting|software|phone|government|other, provider, plan?, " +
  "login_email (the account's sign-in email), login_type: email|business_app|government|bank|social|device|other, vault_item_id? (the login kept in the vault), seats?, amount (per cycle, VAT included), currency?, vat_rate? (5 default; 0 abroad), " +
  "cycle: monthly|quarterly|yearly|one-off, start_date?, renews_on?, paid_by: shortlist-card|shortlist-bank|client-card|client-bank|other, card_label? (a NAME for the card, e.g. 'Shortlist Amex ending 1234'; never the number), recharge? (default true: the client repays Shortlist), notes? }. " +
  "Ask with offer_choices when who pays (Shortlist's card or the client's) or the login email is not known.";
const executable = {
  "subscription.create": { label: "Record a client's subscription", auto: true, chat: true, payload: PAYLOAD, run(kit, p) { const r = kit.create("subscriptions", p); return { resource: "subscriptions", id: r.id, renews_on: r.renews_on }; } },
  "subscription.charge": { label: "Record a subscription charge (and what the client owes Shortlist)", auto: true, chat: true,
    payload: "{ subscription_id (GET /api/subscriptions?client_id=), date?, amount? (default: its price), vat?, paid_by? (default: as recorded) }",
    run(kit, p) { kit.need("clients"); const s = kit.sql.all("SELECT * FROM subscriptions WHERE id = ?", +p.subscription_id)[0] || kit.fail(400, "That subscription was not found"); const r = charge(kit, s, p); return { resource: "subscriptions", id: s.id, charge: r.charge.id, owed: r.owed_by_client }; } },
};

/** Agent: a subscription whose renewal date has come asks whether it was charged (one tap records it) or was not renewed. */
const agents = [{ id: "subscriptions", name: "Subscription renewals", about: "On a subscription's renewal date, asks whether it was charged (and records it, so the client owes Shortlist when Shortlist paid) or stopped.", run(kit) {
  const due = kit.sql.all("SELECT s.*, c.name AS client_name FROM subscriptions s LEFT JOIN clients c ON c.id = s.client_id WHERE s.status = 'active' AND s.renews_on IS NOT NULL AND s.renews_on <= ?", kit.today);
  return due.map((s) => ({ entity: s.entity, kind: "question", title: `${s.name} for ${s.client_name || "our own company"} renewed on ${s.renews_on} (${fmt(s.amount, s.currency)}, ${PAYERS[s.paid_by].toLowerCase()}). Was it charged?`,
    dedupe: `sub.renew.${s.id}.${s.renews_on}`, quiet_days: 400, body: byShortlist(s.paid_by) && s.client_id ? "If Shortlist paid, the client owes it back: recording the charge puts it on their next invoice." : "Pick one; the Desk does it.",
    options: [
      { label: `Yes, charged ${fmt(s.amount, s.currency)}`, do: { kind: "subscription.charge", title: `Charge: ${s.name} (${s.client_name || "own"})`, payload: { subscription_id: s.id, date: s.renews_on } } },
      { label: "It was stopped: add a task to cancel it here", task: { title: `Mark ${s.name} (${s.client_name || "own"}) as cancelled`, due: kit.today, owner_id: s.created_by, ref_type: "subscription", ref_id: s.id } },
      { label: "Ask me again in 3 days", later: 3 },
    ] }));
} }];

export default {
  id: "subscriptions", label: "Subscriptions", area: "clients",
  schema: `CREATE TABLE IF NOT EXISTS subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, client_id INTEGER, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'other', provider TEXT, plan TEXT,
  login_email TEXT, login_type TEXT, vault_item_id INTEGER, seats INTEGER, amount REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'AED', vat_rate REAL NOT NULL DEFAULT 5, cycle TEXT NOT NULL DEFAULT 'monthly',
  start_date TEXT, renews_on TEXT, auto_renew INTEGER NOT NULL DEFAULT 1, paid_by TEXT NOT NULL DEFAULT 'client-card', card_label TEXT, recharge INTEGER NOT NULL DEFAULT 1, book_head TEXT,
  status TEXT NOT NULL DEFAULT 'active', notes TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS subscriptions_client ON subscriptions (client_id);
CREATE TABLE IF NOT EXISTS subscription_charges (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, subscription_id INTEGER NOT NULL, client_id INTEGER, date TEXT NOT NULL, amount REAL NOT NULL, vat REAL NOT NULL DEFAULT 0,
  paid_by TEXT NOT NULL, recharge INTEGER NOT NULL DEFAULT 0, expense_id INTEGER, journal_id INTEGER, notes TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT)`,
  columns: { subscriptions: { anchor_day: "INTEGER" } },
  backfill(sql) { sql.run("UPDATE subscriptions SET anchor_day = CAST(substr(renews_on, 9, 2) AS INTEGER) WHERE anchor_day IS NULL AND renews_on IS NOT NULL"); },
  resources, executable, agents,
  links: { subscriptions: { table: "subscriptions", go: (r) => `#/clients/Subscriptions?id=${r.id}`, name: (r) => r.name } },
  routes: { "owed-to-us": (kit, req) => { kit.need("clients"); return kit.ok({ clients: owed(kit, req.id) }); } },
  tiles(kit) {
    if (!kit.has("clients")) return [];
    const list = owed(kit), total = kit.round2(list.reduce((n, r) => n + r.total, 0));
    const soon = kit.sql.all(`SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'active' AND renews_on <= ? AND entity IN (${kit.scope.map(() => "?").join(",") || "''"})`, kit.addDays(kit.today, 14), ...kit.scope)[0].n;
    return [{ label: "Owed to Shortlist", value: fmt(total), hint: `${list.length} client${list.length === 1 ? "" : "s"}; ${soon} subscription${soon === 1 ? "" : "s"} renew in 14 days`, go: "#/clients/Subscriptions", tone: total ? "gold" : "" }];
  },
  exportTables: ["subscriptions", "subscription_charges"],
};
