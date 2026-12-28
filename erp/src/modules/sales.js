// Sales: follow-up discipline, message templates and the message writer, reports, website lead intake, lead scoring and the sales agents.
// The pipelines themselves (boards, stages, activities) are the kernel's; this module reads them and acts through kit.act.
import { adOf, takeOver, firstName } from "../leads.js";
const DAY = 864e5;
const BRAND = { shortlist: "Shortlist", atc: "Africa Trade Connect", loosegravel360: "LooseGravel360", brickandmortarglobal: "Brick & Mortar Global" };
const marks = (list) => list.map(() => "?").join(",") || "''";
const clip = (v, n = 200) => String(v ?? "").trim().slice(0, n);
const digits = (v) => { let d = String(v ?? "").replace(/\D/g, "").replace(/^00/, ""); if (/^0\d{9}$/.test(d)) d = "971" + d.slice(1); return d; };
const samePhone = (a, b) => a.length >= 7 && b.length >= 7 && a.slice(-9) === b.slice(-9);
const isEmail = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
const band = (score) => (score >= 70 ? "hot" : score >= 40 ? "warm" : "cold");
/** ATC is an introducer only: these words never go into a message. Same rule as the kernel's guard, applied before a link is made. */
const wording = (entity, ...texts) => { const hit = entity === "atc" && texts.filter(Boolean).join(" ").match(/\b(financ\w*|loans?|lend\w*|capital|credit facilit\w*)\b/gi);
  return hit ? [`ATC wording: avoid "${[...new Set(hit.map((h) => h.toLowerCase()))].join('", "')}"`] : []; };

const salesPipes = (kit, ents = kit.scope) => Object.entries(kit.PIPELINES).filter(([, p]) => p.area === "sales" && ents.includes(p.entity)).map(([id, p]) => ({ id, ...p }));
const wonStage = (p) => p.won || (p.closed.includes(p.stages.at(-1)) ? p.stages.at(-1) : null);
const staleDays = (kit, entity) => Math.max(1, Math.min(90, +kit.setting(entity, "sales.stale_days", 7) || 7));
/** Sales deals with `touched`: the last time a person (not an agent) wrote on the record or moved it. */
function dealsIn(kit, ents, extra = "", ...args) {
  const pipes = salesPipes(kit, ents); if (!pipes.length) return [];
  return kit.sql.all(`SELECT d.*, (SELECT MAX(a.at) FROM activities a LEFT JOIN users u ON u.id = a.actor_id WHERE a.deal_id = d.id AND a.kind != 'created' AND COALESCE(u.role, '') != 'agent') AS touched
    FROM deals d WHERE d.pipeline IN (${marks(pipes)}) AND d.entity IN (${marks(ents)}) ${extra} ORDER BY d.id`, ...pipes.map((p) => p.id), ...ents, ...args).map((d) => ({ ...d, data: kit.parse(d.data, {}) }));
}
/** Follow-up health of one open deal. */
function health(kit, d) {
  const quiet = Math.max(0, Math.floor((Date.now() - Date.parse(d.touched || d.created_at)) / DAY)), limit = staleDays(kit, d.entity);
  return { quiet, limit, untouched: !d.touched && d.stage === kit.PIPELINES[d.pipeline].stages[0] && quiet >= 1, stale: quiet >= limit, no_next: !d.next_date, overdue: !!d.next_date && d.next_date < kit.today };
}
function dealFor(kit, id) { // a sales deal the person may see
  const d = kit.sql.all("SELECT * FROM deals WHERE id = ?", +id)[0], p = d && kit.PIPELINES[d.pipeline];
  if (!d || !kit.mine.includes(d.entity) || !p || !kit.has(p.area)) kit.fail(404, "Not found");
  return { ...d, data: kit.parse(d.data, {}) };
}
const contactOf = (kit, id) => (id && kit.sql.all(`SELECT * FROM contacts WHERE id = ? AND entity IN (${kit.marks})`, +id, ...kit.mine)[0]) || null;
/** The scheduled agents are not told whether Claude is connected, so the module remembers what the last ordinary request saw. */
function aiOn(kit) {
  if (String(kit.user.agent_key || "").startsWith("agent:")) return kit.ai.on || !!kit.setting("*", "sales.ai_on", false);
  if (!!kit.setting("*", "sales.ai_on", false) !== kit.ai.on) kit.setSetting("*", "sales.ai_on", kit.ai.on);
  return kit.ai.on;
}

// ---------- message templates and the writer ----------
const PLACEHOLDERS = ["name", "first_name", "company", "deal", "ref", "service", "stage", "next_step", "next_date", "my_name", "brand"];
const STARTERS = [
  { channel: "whatsapp", name: "First reply", body: "Hello {{first_name}}, this is {{my_name}} from {{brand}}. Thank you for your enquiry. Could we have a short call today or tomorrow to understand what you need?" },
  { channel: "whatsapp", name: "Follow-up after no reply", body: "Hello {{first_name}}, {{my_name}} from {{brand}} here. I wanted to check whether you are still looking at {{service}}. Happy to answer any questions, whenever suits you." },
  { channel: "whatsapp", name: "After the consultation", body: "Hello {{first_name}}, thank you for your time today. As agreed, the next step is: {{next_step}}. I will come back to you by {{next_date}}." },
  { channel: "email", name: "Proposal sent", subject: "{{brand}}: our proposal for {{company}}", body: "Dear {{first_name}},\n\nThank you for speaking with us. Our proposal is attached (reference {{ref}}).\n\nIf anything is unclear I am glad to go through it on a call.\n\nKind regards,\n{{my_name}}\n{{brand}}" },
  { channel: "email", name: "Checking in", subject: "{{brand}}: next step", body: "Dear {{first_name}},\n\nI am following up on our last conversation. The next step on our side is: {{next_step}}.\n\nWould a short call this week suit you?\n\nKind regards,\n{{my_name}}\n{{brand}}" },
];
function addStarters(kit, entity) {
  const have = kit.sql.all("SELECT lower(name) AS n FROM templates WHERE entity = ?", entity).map((r) => r.n);
  return STARTERS.filter((t) => !have.includes(t.name.toLowerCase())).map((t) => kit.create("templates", { entity, ...t }));
}
function messageContext(kit, deal, contact) {
  const company = kit.sql.all("SELECT name FROM companies WHERE id = ?", contact?.company_id || deal?.company_id || 0)[0]?.name, name = contact?.name || deal?.title || "";
  return { name, first_name: name.split(/\s+/)[0] || "", company: company || deal?.title || "", deal: deal?.title || "", ref: deal?.ref || "", stage: deal?.stage || "",
    service: deal?.data.service_line || deal?.data.goods || deal?.data.qualify?.service || "", next_step: deal?.next_action || "", next_date: deal?.next_date || "",
    my_name: kit.user.name, brand: BRAND[deal?.entity || contact?.entity] || "" };
}
const fill = (text, ctx) => String(text || "").replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (k in ctx ? ctx[k] : m));
/** Fill a template (or free text) for a deal or a person and make the WhatsApp / email link. Nothing is sent from here: the person sends it themselves. */
function compose(kit, b) {
  const deal = b.deal_id ? dealFor(kit, b.deal_id) : null, contact = contactOf(kit, b.contact_id || deal?.contact_id);
  if (!deal && !contact) kit.fail(400, "Choose a deal or a person");
  const entity = deal?.entity || contact.entity, tpl = b.template_id ? kit.get("templates", b.template_id) : null;
  if (tpl && tpl.entity !== entity) kit.fail(400, "That template belongs to the other entity");
  if (b.text == null && !tpl) kit.fail(400, "Choose a template or write the message");
  const channel = b.channel || tpl?.channel || "whatsapp";
  if (!["whatsapp", "email"].includes(channel)) kit.fail(400, "Channel must be whatsapp or email");
  const raw = String(b.text ?? tpl.body), ctx = messageContext(kit, deal, contact), text = fill(raw, ctx).slice(0, 4000), subject = fill(b.subject ?? tpl?.subject ?? "", ctx).slice(0, 200);
  const missing = [...new Set([...raw.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).filter((k) => !ctx[k]))];
  const flags = wording(entity, text, subject), phone = digits(contact?.phone), email = isEmail(contact?.email || "") ? contact.email : "";
  const link = flags.length || !text.trim() ? null : channel === "whatsapp" ? (phone.length >= 7 ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : null)
    : (email ? `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}` : null);
  if (b.log) { // the person says they sent it: keep it on the record
    kit.canWrite(); if (!deal) kit.fail(400, "Choose a deal to keep the message on its record"); if (flags.length) kit.fail(400, flags[0]);
    kit.addActivity(deal, channel === "email" ? "email" : "message", `Sent by ${channel === "email" ? "email" : "WhatsApp"}: ${text}`);
    const set = { updated_at: kit.now() };
    if (b.next_date) { if (!kit.isDate(b.next_date)) kit.fail(400, "Next date must be YYYY-MM-DD"); set.next_date = b.next_date; set.next_action = clip(b.next_action) || "Follow up on the message"; }
    kit.sql.run(`UPDATE deals SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")} WHERE id = ?`, ...Object.values(set), deal.id);
    kit.log("update", "deals", deal.id, deal.entity, { next_action: deal.next_action, next_date: deal.next_date }, { message: channel, next_action: set.next_action ?? deal.next_action, next_date: set.next_date ?? deal.next_date }, "sales");
  }
  return { channel, text, subject, link, flags, missing, logged: !!b.log, entity, deal_id: deal?.id ?? null, to: { name: contact?.name || null, phone: phone || null, email: email || null } };
}

