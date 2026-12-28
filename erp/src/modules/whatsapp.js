// WhatsApp to the Desk: the tables and screens' data. The work itself is in src/whatsapp.js (kept out of the module list so it can
// use the assistant in jobs.js). The kernel keeps each person's WhatsApp number on users.phone (Admin > Team).
// Leads (src/leads.js): wa_leads (one per outside number) and wa_lead_msgs (the chat), screen Sales > WhatsApp.
import { takeOver, staffReply, alertPeople, followupPlan, queueFollowups } from "../leads.js";
import { windowOpen } from "../whatsapp.js";
import { normPhone } from "../core.js";
const LEVELS = ["off", "documents", "status", "full"];
/** Give or change a client contact's WhatsApp access (clientwa.js). Owners and managers only; the person must have agreed (consent). */
function setClientAccess(kit, id, body) {
  kit.need("clients");
  const ind = kit.sql.all("SELECT * FROM individuals WHERE id = ?", +id)[0];
  if (!ind || !kit.mine.includes(ind.entity)) kit.fail(404, "No such person");
  const access = LEVELS.includes(body.access) ? body.access : kit.fail(400, `access must be one of ${LEVELS.join(", ")}`);
  const phone = access === "off" ? normPhone(body.phone ?? ind.wa_phone) : normPhone(body.phone ?? ind.wa_phone) || kit.fail(400, "Give the person's WhatsApp number with the country code");
  if (access !== "off" && !body.consent && !ind.wa_consent_at) kit.fail(400, "Confirm the person agreed to receive their companies' documents on WhatsApp");
  if (phone && kit.sql.all("SELECT 1 FROM users WHERE phone = ? AND active = 1", phone).length) kit.fail(409, "That number belongs to a Desk user: staff use the Desk assistant, not client access");
  const other = phone && kit.sql.all("SELECT id, name FROM individuals WHERE wa_phone = ? AND id <> ? AND wa_access <> 'off'", phone, ind.id).find((o) => o.name.trim().toLowerCase() !== ind.name.trim().toLowerCase());
  if (other) kit.fail(409, `That number already gives access to ${other.name}`);
  // 9 Dec: access only reaches companies the person is on, so the same step can put them on a company (client_id, roles)
  let linked = null;
  if (access !== "off" && body.client_id) {
    const c = kit.sql.all("SELECT id, name, entity FROM clients WHERE id = ?", +body.client_id)[0];
    if (!c || !kit.mine.includes(c.entity)) kit.fail(404, "No such client");
    const on = kit.sql.all("SELECT id FROM client_people WHERE client_id = ? AND individual_id = ? AND (end_date IS NULL OR end_date >= ?)", c.id, ind.id, kit.today)[0];
    if (!on) { const roles = (Array.isArray(body.roles) ? body.roles : body.role ? [body.role] : []).filter(Boolean);
      kit.create("client-people", { client_id: c.id, individual_id: ind.id, name: ind.name, ...(roles.length ? { roles } : {}) }); }
    linked = c.name;
  }
  const companies = kit.sql.all("SELECT COUNT(*) AS n FROM client_people WHERE individual_id = ? AND (end_date IS NULL OR end_date >= ?)", ind.id, kit.today)[0].n;
  if (access !== "off" && !companies) kit.fail(400, `${ind.name} is not on any company yet, so WhatsApp access would show nothing: give client_id (and their role) to put them on the company`);
  const t = kit.now();
  kit.sql.run("UPDATE individuals SET wa_phone = ?, wa_access = ?, wa_consent_at = COALESCE(wa_consent_at, ?), wa_approved_by = ?, wa_approved_at = ?, updated_at = ? WHERE id = ?", phone, access, access !== "off" && body.consent ? t : null, kit.user.id, t, t, ind.id);
  kit.log("whatsapp-access", "individuals", ind.id, ind.entity, { wa_phone: ind.wa_phone, wa_access: ind.wa_access }, { wa_phone: phone, wa_access: access }, "clients");
  return { individual_id: ind.id, name: ind.name, phone, access, ...(linked ? { company: linked } : {}) };
}
const WA_ENV = ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"];

