// The Desk: a plain screen over the API. All text is written with textContent, never as HTML.
const $ = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null && k !== false)); return e; };
const main = document.getElementById("main"), nav = document.getElementById("nav"), dlg = document.getElementById("dlg"), form = document.getElementById("form");
let me, people = [];

async function api(method, path, body) {
  const r = await fetch("/api/" + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({ error: "The server sent something unreadable." }));
  if (!r.ok) throw new Error(d.error || "Something went wrong.");
  return d;
}
const tag = (text, cls = "") => $("span", { className: "tag " + cls, textContent: text });
const day = (iso) => iso ? new Date(iso.length > 10 ? iso : iso + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
const btn = (text, fn, cls = "") => $("button", { className: "b " + cls, type: "button", textContent: text, onclick: fn });
const can = (...roles) => roles.includes(me.user.role);
const act = (fn) => async () => { try { await fn(); await show(); } catch (e) { alert(e.message); } };

/** Ask for a few fields in a dialog. fields: [{ key, label, type, options, required, value }] */
function ask(title, fields, submit) {
  form.replaceChildren($("h2", { textContent: title }));
  for (const f of fields) {
    const input = f.options ? $("select", { name: f.key }, ...f.options.map((o) => $("option", { value: o.value ?? o, textContent: o.label ?? o, selected: (o.value ?? o) === f.value })))
      : f.type === "textarea" ? $("textarea", { name: f.key, rows: 4, value: f.value ?? "" })
      : $("input", { name: f.key, type: f.type || "text", value: f.value ?? "", required: !!f.required });
    form.append($("label", {}, f.label, input));
  }
  const err = $("p", { className: "err" });
  form.append(err, $("div", { className: "a" }, btn("Cancel", () => dlg.close(), "ghost"), $("button", { className: "b", textContent: "Save" })));
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    try { await submit(Object.fromEntries(new FormData(form))); dlg.close(); await show(); } catch (e) { err.textContent = e.message; }
  };
  dlg.showModal();
}
const entityField = () => me.entities.length > 1 ? [{ key: "entity", label: "Entity", options: me.entities.map((e) => ({ value: e, label: e === "atc" ? "Africa Trade Connect" : "Shortlist" })) }] : [];
const list = (items, row, empty) => items.length ? $("ul", { className: "rows" }, ...items.map(row)) : $("p", { className: "note", textContent: empty });
const head = (title, ...actions) => $("div", { className: "bar" }, $("h2", { textContent: title }), $("div", { className: "a", style: "display:flex;gap:8px" }, ...actions));