// ---------- follow-ups and reports ----------
function followups(kit) {
  const rows = dealsIn(kit, kit.scope, "AND d.closed_at IS NULL"), people = Object.fromEntries(kit.sql.all(`SELECT id, name, phone, email FROM contacts WHERE entity IN (${marks(kit.scope)})`, ...kit.scope).map((c) => [c.id, c]));
  const deals = rows.map((d) => { const c = people[d.contact_id]; return { id: d.id, ref: d.ref, entity: d.entity, pipeline: d.pipeline, stage: d.stage, title: d.title, owner_id: d.owner_id, value: d.value, currency: d.currency,
    next_action: d.next_action, next_date: d.next_date, source: d.source, score: d.data.qualify?.score ?? null, last_touch: d.touched || d.created_at, contact: c ? { id: c.id, name: c.name, phone: c.phone, email: c.email } : null, ...health(kit, d) }; });
  const need = (d) => d.untouched || d.stale || d.no_next || d.overdue;
  return { today: kit.today, ai: aiOn(kit), stale_days: Object.fromEntries(kit.scope.map((e) => [e, staleDays(kit, e)])),
    deals: deals.sort((a, b) => need(b) - need(a) || b.quiet - a.quiet), counts: { open: deals.length, untouched: deals.filter((d) => d.untouched).length, stale: deals.filter((d) => d.stale).length,
      no_next: deals.filter((d) => d.no_next).length, overdue: deals.filter((d) => d.overdue).length, healthy: deals.filter((d) => !need(d)).length } };
}
function report(kit, q = {}) {
  const days = q.days === undefined || q.days === "" ? 90 : Math.max(0, Math.min(3650, Math.round(+q.days) || 0)), since = days ? new Date(Date.now() - days * DAY).toISOString() : "";
  const pipes = salesPipes(kit).filter((p) => !q.pipeline || p.id === q.pipeline), ids = pipes.map((p) => p.id), sum = (list) => kit.round2(list.reduce((n, d) => n + (+d.value || 0), 0));
  const all = dealsIn(kit, kit.scope).filter((d) => ids.includes(d.pipeline)), pipeOf = Object.fromEntries(pipes.map((p) => [p.id, p]));
  const isWon = (d) => !!d.closed_at && d.stage === wonStage(pipeOf[d.pipeline]), isLost = (d) => !!d.closed_at && !isWon(d);
  const open = all.filter((d) => !d.closed_at), cohort = all.filter((d) => d.created_at >= since), closed = all.filter((d) => d.closed_at && d.closed_at >= since), won = closed.filter(isWon), lost = closed.filter(isLost);
  const rate = (w, l) => (w + l ? kit.round2((w / (w + l)) * 100) : null);
  /** How far a deal got: its stage, or for a lost one the stage it was at just before it closed. */
  const reached = (d) => { const p = pipeOf[d.pipeline]; let st = d.stage;
    if (isLost(d)) st = kit.parse(kit.sql.all("SELECT before FROM events WHERE resource = 'deals' AND action = 'move' AND record_id = ? ORDER BY id DESC LIMIT 1", d.id)[0]?.before, {})?.stage;
    return Math.max(0, p.stages.indexOf(st)); };
  const funnels = pipes.map((p) => { const mine = cohort.filter((d) => d.pipeline === p.id).map((d) => ({ d, at: reached(d) }));
    return { pipeline: p.id, name: p.name, entity: p.entity, leads: mine.length, stages: p.stages.map((stage, i) => { const n = mine.filter((x) => x.at >= i).length;
      return { stage, reached: n, now: mine.filter((x) => !x.d.closed_at && x.d.stage === stage).length, share: mine.length ? Math.round((n / mine.length) * 100) : 0 }; }) }; });
  const group = (list, key) => { const out = new Map(); for (const d of list) { const k = key(d); out.set(k, [...(out.get(k) || []), d]); } return [...out.entries()]; };
  const sources = group(cohort, (d) => clip(d.source, 60).toLowerCase() || "not recorded").map(([source, list]) => { const w = list.filter(isWon), l = list.filter(isLost);
    return { source, leads: list.length, open: list.filter((d) => !d.closed_at).length, won: w.length, lost: l.length, won_value: sum(w), win_rate: rate(w.length, l.length) }; }).sort((a, b) => b.leads - a.leads);
  const owners = group([...open, ...won], (d) => d.owner_id || 0).map(([id, list]) => { const o = list.filter((d) => !d.closed_at), w = list.filter(isWon);
    return { owner_id: id || null, owner: kit.userName(id) || "Nobody yet", open: o.length, open_value: sum(o), won: w.length, won_value: sum(w) }; }).sort((a, b) => b.open_value + b.won_value - (a.open_value + a.won_value));
  const lost_reasons = group(lost, (d) => clip(d.lost_reason, 120) || d.stage).map(([reason, list]) => ({ reason, count: list.length, value: sum(list) })).sort((a, b) => b.count - a.count);
  const cycle = won.map((d) => (Date.parse(d.closed_at) - Date.parse(d.created_at)) / DAY), hs = open.map((d) => health(kit, d));
  return { today: kit.today, days, currency: kit.setting(kit.scope[0], "company.currency", "AED"), funnels, sources, owners, lost_reasons,
    totals: { leads: cohort.length, open: open.length, open_value: sum(open), forecast: kit.round2(open.reduce((n, d) => n + (+d.value || 0) * ((Math.max(0, pipeOf[d.pipeline].stages.indexOf(d.stage)) + 1) / pipeOf[d.pipeline].stages.length), 0)),
      won: won.length, won_value: sum(won), lost: lost.length, win_rate: rate(won.length, lost.length), avg_days_to_close: cycle.length ? kit.round2(cycle.reduce((a, b) => a + b, 0) / cycle.length) : null,
      stale: hs.filter((h) => h.stale || h.untouched).length, no_next_step: hs.filter((h) => h.no_next).length } };
}

// ---------- website enquiries ----------
const LEAD_FIELDS = { name: "Full name (needed)", phone: "Phone or WhatsApp number (this or email is needed)", email: "Email", company: "Company name", country: "Country", message: "What they wrote",
  service: "What they asked about", source: "Where it came from (website, instagram, referral…)", page: "The page the form was on", consent: "true when they agreed to be contacted", reel_id: "Reel that brought them, if known",
  pillar: "Content pillar, if known", campaign_id: "Campaign number, if known", details: "Any other pipeline fields, as an object", hp: "Leave empty (a trap for robots)" };
