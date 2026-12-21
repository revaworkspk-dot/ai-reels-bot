// Admin: who may sign in and what they can see, entity settings, and the full history.
import { importTab } from "/views/import.js";
import { $, api, state, head, list, row, etag, tag, when, btn, ask, act, can, note, label, ENTITY, section, toast, tiles, person } from "/ui.js";

export default { id: "admin", label: "Admin", group: "System", tabs: {
  Team: async () => {
    const o = can("owner"), areas = state.me.all_areas;
    const ents = (v) => v.entities === "both" ? ["shortlist", "atc"] : [v.entities];
    // decision 239: a third entity (LooseGravel360, reels only); "Works on" ticks any mix of entities, also on your own login
    const entFields = (u) => Object.keys(ENTITY).map((e) => ({ key: "ent_" + e, label: ENTITY[e], type: "checkbox", value: u.entities.includes(e) }));
    const pickEnts = (v) => Object.keys(ENTITY).filter((e) => v["ent_" + e]);
    const areaFields = (u) => areas.map((a) => ({ key: "area_" + a, label: label(a), type: "checkbox", value: u ? u.areas.includes(a) : ["sales", "clients", "marketing"].includes(a) }));
    const pickAreas = (v) => areas.filter((a) => v["area_" + a]);
    const add = (agent) => ask(agent ? "New outside agent (gets its own key)" : "New person who may sign in", [{ key: "name", label: "Name", required: true }, ...(agent ? [] : [{ key: "email", label: "Email they sign in with", type: "email", required: true }, { key: "phone", label: "WhatsApp number (optional, with country code, e.g. +971 50 123 4567)", type: "tel" },
        { key: "role", label: "Role", options: ["staff", "manager", "owner", "readonly"] }]), { key: "department", label: "Department", options: ["", "Business development", "Operations", "Marketing", "Accounts", "HR", "Management"] },
        { key: "entities", label: "Works on", options: [{ value: "both", label: "Both" }, { value: "shortlist", label: "Shortlist" }, { value: "atc", label: "Africa Trade Connect" }, { value: "loosegravel360", label: "LooseGravel360" }, { value: "brickandmortarglobal", label: "Brick & Mortar Global" }] }, ...areaFields()],
      async (v) => { const r = await api("POST", "users", { name: v.name, email: v.email, phone: v.phone || null, department: v.department, role: agent ? "agent" : v.role, entities: ents(v), areas: pickAreas(v) }); if (r.token) prompt("This agent's key is shown once. Store it as a secret, never in chat or code:", r.token); });
    const people = state.people;
    return [head("Who may sign in", o && btn("New agent key", () => add(true), "ghost"), o && btn("New person", () => add(false))),
      note("Owners see everything. Everyone else sees the shared parts (contacts, tasks, expiries, inbox) plus the areas ticked for them. Accounts, HR and the Vault are off unless ticked."),
      list(people, (p) => row(p.name, [tag(p.house ? "built-in agent" : p.role, p.role === "owner" ? "gold" : ""), !p.active && tag("switched off", "late"), [p.email, p.phone && `WhatsApp +${p.phone}`, p.department, p.entities.map((e) => ENTITY[e]).join(" + "), p.role !== "owner" && "sees: " + (p.areas.map(label).join(", ") || "shared parts only")].filter(Boolean).join(" · ")],
        o && !p.house && btn("WhatsApp", () => ask(`${p.name}'s WhatsApp number`, [{ key: "phone", label: "With country code, e.g. +971 50 123 4567. Messages from this number act as this person. Leave empty to remove.", type: "tel", value: p.phone ? `+${p.phone}` : "" }], (v) => api("PATCH", `users/${p.id}`, { phone: v.phone || null })), "ghost small"),
        o && !p.house && btn("Works on", () => ask(`Entities ${p.name} works on`, entFields(p), (v) => api("PATCH", `users/${p.id}`, { entities: pickEnts(v) })), "ghost small"),
        o && p.id !== state.me.user.id && !p.house && [p.role !== "owner" && btn("Areas", () => ask(`What ${p.name} can see`, areaFields(p), (v) => api("PATCH", `users/${p.id}`, { areas: pickAreas(v) })), "ghost small"),
          btn(p.active ? "Switch off" : "Switch on", act(() => api("PATCH", `users/${p.id}`, { active: !p.active })), p.active ? "no small" : "ghost small")]), "")];
  },
  Settings: async () => {
    const { settings } = await api("GET", "settings"), o = can("owner");
    const get = (e, k) => settings.find((s) => s.entity === e && s.key === k)?.value ?? "";
    const KEYS = [["company.legal_name", "Legal name"], ["company.trn", "Tax registration number (TRN)"], ["company.address", "Address"], ["company.phone", "Phone"], ["company.email", "Email"], ["company.bank", "Bank details for invoices"], ["company.currency", "Currency (e.g. AED)"]];
    return [head("Settings"),
      ...state.me.entities.map((e) => section(ENTITY[e], $("dl", { className: "facts" }, ...KEYS.flatMap(([k, l]) => [$("dt", { textContent: l }), $("dd", { textContent: get(e, k) || "not set" })])),
        o && btn("Edit", () => ask(ENTITY[e], KEYS.map(([k, l]) => ({ key: k, label: l, value: get(e, k), type: k.endsWith("bank") || k.endsWith("address") ? "textarea" : "text" })), async (v) => { for (const [k] of KEYS) if ((v[k] || "") !== get(e, k)) await api("PUT", "settings", { entity: e, key: k, value: v[k] }); }), "ghost"))),
      state.me.test && o && section("Test mode", note("Sample records help you try every screen. Reset wipes everything except the two test logins."),
        $("div", { className: "bar", style: "justify-content:start" }, btn("Load sample records", act(async () => { await api("POST", "seed", {}); toast("Sample records are in."); })), btn("Wipe everything", act(async () => { if (confirm("Delete every record in the test Desk?")) await api("POST", "reset", {}); }), "no")))];
  },
  Backups: async () => {
    if (!can("owner")) return [head("Backups"), note("Only owners see backups.")];
    const b = await api("GET", "backups"), mb = (n) => n == null ? "" : `${(n / 1048576).toFixed(n < 1048576 ? 2 : 1)} MB`;
    const age = b.last ? (Date.now() - Date.parse(b.last.at)) / 36e5 : null;
    const restore = (x) => ask(`Restore the backup of ${when(x.at)}`, [{ key: "confirm", label: `This replaces everything in the Desk with that day's data. A safety backup of today's data is taken first. Type ${x.id} to go ahead`, required: true }],
      async (v) => { const r = await api("POST", "backups/restore", { id: x.id, confirm: (v.confirm || "").trim() }); toast(`Restored. Today's data was kept as backup ${r.safety_backup}.`); }, { save: "Restore" });
    return [head("Backups", !b.off && btn("Check a restore now", act(async () => { const r = await api("POST", "backups/drill", {}); toast(`Restore check passed (${r.rows} rows).`); }), "ghost"),
        !b.off && btn("Back up now", act(async () => { const r = await api("POST", "backups/now", {}); toast(`Backed up: ${r.rows} rows, ${mb(r.bytes)}.`); }))),
      b.stale ? note(`Warning: the newest good backup is ${b.stale_hours == null ? "missing" : `${b.stale_hours} hours old`} (more than 30). Try "Back up now" and read the log below for the reason.`) : null,
      b.off ? note(b.off) : note("Every day the whole Desk (records, history and stored files) is copied, encrypted, to separate storage. Kept: every day for 35 days, then one a month for a year. Once a week a copy is restored into an empty Desk and checked."),
      tiles([{ label: "Last backup", value: b.last ? when(b.last.at) : "none yet", hint: b.last ? `${b.last.rows} rows, ${mb(b.last.bytes)}` : "the first one runs within the hour", tone: age == null || age > 30 ? "late" : "" },
        { label: "Last restore check", value: b.last_drill ? when(b.last_drill.at) : "none yet", hint: b.last_drill ? (b.last_drill.ok ? "passed" : "FAILED: " + (b.last_drill.note || "")) : "weekly", tone: b.last_drill && !b.last_drill.ok ? "late" : "" },
        { label: "Backups kept", value: String(b.list.length) }]),
      section("Backups", list(b.list, (x) => row(when(x.at), [tag(x.kind || "?", x.kind === "before-restore" ? "gold" : ""), x.error || `${x.rows} rows · ${mb(x.bytes)} · ${x.id}`], !x.error && btn("Restore", () => restore(x), "no small")), "No backups yet. The first one is made within an hour of switching backups on.")),
      section("Log", list(b.log, (l) => row(`${l.kind} · ${l.ok ? "done" : "failed"}`, [!l.ok && tag("failed", "late"), [when(l.at), l.ref, l.by_user ? person(l.by_user) : "", l.note].filter(Boolean).join(" · ")]), "Nothing yet."))];
  },
  Import: (ctx) => importTab(ctx),
  History: async () => {
    const { events } = await api("GET", "events?limit=300");
    return [head("History", can("owner") && btn("Download backup", async () => { const d = await api("GET", "export"); const a = $("a", { href: URL.createObjectURL(new Blob([JSON.stringify(d)], { type: "application/json" })), download: `desk-backup-${d.exported_at.slice(0, 10)}.json` }); a.click(); }, "ghost")),
      list(events, (e) => row(`${e.action} · ${e.resource}${e.record_id ? " #" + e.record_id : ""}`, [e.entity && etag(e.entity), `${e.actor} · ${when(e.at)}`, (e.after || e.before) ? ` · ${(e.after || e.before).title || (e.after || e.before).name || ""}` : ""]), "Nothing has happened yet.")];
  },
} };
