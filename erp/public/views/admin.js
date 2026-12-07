// Admin: who may sign in and what they can see, entity settings, and the full history.
import { $, api, state, head, list, row, etag, tag, when, btn, ask, act, can, note, label, ENTITY, section, toast } from "/ui.js";

export default { id: "admin", label: "Admin", group: "System", tabs: {
  Team: async () => {
    const o = can("owner"), areas = state.me.all_areas;
    const ents = (v) => v.entities === "both" ? ["shortlist", "atc"] : [v.entities];
    const areaFields = (u) => areas.map((a) => ({ key: "area_" + a, label: label(a), type: "checkbox", value: u ? u.areas.includes(a) : ["sales", "clients", "marketing"].includes(a) }));
    const pickAreas = (v) => areas.filter((a) => v["area_" + a]);
    const add = (agent) => ask(agent ? "New outside agent (gets its own key)" : "New person who may sign in", [{ key: "name", label: "Name", required: true }, ...(agent ? [] : [{ key: "email", label: "Email they sign in with", type: "email", required: true },
        { key: "role", label: "Role", options: ["staff", "manager", "owner", "readonly"] }]), { key: "department", label: "Department", options: ["", "Business development", "Operations", "Marketing", "Accounts", "HR", "Management"] },
        { key: "entities", label: "Works on", options: [{ value: "both", label: "Both" }, { value: "shortlist", label: "Shortlist" }, { value: "atc", label: "Africa Trade Connect" }] }, ...areaFields()],
      async (v) => { const r = await api("POST", "users", { name: v.name, email: v.email, department: v.department, role: agent ? "agent" : v.role, entities: ents(v), areas: pickAreas(v) }); if (r.token) prompt("This agent's key is shown once. Store it as a secret, never in chat or code:", r.token); });
    const people = state.people;
    return [head("Who may sign in", o && btn("New agent key", () => add(true), "ghost"), o && btn("New person", () => add(false))),
      note("Owners see everything. Everyone else sees the shared parts (contacts, tasks, expiries, inbox) plus the areas ticked for them. Accounts, HR and the Vault are off unless ticked."),
      list(people, (p) => row(p.name, [tag(p.house ? "built-in agent" : p.role, p.role === "owner" ? "gold" : ""), !p.active && tag("switched off", "late"), [p.email, p.department, p.entities.map((e) => ENTITY[e]).join(" + "), p.role !== "owner" && "sees: " + (p.areas.map(label).join(", ") || "shared parts only")].filter(Boolean).join(" · ")],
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
  History: async () => {
    const { events } = await api("GET", "events?limit=300");
    return [head("History", can("owner") && btn("Download backup", async () => { const d = await api("GET", "export"); const a = $("a", { href: URL.createObjectURL(new Blob([JSON.stringify(d)], { type: "application/json" })), download: `desk-backup-${d.exported_at.slice(0, 10)}.json` }); a.click(); }, "ghost")),
      list(events, (e) => row(`${e.action} · ${e.resource}${e.record_id ? " #" + e.record_id : ""}`, [e.entity && etag(e.entity), `${e.actor} · ${when(e.at)}`, (e.after || e.before) ? ` · ${(e.after || e.before).title || (e.after || e.before).name || ""}` : ""]), "Nothing has happened yet.")];
  },
} };