/** One enquiry in: find or add the person, then open a deal unless they already have an open one. */
function takeLead(kit, entity, b = {}) {
  if (clip(b.hp)) return { ok: true, ignored: true };
  const name = clip(b.name), email = clip(b.email).toLowerCase(), phone = digits(b.phone), message = clip(b.message, 2000), source = clip(b.source, 60).toLowerCase() || "website";
  if (!name) kit.fail(400, "name is needed");
  if (email && !isEmail(email)) kit.fail(400, "That email does not look right");
  if (!email && phone.length < 7) kit.fail(400, "A phone number or an email is needed");
  const p = salesPipes(kit, [entity]).find((x) => x.id === b.pipeline) || salesPipes(kit, [entity])[0] || kit.fail(400, "No sales pipeline for that entity");
  let contact = kit.sql.all("SELECT * FROM contacts WHERE entity = ? AND (email IS NOT NULL OR phone IS NOT NULL) ORDER BY id LIMIT 5000", entity)
    .find((c) => (email && String(c.email || "").toLowerCase() === email) || samePhone(digits(c.phone), phone));
  const known = !!contact, companyName = clip(b.company);
  let company = companyName && kit.sql.all("SELECT * FROM companies WHERE entity = ? AND lower(name) = lower(?)", entity, companyName)[0];
  if (companyName && !company) company = kit.create("companies", { entity, name: companyName, country: clip(b.country, 80) });
  if (!contact) contact = kit.create("contacts", { entity, name, email, phone: phone ? "+" + phone : "", company_id: company?.id, country: clip(b.country, 80), source, consent: b.consent ? 1 : 0 });
  else { const add = {}; if (!contact.email && email) add.email = email; if (!contact.phone && phone) add.phone = "+" + phone; if (!contact.company_id && company) add.company_id = company.id; if (b.consent && !contact.consent) add.consent = 1;
    if (Object.keys(add).length) contact = kit.update("contacts", contact.id, add); }
  const open = kit.sql.all("SELECT * FROM deals WHERE contact_id = ? AND pipeline = ? AND closed_at IS NULL ORDER BY id DESC LIMIT 1", contact.id, p.id)[0];
  if (open) { kit.addActivity(open, "note", `Wrote in again (${source})${message ? `: ${message}` : "."}`); return { ok: true, duplicate: true, known_contact: true, contact_id: contact.id, deal_id: open.id }; }
  const data = { ...(b.details && typeof b.details === "object" ? b.details : {}) };
  if (clip(b.service)) data[p.fields.includes("service_line") ? "service_line" : "goods"] = clip(b.service);
  if (b.consent) data.whatsapp_consent = "yes";
  const deal = kit.createDeal({ pipeline: p.id, title: company?.name || name, contact_id: contact.id, company_id: company?.id ?? contact.company_id ?? undefined, source, page: clip(b.page, 300) || undefined, reel_id: clip(b.reel_id, 80) || undefined,
    pillar: clip(b.pillar, 80) || undefined, campaign_id: Number.isInteger(+b.campaign_id) && +b.campaign_id > 0 ? +b.campaign_id : undefined, notes: message || undefined, next_action: "First reply", next_date: kit.today, data });
  return { ok: true, duplicate: false, known_contact: known, contact_id: contact.id, deal_id: deal.id, ref: deal.ref };
}

// ---------- what the AI is told about a deal ----------
function brief(kit, d) {
  const c = kit.sql.all("SELECT * FROM contacts WHERE id = ?", d.contact_id || 0)[0], co = kit.sql.all("SELECT * FROM companies WHERE id = ?", d.company_id || c?.company_id || 0)[0], p = kit.PIPELINES[d.pipeline];
  const acts = kit.sql.all("SELECT kind, text, actor, at FROM activities WHERE deal_id = ? ORDER BY id DESC LIMIT 10", d.id).reverse();
  return [`Pipeline: ${p.name} (stages: ${p.stages.join(" > ")})`, `Record: ${d.title} (${d.ref}), stage "${d.stage}", opened ${d.created_at.slice(0, 10)}`,
    `Person: ${c?.name || "not recorded"}${c?.role ? `, ${c.role}` : ""}${c?.country ? `, ${c.country}` : ""}; has phone: ${c?.phone ? "yes" : "no"}; has email: ${c?.email ? "yes" : "no"}`,
    co && `Company: ${co.name}${co.country ? `, ${co.country}` : ""}${co.sector ? `, ${co.sector}` : ""}`, `Source: ${d.source || "not recorded"}${d.page ? `, page ${d.page}` : ""}`, d.value != null && `Expected fee: ${d.value} ${d.currency || "AED"}`,
    `Next step on file: ${d.next_action || "none"}${d.next_date ? ` on ${d.next_date}` : ""}`, d.notes && `Notes / what they wrote: ${String(d.notes).slice(0, 2000)}`,
    Object.keys(d.data).length && `Details: ${JSON.stringify(Object.fromEntries(Object.entries(d.data).filter(([k]) => k !== "qualify"))).slice(0, 2000)}`,
    `Record so far:\n${acts.map((a) => `- ${a.at.slice(0, 10)} ${a.kind} (${a.actor}): ${String(a.text || "").slice(0, 400)}`).join("\n")}`].filter(Boolean).join("\n");
}
const ABOUT = { shortlist: "Shortlist is a business-setup firm in Dubai: company formation (mainland, free zone, offshore), residence and golden visas, PRO and government services, bank account opening support, and ongoing compliance.",
  atc: "Africa Trade Connect (ATC) is a trade-introduction desk in Dubai: it introduces trading companies to suitable trade partners and institutions and prepares the introduction pack. ATC is an introducer only; never use the words \"financing\", \"loans\", \"lending\" or \"capital\"." };
/** While the sample records go in (any module's), new deals are not sent to the AI: sample data should not spend AI calls. */
const seeding = (kit) => !!kit.setting("*", "sales.seeding") && !kit.setting("*", "seeded");


