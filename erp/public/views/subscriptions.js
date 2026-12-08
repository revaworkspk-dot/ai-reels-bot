// Client subscriptions: what we buy or manage for each client, the login, who pays with which card, renewals, and what clients owe Shortlist.
// Used by the Clients screens: the Subscriptions tab and a section on each client's page.
import { $, api, state, scoped, head, list, row, section, tag, btn, ask, act, writer, note, day, money, today, table, tiles, toast, setParams, entityField } from "/ui.js";

const PAYERS = { "shortlist-card": "Shortlist's card", "shortlist-bank": "Shortlist's bank", "client-card": "Client's card", "client-bank": "Client's bank", other: "Other" };
const CYCLES = { monthly: "monthly", quarterly: "quarterly", yearly: "yearly", "one-off": "one-off" };
const KINDS = { email: "Email", "office-suite": "Office suite", domain: "Domain", hosting: "Hosting", software: "Software", phone: "Phone line", government: "Government portal", other: "Other" };
const LOGINS = { email: "Email account", business_app: "Business software", government: "Government portal", bank: "Bank or payment", social: "Social media", device: "Device", other: "Other" };
const opts = (o) => Object.entries(o).map(([value, label]) => ({ value, label }));

async function edit(s, clientId) {
  let clients = [];
  if (!clientId && !s) clients = (await api("GET", scoped("clients?limit=1000"))).clients || [];
  return ask(s ? `Change: ${s.name}` : "New subscription", [
    ...(!s && !clientId ? [{ key: "client_id", label: "Client (our own company is in the register too)", options: clients.map((c) => ({ value: c.id, label: c.name })), required: true }] : []),
    { key: "name", label: "What it is (e.g. Google Workspace, domain sample.ae)", value: s?.name, required: true }, { key: "kind", label: "Kind", options: opts(KINDS), value: s?.kind || "email" },
    { key: "provider", label: "Provider", value: s?.provider }, { key: "plan", label: "Plan or seats", value: s?.plan },
    { key: "login_email", label: "Login email", type: "email", value: s?.login_email }, { key: "login_type", label: "Login type", options: [{ value: "", label: "-" }, ...opts(LOGINS)], value: s?.login_type || "" },
    { key: "amount", label: "Price per cycle, VAT included", type: "number", value: s?.amount ?? "" }, { key: "currency", label: "Currency", value: s?.currency || "AED" },
    { key: "vat_rate", label: "VAT % in the price (0 for providers abroad)", type: "number", value: s?.vat_rate ?? 5 }, { key: "cycle", label: "Billed", options: opts(CYCLES), value: s?.cycle || "monthly" },
    { key: "renews_on", label: "Next renewal", type: "date", value: s?.renews_on || "" }, { key: "paid_by", label: "Paid by", options: opts(PAYERS), value: s?.paid_by || "client-card" },
    { key: "card_label", label: "Which card (a name only, e.g. Shortlist Amex ending 1234; never the number)", value: s?.card_label },
    { key: "recharge", label: "When Shortlist pays, the client repays it", type: "checkbox", value: s ? !!s.recharge : true },
    { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "trial", label: "Trial" }, { value: "cancelled", label: "Cancelled" }], value: s?.status || "active" },
    { key: "notes", label: "Notes", type: "textarea", value: s?.notes }],
    async (v) => { const body = { ...v, amount: v.amount === "" ? 0 : +v.amount, vat_rate: +v.vat_rate, renews_on: v.renews_on || null, login_type: v.login_type || null, login_email: v.login_email || null };
      if (s) await api("PATCH", `subscriptions/${s.id}`, body); else await api("POST", "subscriptions", { ...body, client_id: +(clientId || v.client_id) }); toast("Saved."); }, { wide: true });
}
const chargeIt = (s) => ask(`Record a charge: ${s.name}`, [{ key: "date", label: "Date charged", type: "date", value: today() }, { key: "amount", label: "Amount, VAT included", type: "number", value: s.amount },
  { key: "paid_by", label: "Paid by", options: opts(PAYERS), value: s.paid_by }],
  async (v) => { const r = await api("POST", `subscriptions/${s.id}/charge`, { date: v.date, amount: +v.amount, paid_by: v.paid_by });
    toast(r.owed_by_client ? `Recorded. ${s.client_name} owes Shortlist ${money(r.owed_by_client, s.currency)}: it is on their next invoice.` : "Recorded."); });

