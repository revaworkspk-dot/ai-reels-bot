// WhatsApp to the Desk: the tables and screens' data. The work itself is in src/whatsapp.js (kept out of the module list so it can
// use the assistant in jobs.js). The kernel keeps each person's WhatsApp number on users.phone (Admin > Team).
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
CREATE TABLE IF NOT EXISTS wa_question_sends (question_id INTEGER NOT NULL, user_id INTEGER NOT NULL, at TEXT, interactive INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (question_id, user_id))`,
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
  },
  exportTables: ["wa_in", "wa_out", "wa_question_sends"],
};