// ---------- the lead outcome (owners, 28 Dec 2026): one quick choice and an explicit Save on every lead ----------
/** What a person decided about a lead. Open outcomes set the next step and its date; closing ones close the record. */
export const OUTCOMES = {
  // plain words (owner, 28 Dec: usable by anyone on their first day): `short` on buttons and tags, `hint` under it, `label` in the history
  hot: { short: "Interested", hint: "call today", label: "Interested: call today", next: "Call them", days: 0, advance: true, kind: "note" },
  follow_up: { short: "Call again later", hint: "in 2 days", label: "Call again later", next: "Call again", days: 2, advance: true, kind: "note" },
  nurture: { short: "Not now", hint: "check in a month", label: "Not now: check in a month", next: "Check in again", days: 30, advance: true, kind: "note" },
  no_answer: { short: "No answer", hint: "try tomorrow", label: "No answer", next: "Try again", days: 1, kind: "call" },
  not_fit: { short: "Wants a job or visa", hint: "close it", label: "Wants a job or visa: closed", close: "lost", reason: "Not a fit: job or visa seeker", kind: "note" },
  lost: { short: "Not interested", hint: "close it", label: "Not interested: closed", close: "lost", reason: "Not interested", kind: "note" },
  junk: { short: "Junk", hint: "spam or nonsense", label: "Junk: closed", close: "lost", reason: "Junk: spam or nonsense", kind: "note" }, // one tap on the list (owner, 28 Dec)
  won: { short: "Paid", hint: "now a client", label: "Paid: now a client", close: "won", kind: "note" },
};
export const LOST_REASONS = ["Junk: spam or nonsense", "Price", "Chose another firm", "Not ready yet", "No reply", "Outside what we do", "Other"];
/** The stage a lost (or not-a-fit) record closes at: the stage that asks for a reason, else a closing stage that is not the won one. */
const lostStage = (p) => (p.reason_for || []).find((s) => p.closed.includes(s)) || p.closed.find((s) => s !== wonStage(p) && /lost|declin|drop/i.test(s)) || p.closed.find((s) => s !== wonStage(p));
/** Where a closed record goes back to when someone gives it an open outcome: the stage it was at before it closed. */
function reopenStage(kit, d, p) {
  const before = kit.parse(kit.sql.all("SELECT before FROM events WHERE resource = 'deals' AND action = 'move' AND record_id = ? ORDER BY id DESC LIMIT 1", d.id)[0]?.before, {})?.stage;
  return p.stages.includes(before) && !p.closed.includes(before) ? before : p.stages[0];
}
/** How soon the next step is due: none | overdue | today | soon (within 2 days) | later. */
const dueOf = (kit, d) => (d.closed_at ? "closed" : !d.next_date ? "none" : d.next_date < kit.today ? "overdue" : d.next_date === kit.today ? "today" : d.next_date <= kit.addDays(kit.today, 2) ? "soon" : "later");
/** Save an outcome on a lead: the note, the next step and date, the owner, and the stage when the outcome implies one. One Save, one history line. */
function saveOutcome(kit, id, b = {}) {
  kit.canWrite();
  let d = dealFor(kit, id); const p = kit.PIPELINES[d.pipeline];
  if (p.area !== "sales") kit.fail(400, "That is not a sales record");
  const key = String(b.outcome || ""), o = OUTCOMES[key] || kit.fail(400, `Choose an outcome: ${Object.keys(OUTCOMES).join(", ")}`);
  const note = clip(b.note, 2000), reason = clip(b.reason, 200), t = kit.now();
  if (o.needs_reason && !reason) kit.fail(400, "Say why it was lost");
  const date = o.close ? null : b.next_date ? (kit.isDate(b.next_date) ? b.next_date : kit.fail(400, "Next date must be YYYY-MM-DD")) : kit.addDays(kit.today, o.days);
  if (date && date < kit.today) kit.fail(400, "The next step cannot be in the past"); // everything is checked before anything changes
  let moved = null;
  const move = (stage, extra = {}) => { if (stage && stage !== d.stage) { kit.moveDeal(d, { stage, ...extra }); moved = stage; d = dealFor(kit, d.id); } };
  if (o.close === "won") move(wonStage(p) || kit.fail(400, "This pipeline has no won stage"));
  else if (o.close === "lost") { const st = lostStage(p) || kit.fail(400, "This pipeline has no closing stage for a lost lead"), why = [reason || o.reason, note && !reason ? note : ""].filter(Boolean).join(" - ").slice(0, 300);
    if (st === d.stage) kit.sql.run("UPDATE deals SET lost_reason = ? WHERE id = ?", why, d.id); else move(st, { lost_reason: why }); } // already closed there: the new reason replaces the old
  else {
    if (d.closed_at) move(reopenStage(kit, d, p));
    if (o.advance && d.stage === p.stages[0] && p.stages[1]) move(p.stages[1]); // calling it hot, follow-up or nurture means someone has talked to them
  }
  const prev = d.data.outcome || null, data = { ...d.data, outcome: { key, label: o.label, at: t, by: kit.user.name, by_id: kit.user.id, note: note || null, ...(reason ? { reason } : {}),
    attempts: key === "no_answer" ? (prev?.attempts || 0) + 1 : 0 } };
  const set = { data: JSON.stringify(data) };
  if (!o.close) {
    set.next_action = clip(b.next_action) || (key === "no_answer" && data.outcome.attempts > 1 ? `Try again (no answer ${data.outcome.attempts} times)` : o.next); set.next_date = date;
  } else { set.next_action = null; set.next_date = null; }
  if (!d.owner_id) set.owner_id = kit.user.id; // whoever works a lead first owns it
  kit.sql.run(`UPDATE deals SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), t, d.id);
  kit.log("update", "deals", d.id, d.entity, { outcome: prev, next_action: d.next_action, next_date: d.next_date, owner_id: d.owner_id }, { outcome: data.outcome, next_action: set.next_action, next_date: set.next_date, owner_id: set.owner_id ?? d.owner_id }, "sales");
  kit.addActivity(d, o.kind, `Outcome: ${o.label}${reason ? ` (${reason})` : ""}${note ? ` - ${note}` : ""}${set.next_date ? `\nNext: ${set.next_action} on ${set.next_date}` : ""}`);
  // the reminders the Desk made for this lead ("Reply on WhatsApp to…", "Reply to the new lead…") are dealt with once someone has decided
  kit.sql.run("UPDATE tasks SET status = 'done', updated_at = ? WHERE ref_type = 'deal' AND ref_id = ? AND status = 'open' AND (title LIKE 'Reply on WhatsApp to %' OR title LIKE 'Reply to the new lead%' OR title LIKE 'Agree a next step%' OR title LIKE 'Follow up:%')", t, d.id);
  // a WhatsApp chat nobody has taken yet becomes this person's when they decide it is worth working
  const wa = kit.sql.all("SELECT * FROM wa_leads WHERE deal_id = ?", d.id)[0];
  if (wa && !wa.owner_id && !o.close && kit.user.entities.split(",").includes(wa.entity)) takeOver(kit.sql, kit.user, wa.id);
  if (wa && o.close) kit.sql.run("UPDATE wa_leads SET alerts = MAX(alerts, 3) WHERE id = ?", wa.id); // a closed lead (junk, not interested, paid) stops the "still waiting" alerts
  const after = dealFor(kit, d.id);
  return { deal: after, outcome: data.outcome, moved_to: moved, saved_at: t };
}
// ---------- "Send intro on my WhatsApp" (owner, 28 Dec 2026) ----------
/** The intro an adviser sends from their own WhatsApp. Shortlist has this default; another entity gets one only once its setting is filled in. */
export const INTRO = "Hi {first name}, thank you for getting in touch regarding business setup in the UAE. {where}Kindly answer the following so the right adviser can be assigned to you:\n\n1. What business activity do you have in mind?\n2. Mainland, free zone, or not sure yet?\n3. How many visas will you need?\n4. When would you like to start?\n5. Your email address\n\nYou can answer all of them in one message. To see how we work, visit https://shortlist.ae";
/** {where}: where they found us, so they recognise the chat - the Meta ad by its headline, or the website; empty when not known. */
function whereFrom(d, waRow) {
  const src = String(waRow?.source || d.source || ""), ad = /^whatsapp ad\b:?\s*(.*)$/i.exec(src);
  // the ad by its name only: Facebook shows WhatsApp a "Log in to Facebook" card for an ad link (owner's test, 28 Dec), so no ad link is sent;
  // shortlist.ae at the end is then the only link, and WhatsApp previews that (the site's own picture and title)
  if (ad) { const h = ad[1].trim().replace(/\s+/g, " ").slice(0, 80); return `You reached us through ${h ? `our ad "${h}"` : "one of our ads"}. `; }
  return sourceKind(d.source) === "website" ? "You reached us through our website. " : "";
}
function introFor(kit, d, c, cache = {}, waRow = null) {
  if (d.closed_at || !String(c?.phone || "").replace(/\D/g, "")) return null;
  const text = cache[d.entity] ??= kit.setting(d.entity, "sales.intro_text", null) || kit.setting("*", `sales.intro_text.${d.entity}`, null) || (d.entity === "shortlist" ? INTRO : "");
  return text ? String(text).replaceAll("{first name}", firstName(c?.name || d.title)).replaceAll("{where}", whereFrom(d, waRow)) : null;
}
/** POST /api/sales-lead/<id>/pick { force? }: the person pressed "Send intro on my WhatsApp" - they own the lead and its chat from now on.
 *  Someone else's lead is refused unless force (the screen asks first). The Desk sees the press, not whether they then sent in WhatsApp. */
function pickLead(kit, id, b) {
  kit.canWrite();
  let d = dealFor(kit, id); const p = kit.PIPELINES[d.pipeline], me = kit.user, t = kit.now();
  if (p.area !== "sales") kit.fail(400, "That is not a sales record");
  if (d.owner_id && d.owner_id !== me.id && !b.force) kit.fail(409, `${kit.userName(d.owner_id) || "Someone"} has this lead. Take it over?`);
  let moved = null;
  if (!d.closed_at && d.stage === p.stages[0] && p.stages[1]) { kit.moveDeal(d, { stage: p.stages[1] }); moved = p.stages[1]; d = dealFor(kit, d.id); }
  const picked = { by: kit.userName(me.id) || me.name, by_id: me.id, at: t, via: "own WhatsApp", count: (d.data.picked?.by_id === me.id ? d.data.picked.count || 1 : 0) + 1 };
  const set = { data: JSON.stringify({ ...d.data, picked }), owner_id: me.id };
  if (!d.data.outcome && !d.closed_at) { set.next_action = "Read their answers, then call"; set.next_date = kit.addDays(kit.today, 1); }
  kit.sql.run(`UPDATE deals SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), t, d.id);
  kit.log("update", "deals", d.id, d.entity, { owner_id: d.owner_id, picked: d.data.picked || null }, { owner_id: me.id, picked }, "sales");
  kit.addActivity(d, "message", `${picked.count > 1 ? `Intro opened again by ${picked.by} (${picked.count} times)` : `Picked by ${picked.by}: opened the intro message in their own WhatsApp`}${d.owner_id && d.owner_id !== me.id ? ` (took over from ${kit.userName(d.owner_id) || "someone"})` : ""}`);
  kit.sql.run("UPDATE tasks SET status = 'done', updated_at = ? WHERE ref_type = 'deal' AND ref_id = ? AND status = 'open' AND (title LIKE 'Reply on WhatsApp to %' OR title LIKE 'Reply to the new lead%')", t, d.id);
  const wa = kit.sql.all("SELECT * FROM wa_leads WHERE deal_id = ?", d.id)[0]; // the Desk chat is theirs too, so the alerts stop chasing it
  if (wa && wa.owner_id !== me.id && me.entities.split(",").includes(wa.entity)) kit.sql.run("UPDATE wa_leads SET mode = 'human', owner_id = ?, handoff_at = COALESCE(handoff_at, ?), updated_at = ? WHERE id = ?", me.id, t, t, wa.id);
  return { deal: dealFor(kit, d.id), picked, moved_to: moved };
}
/** The source in a few words, for filters: ad | whatsapp | website | referral | other. */
const sourceKind = (s) => { s = String(s || "").toLowerCase(); return /^whatsapp ad/.test(s) ? "ad" : /^whatsapp/.test(s) ? "whatsapp" : /web|form|site/.test(s) ? "website" : /referr/.test(s) ? "referral" : s ? "other" : "none"; };
/** The one thing to do next on a lead, so each sheet has a single obvious button. */
function primaryFor(kit, d, wa) {
  if (d.closed_at) return { do: "outcome", label: "Open it again" };
  if (wa && !wa.opted_out && wa.needs_reply && wa.window_open) return { do: "reply", label: "Reply on WhatsApp" }; // replying takes the chat
  if (wa && !wa.opted_out && wa.waiting && !d.data.outcome) return { do: "outcome", label: "Call them, then say what happened" }; // outside the 24 hours only a call (or the follow-up template) reaches them
  if (!d.data.outcome) return { do: "outcome", label: "Say what happened" };
  const due = dueOf(kit, d);
  if (due === "overdue" || due === "today" || due === "none") return { do: "outcome", label: due === "none" ? "Say what happens next" : `${d.next_action || "Next step"}, then say what happened` };
  const p = kit.PIPELINES[d.pipeline], i = p.stages.indexOf(d.stage), next = i >= 0 && p.stages[i + 1];
  return next && !p.closed.includes(next) ? { do: "advance", label: `Move to ${next}`, stage: next } : { do: "outcome", label: "Say what happened" };
}
/** A lead's WhatsApp chat, shaped for the sheet and the list. */
function waOf(kit, row, withMsgs = false, picked = null) {
  if (!row) return null;
  const last = kit.sql.all("SELECT dir, by_user, text, at FROM wa_lead_msgs WHERE lead_id = ? ORDER BY id DESC LIMIT 1", row.id)[0];
  const said = kit.sql.all("SELECT dir, text, at FROM wa_lead_msgs WHERE lead_id = ? AND (dir = 'in' OR by_user IS NOT NULL) AND text IS NOT NULL ORDER BY id DESC LIMIT 1", row.id)[0]; // what a person said: theirs or ours, not the automatic acknowledgement
  const staff = kit.sql.all("SELECT COUNT(*) AS n FROM wa_lead_msgs WHERE lead_id = ? AND dir = 'out' AND by_user IS NOT NULL", row.id)[0].n;
  const out = { id: row.id, mode: row.mode, owner_id: row.owner_id, owner_name: kit.userName(row.owner_id), opted_out: !!row.opted_out, kind: row.kind,
    window_open: !!row.last_in_at && Date.parse(row.last_in_at) > Date.now() - 23.5 * 36e5, waiting: row.mode === "human" && !row.owner_id,
    needs_reply: !!last && (last.dir === "in" || !staff) && !(picked && row.last_in_at && picked.at >= row.last_in_at), /* a pick after their last message: answered from the adviser's own WhatsApp */ staff_replies: staff, last_text: said ? clip(said.text, 160) : null, last_dir: said?.dir || null, last_at: last?.at || null, source: row.source || null, last_in_at: row.last_in_at,
    followup_at: row.followup_at || null, followup_answer: row.followup_answer || null };
  if (withMsgs) { const ad = adOf(kit.sql, row);
    out.ad = ad && { headline: ad.headline || null, source_id: ad.source_id || null, source_url: ad.source_url || null, source_type: ad.source_type || null };
    out.messages = kit.sql.all("SELECT * FROM (SELECT id, dir, by_user, text, media, status, error, at FROM wa_lead_msgs WHERE lead_id = ? ORDER BY id DESC LIMIT 300) ORDER BY id", row.id).map((m) => ({ ...m, media: !!m.media, by_name: kit.userName(m.by_user) })); }
  return out;
}
/** Everything one lead's sheet needs: the record, the step it is at and what comes next, the outcome, the chat, the history. */
function leadSheet(kit, id) {
  const d = dealFor(kit, id), p = kit.PIPELINES[d.pipeline], c = contactOf(kit, d.contact_id);
  const row = kit.sql.all("SELECT * FROM wa_leads WHERE deal_id = ?", d.id)[0], wa = row && (row.kind !== "client" || kit.has("clients")) ? waOf(kit, row, true, d.data.picked) : null;
  const i = p.stages.indexOf(d.stage), next = !d.closed_at && i >= 0 ? p.stages[i + 1] : null;
  return { deal: d, contact: c && { id: c.id, name: c.name, phone: c.phone, email: c.email, country: c.country, company_id: c.company_id },
    pipeline: { id: d.pipeline, name: p.name, stages: p.stages, closed: p.closed, won: wonStage(p), lost: lostStage(p), reason_for: p.reason_for || [], fields: p.fields },
    step: { stage: d.stage, index: i, next_stage: next && !p.closed.includes(next) ? next : next || null, next_action: d.next_action, next_date: d.next_date, due: dueOf(kit, d), closed: !!d.closed_at },
    outcome: d.data.outcome || null, outcomes: Object.entries(OUTCOMES).map(([key, o]) => ({ key, label: o.label, short: o.short, hint: o.hint, close: o.close || null, needs_reason: !!o.needs_reason, next: o.next || null, days: o.days ?? null })),
    lost_reasons: LOST_REASONS, source_kind: sourceKind(d.source), score: d.data.qualify || null, wa, primary: primaryFor(kit, d, wa), intro: introFor(kit, d, c, {}, row), picked: d.data.picked || null,
    tasks: kit.sql.all("SELECT * FROM tasks WHERE ref_type = 'deal' AND ref_id = ? ORDER BY status DESC, due, position", d.id),
    activities: kit.sql.all("SELECT * FROM activities WHERE deal_id = ? ORDER BY id DESC LIMIT 200", d.id),
    files: kit.sql.all("SELECT id, name, kind, blob_id, expires, created_at FROM files WHERE ref_type = 'deal' AND ref_id = ? ORDER BY id DESC", d.id) };
}
/** The triage list: every open sales lead (and, on request, the ones closed in the last 30 days), filtered and sorted for working fast. */
function leadList(kit, q = {}) {
  const since = new Date(Date.now() - 30 * DAY).toISOString(), closed = q.closed === "1";
  const deals = dealsIn(kit, kit.scope, closed ? "AND d.closed_at IS NOT NULL AND d.closed_at >= ?" : "AND d.closed_at IS NULL", ...(closed ? [since] : []));
  const people = Object.fromEntries(kit.sql.all(`SELECT id, name, phone, email FROM contacts WHERE entity IN (${marks(kit.scope)})`, ...kit.scope).map((c) => [c.id, c]));
  const chats = Object.fromEntries(kit.sql.all(`SELECT * FROM wa_leads WHERE deal_id IS NOT NULL AND entity IN (${marks(kit.scope)})`, ...kit.scope).map((l) => [l.deal_id, l]));
  const intros = {};
  let rows = deals.map((d) => { const c = people[d.contact_id], w = waOf(kit, chats[d.id], false, d.data.picked), h = health(kit, d), o = d.data.outcome;
    return { id: d.id, ref: d.ref, entity: d.entity, pipeline: d.pipeline, stage: d.stage, title: d.title, owner_id: d.owner_id, source: w?.source || d.source, source_kind: sourceKind(d.source),
      next_action: d.next_action, next_date: d.next_date, due: dueOf(kit, d), created_at: d.created_at, closed_at: d.closed_at, lost_reason: d.lost_reason,
      outcome: o ? { key: o.key, label: o.label, short: OUTCOMES[o.key]?.short || o.label, at: o.at, attempts: o.attempts || 0 } : null, score: d.data.qualify?.score ?? null,
      contact: c ? { id: c.id, name: c.name, phone: c.phone, email: c.email } : null, wa: w, untouched: h.untouched, quiet: h.quiet,
      picked: d.data.picked ? { by: d.data.picked.by, by_id: d.data.picked.by_id, at: d.data.picked.at } : null, intro: !o ? introFor(kit, d, c, intros, chats[d.id]) : null, // stays after a press: the Desk cannot know the message was really sent
      last_at: [w?.last_at, d.touched, d.created_at].filter(Boolean).sort().at(-1) }; });
  const counts = { all: rows.length, none: 0, ...Object.fromEntries(Object.keys(OUTCOMES).map((k) => [k, 0])), needs_reply: 0, due: 0, mine: 0, unassigned: 0 };
  for (const r of rows) { counts[r.outcome?.key || "none"]++; if (r.wa?.needs_reply && !r.closed_at) counts.needs_reply++; if (["overdue", "today", "none"].includes(r.due)) counts.due++;
    if (r.owner_id === kit.user.id) counts.mine++; if (!r.owner_id) counts.unassigned++; }
  const sources = [...new Set(rows.map((r) => r.source_kind))];
  if (q.outcome) rows = rows.filter((r) => (q.outcome === "none" ? !r.outcome : r.outcome?.key === q.outcome));
  if (q.source) rows = rows.filter((r) => r.source_kind === q.source);
  if (q.stage) rows = rows.filter((r) => r.stage === q.stage);
  if (q.pipeline) rows = rows.filter((r) => r.pipeline === q.pipeline);
  if (q.owner === "me") rows = rows.filter((r) => r.owner_id === kit.user.id); else if (q.owner === "none") rows = rows.filter((r) => !r.owner_id);
  if (q.show === "reply") rows = rows.filter((r) => r.wa?.needs_reply); else if (q.show === "due") rows = rows.filter((r) => ["overdue", "today", "none"].includes(r.due));
  if (q.q) { const t = String(q.q).toLowerCase(), dg = digits(q.q); rows = rows.filter((r) => [r.title, r.ref, r.contact?.name, r.contact?.email, r.wa?.last_text].some((v) => String(v || "").toLowerCase().includes(t)) || (dg.length >= 4 && digits(r.contact?.phone).includes(dg))); }
  const HOT = { hot: 0, follow_up: 1, no_answer: 2 }, rank = (r) => (r.outcome ? HOT[r.outcome.key] ?? 4 : r.wa?.needs_reply ? 1.5 : 3);
  const sort = ["newest", "hot", "due", "quiet"].includes(q.sort) ? q.sort : "newest";
  rows.sort(sort === "hot" ? (a, b) => rank(a) - rank(b) || (b.score ?? -1) - (a.score ?? -1) || String(b.last_at).localeCompare(String(a.last_at))
    : sort === "due" ? (a, b) => String(a.next_date || "0").localeCompare(String(b.next_date || "0")) || String(b.last_at).localeCompare(String(a.last_at))
    : sort === "quiet" ? (a, b) => b.quiet - a.quiet : (a, b) => String(b.last_at).localeCompare(String(a.last_at)) || b.id - a.id);
  return { today: kit.today, counts, sources, sort, outcomes: Object.entries(OUTCOMES).map(([key, o]) => ({ key, label: o.label, short: o.short, close: o.close || null, needs_reason: !!o.needs_reason })),
    lost_reasons: LOST_REASONS, pipelines: salesPipes(kit).map((p) => ({ id: p.id, name: p.name, entity: p.entity, stages: p.stages })), leads: rows.slice(0, 500), more: Math.max(0, rows.length - 500) };
}