const subRow = (s, withClient) => row(`${s.name}${withClient && s.client_name ? ` · ${s.client_name}` : ""}`,
  [tag(s.status, s.status === "active" ? "green" : s.status === "trial" ? "gold" : ""), s.by_shortlist && tag("Shortlist pays", "gold"),
    [s.provider, s.login_email && `login ${s.login_email}`, `${money(s.amount, s.currency)} ${s.cycle}`, s.paid_by_label + (s.card_label ? ` (${s.card_label})` : ""), s.renews_on && `renews ${day(s.renews_on)}`].filter(Boolean).join(" · ")],
  writer() && [btn("Charged", () => chargeIt(s), "ghost small"), btn("Change", () => edit(s), "ghost small")]);

/** The section on a client's page. */
export function clientSubscriptions(c) {
  const box = section("Subscriptions", note("Loading..."));
  Promise.all([api("GET", `subscriptions?client_id=${c.id}`), api("GET", `owed-to-us/${c.id}`)]).then(([{ subscriptions }, { clients }]) => {
    const o = clients[0];
    box.replaceChildren(...[$("h3", { textContent: `Subscriptions · ${subscriptions.length}` }),
      o && note(`Owed to Shortlist: ${money(o.total)} (${money(o.to_invoice)} paid for them, not yet invoiced; ${money(o.invoiced_unpaid)} on unpaid invoices).`),
      list(subscriptions, (s) => subRow(s, false), "Nothing recorded. Add their email, domains and software here, with the login and who pays."),
      writer() && $("div", { className: "a" }, btn("Add a subscription", () => edit(null, c.id), "ghost small"))].filter(Boolean));
  }).catch((e) => box.replaceChildren(note(e.message)));
  return box;
}

/** Clients > Subscriptions: all of them, what renews soon, and what each client owes Shortlist. */
export async function subscriptionsTab() {
  const [{ subscriptions }, { clients: owed }] = await Promise.all([api("GET", scoped("subscriptions")), api("GET", "owed-to-us")]);
  const active = subscriptions.filter((s) => s.status !== "cancelled"), soon = active.filter((s) => s.renews_on && s.renews_on <= new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
  const total = owed.reduce((n, r) => n + r.total, 0);
  return [head("Subscriptions", writer() && btn("New subscription", () => edit())),
    note("Everything we buy or manage for clients, with the login and who pays. When Shortlist pays, record the charge: the client then owes it back (it goes on their next invoice and into their books under 2175 Due to Shortlist). Ask the Desk can do all of this too."),
    tiles([{ label: "Active", value: String(active.length) }, { label: "Renew in 30 days", value: String(soon.length), tone: soon.length ? "gold" : "" },
      { label: "Paid by Shortlist", value: String(active.filter((s) => s.by_shortlist).length) }, { label: "Owed to Shortlist", value: money(total), tone: total ? "gold" : "" }]),
    section("Owed to Shortlist", table([{ label: "Client", get: (r) => r.client }, { label: "Paid for them, not invoiced", get: (r) => money(r.to_invoice), num: true },
      { label: "Unpaid invoices", get: (r) => money(r.invoiced_unpaid), num: true }, { label: "Total", get: (r) => money(r.total), num: true }], owed,
      { onRow: (r) => { location.hash = `#/clients/Clients?id=${r.client_id}`; }, empty: "Nobody owes Shortlist anything right now." })),
    section("Renewing soon", list(soon, (s) => subRow(s, true), "Nothing renews in the next 30 days.")),
    section("All subscriptions", list(subscriptions, (s) => subRow(s, true), "No subscriptions yet. Press New subscription, or tell Ask the Desk, e.g. \"we bought Google Workspace for River Stone on our Amex, 105 a month, login admin@...\"."))];
}