export default {
  id: "whatsapp", label: "WhatsApp", area: "core",
  schema: `CREATE TABLE IF NOT EXISTS wa_in (id INTEGER PRIMARY KEY AUTOINCREMENT, msg_id TEXT UNIQUE NOT NULL, from_phone TEXT, user_id INTEGER, kind TEXT, text TEXT, reply TEXT, media TEXT,
  status TEXT NOT NULL, note TEXT, steps INTEGER NOT NULL DEFAULT 0, created_at TEXT, done_at TEXT);
CREATE INDEX IF NOT EXISTS wa_in_status ON wa_in (status, user_id, id);
CREATE TABLE IF NOT EXISTS wa_threads (user_id INTEGER PRIMARY KEY, phone TEXT, last_in_at TEXT, history TEXT NOT NULL DEFAULT '[]', pending TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS wa_out (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, phone TEXT, kind TEXT NOT NULL, ref_type TEXT, ref_id INTEGER, summary TEXT, wamid TEXT,
  status TEXT NOT NULL, error TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS wa_out_wamid ON wa_out (wamid);
CREATE TABLE IF NOT EXISTS wa_question_sends (question_id INTEGER NOT NULL, user_id INTEGER NOT NULL, at TEXT, interactive INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (question_id, user_id));
CREATE TABLE IF NOT EXISTS wa_leads (id INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT UNIQUE NOT NULL, entity TEXT NOT NULL, name TEXT, source TEXT, contact_id INTEGER, deal_id INTEGER,
  mode TEXT NOT NULL DEFAULT 'ai', owner_id INTEGER, handoff_at TEXT, handoff_reason TEXT, alerts INTEGER NOT NULL DEFAULT 0, alerted_at TEXT, opted_out INTEGER NOT NULL DEFAULT 0,
  last_in_at TEXT, history TEXT NOT NULL DEFAULT '[]', created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS wa_lead_msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, lead_id INTEGER NOT NULL, dir TEXT NOT NULL, by_user INTEGER, text TEXT, media TEXT, reply TEXT, referral TEXT,
  status TEXT NOT NULL, wamid TEXT, error TEXT, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS wa_lead_msgs_lead ON wa_lead_msgs (lead_id, id);
CREATE INDEX IF NOT EXISTS wa_lead_msgs_status ON wa_lead_msgs (status, dir)`,
  routes: {
    /** Whether WhatsApp is connected (which of its keys the Worker has; never their values), and what came in and went out. */
    "whatsapp-status": (kit) => {
      const have = new Set(kit.envNames), missing = WA_ENV.filter((k) => !have.has(k)), boss = kit.can("owner", "manager");
      const mine = boss ? "" : " WHERE user_id = ?", args = boss ? [] : [kit.user.id];
      return kit.ok({ on: !missing.length, missing, number_on_me: !!kit.user.phone, questions: kit.setting("*", "whatsapp.questions", "managers"),
        incoming: kit.sql.all(`SELECT id, from_phone, user_id, kind, status, note, steps, created_at, done_at FROM wa_in${mine} ORDER BY id DESC LIMIT 100`, ...args)
          .map((r) => (boss || r.user_id === kit.user.id ? r : { ...r, from_phone: null })),
        outgoing: kit.sql.all(`SELECT id, user_id, kind, ref_type, ref_id, summary, status, error, created_at FROM wa_out${mine} ORDER BY id DESC LIMIT 100`, ...args) });
    },
    /** POST /api/client-whatsapp/<individual id> { phone, access: off|documents|status|full, consent } - owners and managers. */
    "client-whatsapp": (kit, req) => {
      if (req.m !== "POST" || !req.id) kit.fail(405, "Not supported");
      kit.canWrite(["owner", "manager"]);
      return kit.ok(setClientAccess(kit, req.id, req.body || {}));
    },
    /** Sales > WhatsApp: lead chats. GET list (?mode=ai|human|stopped), GET <id> (the chat), POST <id>/take | release | reply {text}. */
    "wa-leads": (kit, req) => {
      kit.need("sales");
      const one = () => { const l = kit.sql.all("SELECT * FROM wa_leads WHERE id = ?", +req.id)[0]; if (!l || !kit.mine.includes(l.entity) || (l.kind === "client" && !kit.has("clients"))) kit.fail(404, "No such chat"); return l; };
      const shape = (l) => ({ ...l, history: undefined, owner_name: kit.userName(l.owner_id), window_open: !!l.last_in_at && Date.parse(l.last_in_at) > Date.now() - 23.5 * 36e5,
        deal: l.deal_id ? kit.sql.all("SELECT id, ref, title, stage, pipeline FROM deals WHERE id = ?", l.deal_id)[0] || null : null });
      if (req.m === "GET" && !req.id) {
        const mode = ["ai", "human", "stopped"].includes(req.q.mode) ? req.q.mode : null;
        return kit.ok({ leads: kit.sql.all(`SELECT l.*, (SELECT text FROM wa_lead_msgs WHERE lead_id = l.id ORDER BY id DESC LIMIT 1) AS last_text FROM wa_leads l WHERE entity IN (${kit.marks})${kit.has("clients") ? "" : " AND kind <> 'client'"}${mode ? " AND mode = ?" : ""} ORDER BY (mode = 'human' AND owner_id IS NULL) DESC, updated_at DESC LIMIT 200`, ...kit.mine, ...(mode ? [mode] : [])).map(shape),
          support: kit.setting("*", "whatsapp.support", []), leads_on: kit.setting("*", "whatsapp.leads", "on") !== "off", lead_ai: kit.setting("*", "whatsapp.lead_ai", "off") !== "off" });
      }
      if (req.m === "GET") { const l = one(); return kit.ok({ lead: shape(l), messages: kit.sql.all("SELECT id, dir, by_user, text, media, status, error, at FROM wa_lead_msgs WHERE lead_id = ? ORDER BY id LIMIT 500", l.id).map((m) => ({ ...m, by_name: kit.userName(m.by_user) })) }); }
      if (req.m !== "POST") kit.fail(405, "Not supported");
      kit.canWrite(); const l = one();
      if (req.sub === "take") { const r = takeOver(kit.sql, kit.user, l.id); if (r.error) kit.fail(409, r.error); kit.log("take", "wa_leads", l.id, l.entity, { mode: l.mode, owner_id: l.owner_id }, { mode: "human", owner_id: kit.user.id }, "sales"); return kit.ok({ lead: shape(r.lead) }); }
      if (req.sub === "release") { if (l.owner_id && l.owner_id !== kit.user.id && !kit.can("owner", "manager")) kit.fail(403, "Only the person who has this chat, or a manager, can give it back to the AI");
        kit.sql.run("UPDATE wa_leads SET mode = 'ai', owner_id = NULL, handoff_at = NULL, alerts = 0, updated_at = ? WHERE id = ?", kit.now(), l.id); kit.log("release", "wa_leads", l.id, l.entity, { mode: l.mode }, { mode: "ai" }, "sales");
        return kit.ok({ lead: shape(one()) }); }
      if (req.sub === "reply") { staffReply(kit.sql, kit.user, l.id, req.body.text); kit.log("reply", "wa_leads", l.id, l.entity, null, { text: String(req.body.text || "").slice(0, 300) }, "sales"); return { ...kit.ok({ queued: true }), wake: true }; }
      kit.fail(404, "Not found");
    },
    /** Sales > Leads: the follow-up to unanswered WhatsApp chats. GET: how many, the template and an estimated cost (nothing is sent).
     *  POST { confirm: true, count }: queues the approved template to exactly that many (owners and managers). */
    "wa-followup": (kit, req) => {
      kit.need("sales");
      const ents = kit.scope;
      if (req.m === "GET") return kit.ok(followupPlan(kit.sql, ents));
      if (req.m !== "POST") kit.fail(405, "Not supported");
      kit.canWrite(["owner", "manager"]);
      if (req.body?.confirm !== true) kit.fail(400, "Confirm first: nothing is sent without confirm: true and the count you saw");
      const out = queueFollowups(kit.sql, kit.user, ents, req.body.count);
      kit.log("followup", "wa_leads", null, null, null, { template: out.template, queued: out.queued, cost_usd: out.cost_usd }, "sales");
      return { ...kit.ok(out), wake: out.queued > 0 };
    },
  },
  executable: {
    "client.whatsapp": { area: "clients", auto: false, chat: true, label: "Give or remove a client contact's WhatsApp access to their companies (owners and managers asking in the chat or on WhatsApp: runs at once)",
      payload: "{ individual_id (from GET /api/individuals?q=), phone (with country code), access: documents | status | full | off, consent: true when the person agreed, client_id and roles: puts them on that company if they are not on it yet (access only covers companies they are on) }",
      run: (kit, p) => { // asked for in the chat: only an owner or manager may give access (9 Dec: owners command it on WhatsApp)
        if (p._asked_by) { const who = kit.sql.all("SELECT role FROM users WHERE id = ? AND active = 1", +p._asked_by)[0]; if (!who || !["owner", "manager"].includes(who.role)) kit.fail(403, "Only an owner or manager can give a client WhatsApp access"); }
        return { resource: "individuals", id: setClientAccess(kit, p.individual_id, p).individual_id }; } },
  },
  // Decision 265: what the WhatsApp check workflow may read (GitHub's signed identity, /hooks/wa-status). Counts, states and times
  // only - never a number, a name or a message - because the workflow's log is public.
  hooks: {
    "wa-status": (kit) => {
      const one = (q, ...a) => kit.sql.all(q, ...a)[0] || {}, since = new Date(Date.now() - 7 * 864e5).toISOString(), have = new Set(kit.envNames || []);
      const group = (q, ...a) => Object.fromEntries(kit.sql.all(q, ...a).map((r) => [r.k ?? "-", r.n]));
      return {
        keys: Object.fromEntries([...WA_ENV, "WHATSAPP_STAFF", "ANTHROPIC_API_KEY"].map((k) => [k, have.has(k)])),
        hooks: { ok: kit.setting("*", "whatsapp.hook_ok", null), rejected: kit.setting("*", "whatsapp.hook_rejected", null) },
        settings: Object.fromEntries(["whatsapp.leads", "whatsapp.lead_ai", "whatsapp.ack_text", "whatsapp.ack_text_atc", "whatsapp.greeting", "whatsapp.lead_model", "whatsapp.lead_effort", "ai.model", "ai.effort", "whatsapp.questions", "whatsapp.template.handoff", "whatsapp.template_lang", "whatsapp.template.lead_followup"].map((k) => [k, kit.setting("*", k, null)])),
        support_list: (kit.setting("*", "whatsapp.support", []) || []).length,
        // who lead alerts go to, per entity: role, last 4 digits, whether their 24-hour window is open (free text) or a template is needed, email on file
        alert_people: Object.fromEntries(["shortlist", "atc"].map((e) => [e, alertPeople(kit.sql, e).map((u) => `${u.role} ${u.phone ? `...${String(u.phone).slice(-4)}` : "NO NUMBER"} ${u.phone ? (windowOpen(kit.sql, u) ? "window open" : "template") : ""} ${u.email ? "email" : "no email"}`.replace(/ +/g, " ").trim())])),
        alerts_7d: group("SELECT kind || ':' || status || CASE WHEN rescued_at IS NOT NULL THEN ':rescued' ELSE '' END AS k, COUNT(*) AS n FROM wa_out WHERE kind IN ('handoff', 'lead-message') AND created_at > ? GROUP BY 1", since),
        alert_last: one("SELECT MAX(created_at) AS t FROM wa_out WHERE kind = 'handoff'").t || null, alert_last_ok: one("SELECT MAX(created_at) AS t FROM wa_out WHERE kind = 'handoff' AND status NOT IN ('failed')").t || null,
        leads_from_ads_7d: one("SELECT COUNT(DISTINCT lead_id) AS n FROM wa_lead_msgs WHERE referral IS NOT NULL AND at > ?", since).n,
        alert_errors_7d: kit.sql.all("SELECT substr(error, 1, 120) AS error, COUNT(*) AS n, MAX(created_at) AS last FROM wa_out WHERE kind IN ('handoff', 'lead-message') AND error IS NOT NULL AND created_at > ? GROUP BY 1 ORDER BY n DESC LIMIT 5", since)
          .map((r) => ({ n: r.n, last: r.last, error: String(r.error).replace(/\+?\d[\d\s-]{7,}\d/g, "[number]") })),
        staff_with_number: one("SELECT COUNT(*) AS n FROM users WHERE active = 1 AND phone IS NOT NULL AND agent_key IS NULL AND role <> 'agent'").n,
        staff_numbers: kit.sql.all("SELECT role, phone FROM users WHERE active = 1 AND phone IS NOT NULL AND agent_key IS NULL AND role <> 'agent' ORDER BY id").map((u) => `${u.role} ...${String(u.phone).slice(-4)}`), // last 4 digits only
        leads_on_staff_numbers: one("SELECT COUNT(*) AS n FROM wa_leads l JOIN users u ON u.phone = l.phone AND u.active = 1").n,
        staff_in_7d: group("SELECT status AS k, COUNT(*) AS n FROM wa_in WHERE created_at > ? GROUP BY status", since), staff_last: one("SELECT MAX(created_at) AS t FROM wa_in").t || null,
        leads_by_mode: group("SELECT kind || ':' || mode AS k, COUNT(*) AS n FROM wa_leads GROUP BY kind, mode"),
        lead_msgs_7d: group("SELECT dir || ':' || status AS k, COUNT(*) AS n FROM wa_lead_msgs WHERE at > ? GROUP BY dir, status", since),
        lead_last_in: one("SELECT MAX(at) AS t FROM wa_lead_msgs WHERE dir = 'in'").t || null, lead_last_out: one("SELECT MAX(at) AS t FROM wa_lead_msgs WHERE dir = 'out' AND status = 'sent'").t || null,
        handoffs_7d: group("SELECT COALESCE(handoff_reason, '-') AS k, COUNT(*) AS n FROM wa_leads WHERE handoff_at > ? GROUP BY handoff_reason", since),
        ai_7d: group("SELECT via || ' ' || COALESCE(model, '-') AS k, COUNT(*) AS n FROM ai_usage WHERE via LIKE 'whatsapp%' AND at > ? GROUP BY via, model", since),
        send_errors_7d: kit.sql.all("SELECT substr(error, 1, 120) AS error, COUNT(*) AS n FROM (SELECT error FROM wa_lead_msgs WHERE error IS NOT NULL AND at > ? UNION ALL SELECT error FROM wa_out WHERE error IS NOT NULL AND created_at > ?) GROUP BY 1 ORDER BY n DESC LIMIT 5", since, since)
          .map((r) => ({ n: r.n, error: String(r.error).replace(/\+?\d[\d\s-]{7,}\d/g, "[number]") })),
      };
    },
  },
  // 9 Dec: clients on WhatsApp (src/clientwa.js) - the approved number and level on the person; a chat is a lead or a client
  columns: { wa_lead_msgs: { claimed_at: "TEXT", tries: "INTEGER NOT NULL DEFAULT 0", tpl: "TEXT" }, // 21 Dec: a reply cut off by a restart is taken up again
    wa_leads: { kind: "TEXT NOT NULL DEFAULT 'lead'", choices: "TEXT", followup_at: "TEXT", followup_by: "INTEGER", followup_answer: "TEXT" /* 28 Dec: the follow-up template */ }, wa_out: { rescued_at: "TEXT" } /* 24 Dec: a failed lead alert goes by email + Desk task once */, individuals: { wa_phone: "TEXT", wa_access: "TEXT NOT NULL DEFAULT 'off'", wa_consent_at: "TEXT", wa_approved_by: "INTEGER", wa_approved_at: "TEXT" } },
  exportTables: ["wa_in", "wa_out", "wa_question_sends", "wa_leads", "wa_lead_msgs"],
};