const VIEWS = {
  Approvals: async () => {
    const { proposals } = await api("GET", "proposals?status=pending");
    return [head("Waiting for a decision"),
      list(proposals, (p) => $("li", {},
        $("div", {}, $("div", { className: "t", textContent: p.title }), $("div", { className: "m" }, tag(p.entity, p.entity), `${p.kind} · from ${p.proposed_by_name} (${p.proposed_by_role}) · ${day(p.created_at)}`)),
        $("div", { className: "a" }, can("owner", "manager") && p.proposed_by !== me.user.id && btn("Approve", act(() => api("POST", `proposals/${p.id}/approve`, {}))),
          can("owner", "manager") && p.proposed_by !== me.user.id && btn("Reject", () => ask("Reject: why?", [{ key: "note", label: "Reason", type: "textarea" }], (v) => api("POST", `proposals/${p.id}/reject`, v)), "no")),
        (p.body || p.payload) && $("pre", { textContent: [p.body, p.payload && Object.entries(p.payload).map(([k, v]) => `${k}: ${v}`).join("\n")].filter(Boolean).join("\n\n") })),
        "Nothing is waiting. Drafts from agents and staff appear here; nothing happens until a person approves.")];
  },
  Due: async () => {
    const d = await api("GET", "due?days=90");
    const late = (x) => x < d.today && tag("overdue", "late");
    return [head("Next 90 days"),
      list([...d.tasks.map((t) => ({ ...t, when: t.due, what: "task" })), ...d.dated_items.map((i) => ({ ...i, when: i.expires, what: i.kind }))].sort((a, b) => a.when.localeCompare(b.when)),
        (x) => $("li", {}, $("div", {}, $("div", { className: "t", textContent: x.title }), $("div", { className: "m" }, tag(x.entity, x.entity), late(x.when), `${x.what} · ${day(x.when)}`))),
        "Nothing due or expiring in the next 90 days.")];
  },
  Tasks: async () => {
    const { tasks } = await api("GET", "tasks?status=open");
    const fields = (t = {}) => [...(t.id ? [] : entityField()), { key: "title", label: "What needs doing", required: true, value: t.title }, { key: "due", label: "Due", type: "date", value: t.due },
      { key: "owner_id", label: "Who", options: [{ value: "", label: "Nobody yet" }, ...people.filter((p) => p.role !== "agent" && p.active).map((p) => ({ value: String(p.id), label: p.name }))], value: String(t.owner_id ?? "") },
      { key: "notes", label: "Notes", type: "textarea", value: t.notes }];
    const clean = (v) => ({ ...v, owner_id: v.owner_id ? +v.owner_id : "" });
    return [head("Open tasks", can("owner", "manager", "staff") && btn("New task", () => ask("New task", fields(), (v) => api("POST", "tasks", clean(v))))),
      list(tasks, (t) => $("li", {},
        $("div", {}, $("div", { className: "t", textContent: t.title }), $("div", { className: "m" }, tag(t.entity, t.entity), [t.due && "due " + day(t.due), people.find((p) => p.id === t.owner_id)?.name, t.notes].filter(Boolean).join(" · "))),
        can("owner", "manager", "staff") && $("div", { className: "a" }, btn("Done", act(() => api("PATCH", `tasks/${t.id}`, { status: "done" }))), btn("Edit", () => ask("Edit task", fields(t), (v) => api("PATCH", `tasks/${t.id}`, clean(v))), "ghost"))),
        "No open tasks.")];
  },
  Expiries: async () => {
    const { ["dated-items"]: items } = await api("GET", "dated-items?status=active");
    const fields = (i = {}) => [...(i.id ? [] : entityField()), { key: "kind", label: "Kind", options: ["licence", "visa", "emirates-id", "tenancy", "tax-filing", "contract", "other"], value: i.kind },
      { key: "title", label: "What", required: true, value: i.title }, { key: "expires", label: "Expires", type: "date", required: true, value: i.expires },
      { key: "authority", label: "Authority", value: i.authority }, { key: "reference", label: "Reference", value: i.reference }, { key: "notes", label: "Notes", type: "textarea", value: i.notes }];
    return [head("Things that expire", can("owner", "manager", "staff") && btn("Add", () => ask("Add an expiry", fields(), (v) => api("POST", "dated-items", v)))),
      list(items, (i) => $("li", {},
        $("div", {}, $("div", { className: "t", textContent: i.title }), $("div", { className: "m" }, tag(i.entity, i.entity), [i.kind, day(i.expires), i.authority, i.reference].filter(Boolean).join(" · "))),
        can("owner", "manager", "staff") && $("div", { className: "a" }, btn("Renewed", act(() => api("PATCH", `dated-items/${i.id}`, { status: "renewed" }))), btn("Edit", () => ask("Edit", fields(i), (v) => api("PATCH", `dated-items/${i.id}`, v)), "ghost"))),
        "Nothing recorded yet: licences, visas, filings and contracts go here.")];
  },
  Contacts: async () => {
    const [{ contacts }, { companies }] = await Promise.all([api("GET", "contacts"), api("GET", "companies")]);
    const fields = (c = {}) => [...(c.id ? [] : entityField()), { key: "name", label: "Name", required: true, value: c.name },
      { key: "company_id", label: "Company", options: [{ value: "", label: "None" }, ...companies.map((x) => ({ value: String(x.id), label: x.name }))], value: String(c.company_id ?? "") },
      { key: "role", label: "Role", value: c.role }, { key: "email", label: "Email", type: "email", value: c.email }, { key: "phone", label: "Phone / WhatsApp", value: c.phone },
      { key: "country", label: "Country", value: c.country }, { key: "source", label: "How they found us", value: c.source }, { key: "notes", label: "Notes", type: "textarea", value: c.notes }];
    const clean = (v) => ({ ...v, company_id: v.company_id ? +v.company_id : "" });
    const w = can("owner", "manager", "staff");
    return [head("People and companies", w && btn("New company", () => ask("New company", [...entityField(), { key: "name", label: "Name", required: true }, { key: "country", label: "Country" }, { key: "sector", label: "Sector" }, { key: "website", label: "Website" }], (v) => api("POST", "companies", v)), "ghost"),
        w && btn("New person", () => ask("New person", fields(), (v) => api("POST", "contacts", clean(v))))),
      list(contacts, (c) => $("li", {},
        $("div", {}, $("div", { className: "t", textContent: c.name }), $("div", { className: "m" }, tag(c.entity, c.entity), [c.role, companies.find((x) => x.id === c.company_id)?.name, c.email, c.phone, c.country].filter(Boolean).join(" · "))),
        w && $("div", { className: "a" }, btn("Edit", () => ask("Edit person", fields(c), (v) => api("PATCH", `contacts/${c.id}`, clean(v))), "ghost"))),
        "No people yet.")];
  },
  Team: async () => {
    const o = can("owner");
    const ents = (v) => v.entities === "both" ? ["shortlist", "atc"] : [v.entities];
    const add = (agent) => ask(agent ? "New agent" : "New person who may sign in", [{ key: "name", label: "Name", required: true }, ...(agent ? [] : [{ key: "email", label: "Email they sign in with", type: "email", required: true },
        { key: "role", label: "Role", options: ["staff", "manager", "owner", "readonly"] }]), { key: "department", label: "Department", options: ["", "Business development", "Operations", "Marketing", "Accounts and HR"] },
        { key: "entities", label: "Works on", options: [{ value: "both", label: "Both" }, { value: "shortlist", label: "Shortlist" }, { value: "atc", label: "Africa Trade Connect" }] }],
      async (v) => { const r = await api("POST", "users", { ...v, role: agent ? "agent" : v.role, entities: ents(v) }); if (r.token) prompt("This agent's key is shown once. Store it as a secret, never in chat or code:", r.token); });
    return [head("Who may sign in", o && btn("New agent", () => add(true), "ghost"), o && btn("New person", () => add(false))),
      list(people, (p) => $("li", {},
        $("div", {}, $("div", { className: "t", textContent: p.name }), $("div", { className: "m" }, tag(p.role), !p.active && tag("switched off", "late"), [p.email, p.department, p.entities.join(" + ")].filter(Boolean).join(" · "))),
        o && p.id !== me.user.id && $("div", { className: "a" }, btn(p.active ? "Switch off" : "Switch on", act(() => api("PATCH", `users/${p.id}`, { active: !p.active })), p.active ? "no" : "ghost"))), "")];
  },
  History: async () => {
    const { events } = await api("GET", "events?limit=200");
    return [head("History", can("owner") && btn("Download backup", async () => { const d = await api("GET", "export"); const a = $("a", { href: URL.createObjectURL(new Blob([JSON.stringify(d)], { type: "application/json" })), download: `desk-backup-${d.exported_at.slice(0, 10)}.json` }); a.click(); }, "ghost")),
      list(events, (e) => $("li", {}, $("div", {}, $("div", { className: "t", textContent: `${e.action} · ${e.resource}${e.record_id ? " #" + e.record_id : ""}` }),
        $("div", { className: "m" }, e.entity && tag(e.entity, e.entity), `${e.actor} · ${new Date(e.at).toLocaleString("en-GB")}`, (e.after || e.before) ? ` · ${(e.after || e.before).title || (e.after || e.before).name || ""}` : ""))), "Nothing has happened yet.")];
  },
};

let current = location.hash.slice(1) in VIEWS ? location.hash.slice(1) : "Approvals";
async function show() {
  nav.replaceChildren(...Object.keys(VIEWS).map((v) => { const b = $("button", { textContent: v, onclick: () => { current = v; location.hash = v; show(); } }); if (v === current) b.setAttribute("aria-current", "page"); return b; }));
  try { ({ users: people } = await api("GET", "users")); main.replaceChildren(...(await VIEWS[current]())); }
  catch (e) { main.replaceChildren($("p", { className: "err", textContent: e.message })); }
}
try {
  me = await api("GET", "me");
  document.getElementById("who").textContent = `${me.user.name} · ${me.user.role}`;
  await show();
} catch (e) { main.replaceChildren($("p", { className: "err", textContent: e.message })); }
