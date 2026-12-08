// WhatsApp to the Desk: the tables and screens' data. The work itself is in src/whatsapp.js (kept out of the module list so it can
// use the assistant in jobs.js). The kernel keeps each person's WhatsApp number on users.phone (Admin > Team).
// Leads (src/leads.js): wa_leads (one per outside number) and wa_lead_msgs (the chat), screen Sales > WhatsApp.
import { takeOver, staffReply } from "../leads.js";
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
    /** Sales > WhatsApp: lead chats. GET list (?mode=ai|human|stopped), GET <id> (the chat), POST <id>/take | release | reply {text}. */
    "wa-leads": (kit, req) => {
      kit.need("sales");
      const one = () => { const l = kit.sql.all("SELECT * FROM wa_leads WHERE id = ?", +req.id)[0]; if (!l || !kit.mine.includes(l.entity)) kit.fail(404, "No such chat"); return l; };
      const shape = (l) => ({ ...l, history: undefined, owner_name: kit.userName(l.owner_id), window_open: !!l.last_in_at && Date.parse(l.last_in_at) > Date.now() - 23.5 * 36e5,
        deal: l.deal_id ? kit.sql.all("SELECT id, ref, title, stage, pipeline FROM deals WHERE id = ?", l.deal_id)[0] || null : null });
      if (req.m === "GET" && !req.id) {
        const mode = ["ai", "human", "stopped"].includes(req.q.mode) ? req.q.mode : null;
        return kit.ok({ leads: kit.sql.all(`SELECT l.*, (SELECT text FROM wa_lead_msgs WHERE lead_id = l.id ORDER BY id DESC LIMIT 1) AS last_text FROM wa_leads l WHERE entity IN (${kit.marks})${mode ? " AND mode = ?" : ""} ORDER BY (mode = 'human' AND owner_id IS NULL) DESC, updated_at DESC LIMIT 200`, ...kit.mine, ...(mode ? [mode] : [])).map(shape),
          support: kit.setting("*", "whatsapp.support", []), leads_on: kit.setting("*", "whatsapp.leads", "on") !== "off" });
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
  },
  exportTables: ["wa_in", "wa_out", "wa_question_sends", "wa_leads", "wa_lead_msgs"],
};