export default {
  id: "sales", label: "Sales", area: "sales",

  routes: {
    /** GET /api/sales-report?days=90&pipeline=&entity= */
    "sales-report": (kit, req) => (req.m === "GET" ? kit.ok(report(kit, req.q)) : kit.fail(405, "Not supported")),
    /** GET /api/sales-leads?outcome=&source=&stage=&owner=me|none&show=reply|due&sort=newest|hot|due|quiet&closed=1&q=: the triage list. */
    "sales-leads": (kit, req) => (req.m === "GET" ? kit.ok(leadList(kit, req.q || {})) : kit.fail(405, "Not supported")),
    /** GET /api/sales-lead/<deal id>: one lead's sheet (stage, next step, outcome, WhatsApp chat, history). POST /api/sales-lead/<id>/outcome { outcome, note, next_action, next_date, reason }. */
    "sales-lead": (kit, req) => {
      if (!req.id) kit.fail(404, "Not found");
      if (req.m === "GET") return kit.ok(leadSheet(kit, req.id));
      if (req.m === "POST" && req.sub === "outcome") return kit.ok(saveOutcome(kit, req.id, req.body || {}));
      if (req.m === "POST" && req.sub === "pick") return kit.ok(pickLead(kit, req.id, req.body || {}));
      kit.fail(405, "Not supported");
    },
    /** GET /api/sales-followups: every open sales deal with its follow-up health. */
    "sales-followups": (kit, req) => (req.m === "GET" ? kit.ok(followups(kit)) : kit.fail(405, "Not supported")),
    /** POST /api/sales-message { deal_id | contact_id, template_id | text, channel?, subject?, log?, next_action?, next_date? }; POST /api/sales-message/starters { entity } adds the starter templates. */
    "sales-message": (kit, req) => {
      if (req.m === "GET") return kit.ok({ placeholders: PLACEHOLDERS, channels: ["whatsapp", "email"] });
      if (req.m !== "POST") kit.fail(405, "Not supported");
      if (req.id === "starters") { kit.canWrite(["owner", "manager"]); return kit.ok({ added: addStarters(kit, kit.entityOf(req.body.entity)) }, 201); }
      return kit.ok(compose(kit, req.body));
    },
    /** POST /api/sales-ai { deal_id, job: "qualify" | "draft", channel? }: ask the AI to score a lead or draft the follow-up (the draft waits in Approvals). */
    "sales-ai": (kit, req) => {
      if (req.m !== "POST") kit.fail(405, "Not supported");
      kit.canWrite(); const d = dealFor(kit, req.body.deal_id), on = aiOn(kit);
      if (kit.PIPELINES[d.pipeline].area !== "sales") kit.fail(400, "That is not a sales record");
      const kind = req.body.job === "draft" ? "message.draft" : req.body.job === "qualify" ? "lead.qualify" : kit.fail(400, "job must be qualify or draft");
      return kit.ok({ job: kit.ai.enqueue(kind, { entity: d.entity, input: { deal_id: d.id, channel: req.body.channel, asked_by: kit.user.name }, ref_type: "deal", ref_id: d.id }), ai: on }, 201);
    },
    /** POST /api/lead-intake: a website form (through a Desk agent key) or a person hands in an enquiry. GET explains the fields.
     *  POST /api/lead-intake/link { entity, label?, days? } makes a private address a form can post to without a key. */
    "lead-intake": (kit, req) => {
      if (req.m === "GET") return kit.ok({ fields: LEAD_FIELDS, entities: kit.mine, pipelines: salesPipes(kit, kit.mine).map((p) => ({ id: p.id, entity: p.entity, name: p.name })) });
      if (req.m !== "POST") kit.fail(405, "Not supported");
      if (kit.can("readonly")) kit.fail(403, "Your role cannot change this");
      if (req.id === "link") { kit.canWrite(["owner", "manager"]); const entity = kit.entityOf(req.body.entity);
        return kit.ok({ entity, ...kit.link.create("lead-form", { entity, label: clip(req.body.label) || "Website enquiry form", days: req.body.days || 90, max_uses: 500 }) }, 201); }
      aiOn(kit);
      return kit.ok(takeLead(kit, kit.entityOf(req.body.entity), req.body), 201);
    },
  },

  public: {
    /** An enquiry form posting through a private address made at /api/lead-intake/link. Says nothing about what is already on file. */
    "lead-form": (kit, link, req) => {
      if (req.m === "GET") return kit.ok({ brand: BRAND[link.entity], label: link.label, fields: LEAD_FIELDS });
      aiOn(kit); takeLead(kit, link.entity, req.body);
      return kit.ok({ ok: true, message: "Thank you. We will be in touch shortly." }, 201);
    },
  },

  executable: {
    "lead.score": { auto: true, label: "Score a new lead", run(kit, p, pr) {
      const d = kit.sql.all("SELECT * FROM deals WHERE id = ?", +p.deal_id)[0];
      if (!d || d.entity !== pr.entity) kit.fail(400, "The deal in this proposal no longer exists");
      const pipe = kit.PIPELINES[d.pipeline], data = kit.parse(d.data, {}), score = Math.max(0, Math.min(100, Math.round(+p.score || 0))), reasons = (Array.isArray(p.reasons) ? p.reasons : []).map((r) => clip(r, 300)).filter(Boolean).slice(0, 6);
      data.qualify = { score, band: band(score), reasons, next_step: clip(p.next_step, 300), service: clip(p.service, 120), at: kit.now() };
      if (pipe.fields.includes("service_line") && !data.service_line && data.qualify.service) data.service_line = data.qualify.service;
      const set = { data: JSON.stringify(data) };
      if (!d.closed_at && !d.next_date && data.qualify.next_step) { set.next_action = data.qualify.next_step; set.next_date = kit.today; }
      kit.sql.run(`UPDATE deals SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), kit.now(), d.id);
      kit.log("update", "deals", d.id, d.entity, { qualify: kit.parse(d.data, {}).qualify ?? null }, { qualify: data.qualify, next_action: set.next_action, next_date: set.next_date }, pipe.area);
      kit.addActivity(d, "note", `Lead score ${score} of 100 (${band(score)}).${reasons.length ? `\nWhy: ${reasons.join("; ")}` : ""}${data.qualify.next_step ? `\nSuggested next step: ${data.qualify.next_step}` : ""}${data.qualify.service ? `\nLikely service: ${data.qualify.service}` : ""}`);
      return { deal_id: d.id, score, band: band(score) };
    } },
    "message.followup": { auto: false, label: "Approve a drafted follow-up message", run(kit, p, pr) {
      const d = kit.sql.all("SELECT * FROM deals WHERE id = ?", +p.deal_id)[0];
      if (!d || d.entity !== pr.entity) kit.fail(400, "The deal in this proposal no longer exists");
      const text = clip(p.text || pr.body, 4000) || kit.fail(400, "The message is empty"), channel = p.channel === "email" ? "email" : "whatsapp", flags = wording(d.entity, text, p.subject);
      if (flags.length) kit.fail(400, flags[0]);
      kit.addActivity(d, "note", `Approved ${channel === "email" ? "email" : "WhatsApp message"}, ready to send:\n${p.subject ? `Subject: ${clip(p.subject)}\n` : ""}${text}`);
      const task = kit.create("tasks", { entity: d.entity, title: `Send the approved ${channel === "email" ? "email" : "WhatsApp message"}: ${d.title}`.slice(0, 200), due: kit.today, owner_id: d.owner_id ?? undefined, ref_type: "deal", ref_id: d.id,
        notes: `Open the record, choose "Write a message" and send it yourself.\n\n${text}` });
      return { resource: "tasks", id: task.id, deal_id: d.id, channel };
    } },
    "sales.digest": { auto: true, label: "File the weekly pipeline digest", run(kit, p, pr) {
      kit.log("digest", "deals", null, pr.entity, null, { week: p.week, new: p.new, won: p.won, won_value: p.won_value, lost: p.lost, open: p.open, open_value: p.open_value, stale: p.stale, no_next_step: p.no_next_step }, "sales");
      return { digest: p.week };
    } },
  },

  agents: [
    { id: "lead-chaser", name: "Lead chaser", about: "New leads nobody has answered after a day, deals gone quiet, and deals with no next step each get a follow-up task.",
      run(kit) {
        const out = [];
        for (const d of dealsIn(kit, kit.mine, "AND d.closed_at IS NULL")) {
          const h = health(kit, d), base = { entity: d.entity, kind: "task.create", confidence: 1 }, task = (title, notes) => ({ title, due: kit.today, owner_id: d.owner_id ?? undefined, ref_type: "deal", ref_id: d.id, notes });
          if (h.untouched) out.push({ ...base, title: `Reply to the new lead: ${d.title}`, body: `${d.ref} came in ${h.quiet} day(s) ago and nobody has written on it yet.`, dedupe: `lead-chaser:new:${d.id}`,
            payload: task(`Reply to the new lead: ${d.title}`, `Came in ${h.quiet} day(s) ago${d.source ? ` from ${d.source}` : ""}. No reply is on the record yet.`) });
          else if (h.stale) out.push({ ...base, title: `Follow up: ${d.title}`, body: `${d.ref} at "${d.stage}" has been quiet for ${h.quiet} days.`, dedupe: `lead-chaser:stale:${d.id}`, quiet_days: h.limit,
            payload: task(`Follow up: ${d.title} (quiet for ${h.quiet} days)`, `Stage "${d.stage}". Last step on file: ${d.next_action || "none"}.`) });
          else if (h.no_next) out.push({ ...base, title: `Agree a next step: ${d.title}`, body: `${d.ref} at "${d.stage}" has no next step date.`, dedupe: `lead-chaser:next:${d.id}`,
            payload: task(`Agree a next step: ${d.title}`, `Every open record needs a next step and a date. Stage "${d.stage}".`) });
        }
        return out;
      } },
    { id: "follow-up-writer", name: "Follow-up writer", about: "Asks the AI to draft the follow-up message for deals gone quiet. Each draft waits in Approvals; nothing is sent by the Desk.",
      run(kit) {
        if (!aiOn(kit)) return [];
        let n = 0;
        for (const d of dealsIn(kit, kit.mine, "AND d.closed_at IS NULL AND d.contact_id IS NOT NULL")) {
          const h = health(kit, d), c = kit.sql.all("SELECT phone, email FROM contacts WHERE id = ?", d.contact_id)[0];
          if (n >= 10 || !(h.stale || h.untouched) || !c || (!c.phone && !c.email)) continue;
          if (kit.sql.all("SELECT 1 FROM ai_jobs WHERE kind = 'message.draft' AND ref_type = 'deal' AND ref_id = ? AND (status IN ('queued','running') OR created_at > ?)", d.id, new Date(Date.now() - h.limit * DAY).toISOString()).length) continue;
          if (kit.sql.all("SELECT 1 FROM proposals WHERE dedupe = ? AND status = 'pending'", `follow-up:${d.id}`).length) continue;
          kit.ai.enqueue("message.draft", { entity: d.entity, input: { deal_id: d.id, quiet: h.quiet }, ref_type: "deal", ref_id: d.id }); n++;
        }
        return []; // the drafts arrive as proposals when the AI has written them
      } },
    { id: "pipeline-digest", name: "Weekly pipeline digest", about: "Once a week, files the sales numbers for each entity: new, won, lost, open value, and what needs chasing.",
      run(kit) {
        const week = kit.addDays(kit.today, -((new Date(kit.today + "T00:00:00Z").getUTCDay() + 6) % 7)), since = new Date(Date.now() - 7 * DAY).toISOString(), out = [];
        for (const entity of kit.mine) {
          const all = dealsIn(kit, [entity]); if (!all.length) continue;
          const open = all.filter((d) => !d.closed_at), closed = all.filter((d) => d.closed_at && d.closed_at >= since), won = closed.filter((d) => d.stage === wonStage(kit.PIPELINES[d.pipeline])), hs = open.map((d) => health(kit, d));
          const sum = (l) => kit.round2(l.reduce((x, d) => x + (+d.value || 0), 0)), cur = kit.setting(entity, "company.currency", "AED");
          const p = { week, new: all.filter((d) => d.created_at >= since).length, won: won.length, won_value: sum(won), lost: closed.length - won.length, open: open.length, open_value: sum(open),
            stale: hs.filter((h) => h.stale || h.untouched).length, no_next_step: hs.filter((h) => h.no_next).length };
          out.push({ entity, kind: "sales.digest", title: `${BRAND[entity]} pipeline this week: ${p.new} new, ${p.won} won, ${p.stale} to chase`, dedupe: `sales.digest:${entity}:${week}`, payload: p, confidence: 1,
            body: `Week of ${week}.\nNew: ${p.new}\nWon: ${p.won} (${cur} ${p.won_value})\nClosed without a sale: ${p.lost}\nOpen: ${p.open} (${cur} ${p.open_value})\nGone quiet: ${p.stale}\nNo next step: ${p.no_next_step}` });
        }
        return out;
      } },
  ],

  ai: {
    "lead.qualify": {
      build(kit, job) {
        const d = kit.sql.all("SELECT * FROM deals WHERE id = ?", job.ref_id)[0] || kit.fail(400, "The deal was removed");
        return { effort: "low", system: `You score new sales enquiries for a small firm so the team knows whom to call first. ${ABOUT[d.entity]}\n` +
            `Score 0 to 100: how likely this enquiry becomes a paying client soon, judged only from what is written (clear need, a named service, a timeline, a real company or person, reachable contact details, serious wording). ` +
            `Give two to four short reasons in plain English, one concrete next step for the salesperson, and the service they most likely need. Never invent facts that are not in the record.`,
          content: [{ type: "text", text: `Today is ${kit.today}.\n${brief(kit, { ...d, data: kit.parse(d.data, {}) })}` }],
          schema: { type: "object", additionalProperties: false, required: ["score", "reasons", "next_step", "service"], properties: { score: { type: "integer", description: "0 to 100" },
            reasons: { type: "array", items: { type: "string" } }, next_step: { type: "string", description: "One concrete action, e.g. 'Call today to confirm the activity and visa count'" }, service: { type: "string", description: "The most likely service, a few words" } } } };
      },
      apply(kit, job, out) {
        const d = kit.sql.all("SELECT * FROM deals WHERE id = ?", job.ref_id)[0];
        if (!d) return { skipped: "the deal was removed" };
        aiOn(kit);
        const score = Math.max(0, Math.min(100, Math.round(+out.score || 0)));
        const p = kit.act({ entity: d.entity, kind: "lead.score", area: "sales", title: `Lead score ${score}: ${d.title}`, body: (out.reasons || []).join("\n"), dedupe: `lead.score:${d.id}:${job.id}`,
          payload: { deal_id: d.id, score, reasons: out.reasons || [], next_step: out.next_step, service: out.service } });
        return { deal_id: d.id, score, band: band(score), proposal: p?.id ?? null, status: p?.status ?? "skipped" };
      },
    },
    "message.draft": {
      build(kit, job) {
        const d = kit.sql.all("SELECT * FROM deals WHERE id = ?", job.ref_id)[0] || kit.fail(400, "The deal was removed");
        const c = kit.sql.all("SELECT phone, email FROM contacts WHERE id = ?", d.contact_id || 0)[0], want = job.input.channel === "email" || (!c?.phone && c?.email) ? "email" : "whatsapp";
        return { effort: "low", system: `You draft one follow-up message for a salesperson to send to a prospect. ${ABOUT[d.entity]}\n` +
            `Write as the salesperson, in warm, plain, professional English. Refer to what was last discussed, give one clear and easy next step, and make no promise about price, timing or outcome that is not in the record. ` +
            `No emoji, no pressure, no invented facts. WhatsApp: at most 60 words, first name only, no subject. Email: a subject and at most 120 words. Sign off as "${BRAND[d.entity]}" team; the sender adds their own name.`,
          content: [{ type: "text", text: `Today is ${kit.today}. Channel wanted: ${want}.${job.input.quiet ? ` The record has been quiet for ${job.input.quiet} days.` : ""}\n${brief(kit, { ...d, data: kit.parse(d.data, {}) })}` }],
          schema: { type: "object", additionalProperties: false, required: ["channel", "subject", "text", "why"], properties: { channel: { type: "string", enum: ["whatsapp", "email"] }, subject: { type: "string", description: "Empty for WhatsApp" },
            text: { type: "string", description: "The message, ready to send" }, why: { type: "string", description: "One sentence for the salesperson: why this message now" } } } };
      },
      apply(kit, job, out) {
        const d = kit.sql.all("SELECT * FROM deals WHERE id = ?", job.ref_id)[0];
        if (!d) return { skipped: "the deal was removed" };
        aiOn(kit);
        const text = clip(out.text, 4000), channel = out.channel === "email" ? "email" : "whatsapp";
        if (!text) return { skipped: "the AI wrote nothing" };
        const p = kit.act({ entity: d.entity, kind: "message.followup", area: "sales", title: `Follow-up ${channel === "email" ? "email" : "WhatsApp message"} for ${d.title}`, body: text, text: `${out.subject || ""} ${text}`, dedupe: `follow-up:${d.id}`,
          quiet_days: job.input.asked_by ? 0 : staleDays(kit, d.entity), payload: { deal_id: d.id, channel, subject: clip(out.subject), text, why: clip(out.why, 400) } });
        return { deal_id: d.id, channel, proposal: p?.id ?? null, status: p?.status ?? "skipped", flags: p?.flags ?? [] };
      },
    },
  },

  /** A new sales lead is scored by the AI when it is connected. */
  onDeal(kit, deal, before) {
    const p = kit.PIPELINES[deal.pipeline];
    if (before || seeding(kit) || !p || p.area !== "sales" || deal.closed_at || deal.stage !== p.stages[0] || !aiOn(kit)) return;
    kit.ai.enqueue("lead.qualify", { entity: deal.entity, input: { deal_id: deal.id }, ref_type: "deal", ref_id: deal.id });
  },

  tiles(kit) {
    const all = dealsIn(kit, kit.scope); if (!salesPipes(kit).length) return [];
    const open = all.filter((d) => !d.closed_at), hs = open.map((d) => health(kit, d)), week = new Date(Date.now() - 7 * DAY).toISOString(), month = kit.today.slice(0, 7);
    const won = all.filter((d) => d.closed_at && d.closed_at.slice(0, 7) === month && d.stage === wonStage(kit.PIPELINES[d.pipeline])), sum = (l) => kit.round2(l.reduce((n, d) => n + (+d.value || 0), 0)).toLocaleString("en-GB");
    const cur = kit.setting(kit.scope[0], "company.currency", "AED"), chase = hs.filter((h) => h.stale || h.untouched || h.overdue).length, none = hs.filter((h) => h.no_next).length;
    return [{ label: "Open deals", value: open.length, hint: `${cur} ${sum(open)} expected`, go: "#/sales/Pipeline" },
      { label: "New leads, 7 days", value: all.filter((d) => d.created_at >= week).length, hint: `${hs.filter((h) => h.untouched).length} not answered yet`, go: "#/sales/Follow-ups", tone: "gold" },
      { label: "To chase", value: chase, hint: "gone quiet or past their date", go: "#/sales/Follow-ups", tone: chase ? "red" : "" },
      { label: "No next step", value: none, hint: "open deals without a date", go: "#/sales/Follow-ups", tone: none ? "red" : "" },
      { label: "Won this month", value: won.length, hint: `${cur} ${sum(won)}`, go: "#/sales/Reports", tone: "green" }];
  },

  /** The kernel already finds people, companies and deals by name; this adds deals by their person's details, and message templates. */
  search(kit, term, like) {
    const pipes = salesPipes(kit, kit.mine), out = [];
    for (const d of kit.sql.all(`SELECT d.id, d.title, d.ref, d.stage, d.entity, c.name AS person FROM deals d JOIN contacts c ON c.id = d.contact_id WHERE d.entity IN (${kit.marks}) AND d.pipeline IN (${marks(pipes)})
      AND (c.name LIKE ? OR c.email LIKE ? OR c.phone LIKE ?) AND d.title NOT LIKE ? ORDER BY d.closed_at IS NOT NULL, d.id DESC LIMIT 6`, ...kit.mine, ...pipes.map((p) => p.id), like, like, like, like))
      out.push({ type: "Deal", title: d.title, sub: `${d.person} · ${d.ref} · ${d.stage}`, entity: d.entity, go: `#/sales/Pipeline?deal=${d.id}` });
    for (const t of kit.sql.all(`SELECT id, name, channel, entity FROM templates WHERE entity IN (${kit.marks}) AND channel IN ('whatsapp','email') AND (name LIKE ? OR body LIKE ?) LIMIT 5`, ...kit.mine, like, like))
      out.push({ type: "Message template", title: t.name, sub: t.channel, entity: t.entity, go: "#/sales/Messages" });
    return out;
  },

  /** Invented sample records only. */
  seed(kit) {
    kit.setSetting("*", "sales.seeding", true); // sales is seeded first; the kernel marks the end with its own "seeded" setting
    {
      const ago = (id, n) => { const t = new Date(Date.now() - n * DAY).toISOString(); kit.sql.run("UPDATE deals SET created_at = ?, updated_at = ? WHERE id = ?", t, t, id); kit.sql.run("UPDATE activities SET at = ? WHERE deal_id = ?", t, id); };
      const lead = (entity, n, name, company, extra, age) => { const r = takeLead(kit, entity, { name: `Sample ${name}`, company: company && `Sample ${company}`, email: `sample.${name.toLowerCase().replace(/\W+/g, ".")}@example.com`,
        phone: `+971 50 000 00${String(n).padStart(2, "0")}`, consent: true, ...extra }); if (age) ago(r.deal_id, age); return r.deal_id; };
      for (const entity of kit.mine) addStarters(kit, entity);
      if (kit.mine.includes("shortlist")) {
        const a = lead("shortlist", 1, "Founder One", "Bakery LLC", { source: "website", page: "/free-zone-company-setup", service: "Free zone company and two visas", message: "Sample enquiry: we want to open a small bakery brand and need two visas within two months." }, 0);
        const b = lead("shortlist", 2, "Founder Two", "Design Studio", { source: "instagram", service: "Mainland licence", message: "Sample enquiry: how much is a mainland licence for a design studio?" }, 3);
        const c = lead("shortlist", 3, "Founder Three", "Trading FZE", { source: "referral", service: "Golden visa", message: "Sample enquiry: golden visa for an investor." }, 16);
        const d = lead("shortlist", 4, "Founder Four", "Consulting Co", { source: "website", service: "PRO services", message: "Sample enquiry: yearly PRO support for ten staff." }, 40);
        const e = lead("shortlist", 5, "Founder Five", "Cafe Group", { source: "google", service: "Company formation", message: "Sample enquiry: looking at prices only." }, 30);
        kit.sql.run("UPDATE deals SET value = 18500 WHERE id = ?", a); kit.sql.run("UPDATE deals SET value = 24000 WHERE id = ?", b);
        kit.sql.run("UPDATE deals SET value = 9500, next_date = ?, next_action = 'Send the proposal' WHERE id = ?", kit.addDays(kit.today, 2), c);
        kit.moveDeal(dealFor(kit, c), { stage: "Consultation done" }); kit.addActivity(dealFor(kit, c), "call", "Sample call: walked through the options, proposal promised.");
        kit.sql.run("UPDATE activities SET at = ? WHERE deal_id = ? AND kind != 'created'", new Date(Date.now() - 12 * DAY).toISOString(), c);
        kit.sql.run("UPDATE deals SET value = 32000 WHERE id = ?", d); kit.moveDeal(dealFor(kit, d), { stage: "Engagement signed" }); kit.moveDeal(dealFor(kit, d), { stage: "Paid" });
        kit.moveDeal(dealFor(kit, e), { stage: "Lost", lost_reason: "Sample reason: price" });
      }
      if (kit.mine.includes("atc")) {
        const f = lead("atc", 6, "Trader One", "Commodities Ltd", { source: "website", service: "Sample goods: sesame seed, 500 tonnes", country: "Sample country", message: "Sample enquiry: exporter looking for an introduction to buyers in the Gulf." }, 2);
        const g = lead("atc", 7, "Trader Two", "Agro Exports", { source: "referral", service: "Sample goods: cashew nuts", message: "Sample enquiry: wants an introduction for a repeat shipment." }, 21);
        kit.moveDeal(dealFor(kit, g), { stage: "Screened" }); kit.sql.run("UPDATE activities SET at = ? WHERE deal_id = ? AND kind != 'created'", new Date(Date.now() - 15 * DAY).toISOString(), g);
        kit.sql.run("UPDATE deals SET next_date = NULL, next_action = NULL WHERE id IN (?, ?)", f, g);
      }
    }
  },

  exportTables: [],
};
