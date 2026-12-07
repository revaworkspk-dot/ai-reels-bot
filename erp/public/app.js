// The Desk: a plain screen over the API. All text is written with textContent, never as HTML.
const $ = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null && k !== false)); return e; };
const main = document.getElementById("main"), nav = document.getElementById("nav"), dlg = document.getElementById("dlg"), form = document.getElementById("form");
let me, people = [], openDeal = null;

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
        (p.body || p.payload) && $("pre", { textContent: [p.body, p.payload && Object.entries(p.payload).flatMap(([k, v]) => v && typeof v === "object" ? Object.entries(v).map(([k2, v2]) => `${k2.replace(/_/g, " ")}: ${v2}`) : [`${k.replace(/_/g, " ")}: ${v}`]).join("\n")].filter(Boolean).join("\n\n") })),
        "Nothing is waiting. Drafts from agents and staff appear here; nothing happens until a person approves.")];
  },
  Pipeline: async () => {
    const { pipelines } = await api("GET", "pipelines");
    if (!pipelines.length) return [head("Pipeline"), $("p", { className: "note", textContent: "No pipeline for your entities." })];
    const p = pipelines.find((x) => x.id === localStorage.pipeline) || pipelines[0];
    const label = (k) => k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
    const w = can("owner", "manager", "staff");
    const pick = $("select", { ariaLabel: "Pipeline", onchange: (e) => { localStorage.pipeline = e.target.value; openDeal = null; show(); } }, ...pipelines.map((x) => $("option", { value: x.id, textContent: x.name, selected: x.id === p.id })));
    const coreFields = (d = {}) => [{ key: "title", label: "Who / what (company or person)", required: true, value: d.title }, { key: "next_action", label: "Next step", value: d.next_action },
      { key: "next_date", label: "Next step date", type: "date", value: d.next_date },
      { key: "owner_id", label: "Owner", options: [{ value: "", label: "Nobody yet" }, ...people.filter((u) => u.role !== "agent" && u.active).map((u) => ({ value: String(u.id), label: u.name }))], value: String(d.owner_id ?? "") },
      { key: "source", label: "Source (instagram, website, referral…)", value: d.source }, { key: "notes", label: "Notes", type: "textarea", value: d.notes }];
    const clean = (v) => ({ ...v, owner_id: v.owner_id ? +v.owner_id : "" });

    if (openDeal) { // one deal's sheet
      let got; try { got = await api("GET", `deals/${openDeal}`); } catch { openDeal = null; return VIEWS.Pipeline(); }
      const d = got.deal, today = new Date().toISOString().slice(0, 10);
      const move = $("select", { ariaLabel: "Stage" }, ...p.all_stages.map((st) => $("option", { value: st, textContent: st, selected: st === d.stage })));
      const doMove = () => { const stage = move.value; if (stage === d.stage) return;
        if ((p.reason_for || []).includes(stage)) ask(`${stage}: why?`, [{ key: "lost_reason", label: "Reason", type: "textarea" }], (v) => api("POST", `deals/${d.id}/move`, { stage, ...v }));
        else act(() => api("POST", `deals/${d.id}/move`, { stage }))(); };
      const facts = [["Next step", [d.next_action, d.next_date && day(d.next_date)].filter(Boolean).join(" · ")], ["Owner", people.find((u) => u.id === d.owner_id)?.name], ["Source", [d.source, d.reel_id, d.pillar].filter(Boolean).join(" · ")],
        ["Reason", d.lost_reason], ...p.fields.map((k) => [label(k), d.data[k]]), ["Notes", d.notes]].filter(([, v]) => v);
      return [head(d.title, btn("← Back", () => { openDeal = null; show(); }, "ghost")),
        $("p", { className: "m" }, tag(d.entity, d.entity), tag(d.stage), d.next_date && !d.closed_at && d.next_date < today && tag("overdue", "late"), d.ref),
        w && $("div", { className: "bar", style: "justify-content:start" }, move, btn("Move", doMove), btn("Edit", () => ask("Edit", coreFields(d), (v) => api("PATCH", `deals/${d.id}`, clean(v))), "ghost"),
          btn("Details", () => ask(p.name + " details", p.fields.map((k) => ({ key: k, label: label(k), value: d.data[k] })), (v) => api("PATCH", `deals/${d.id}`, { data: v })), "ghost"),
          btn("Add note", () => ask("Add to the record", [{ key: "kind", label: "Kind", options: ["note", "call", "message", "meeting"] }, { key: "text", label: "What happened", type: "textarea" }], (v) => api("POST", `deals/${d.id}/activities`, v)))),
        $("dl", { className: "facts" }, ...facts.flatMap(([k, v]) => [$("dt", { textContent: k }), $("dd", { textContent: v })])),
        $("h3", { textContent: "Record" }),
        list(got.activities, (a) => $("li", {}, $("div", {}, $("div", { className: "t", textContent: a.text || a.kind }), $("div", { className: "m", textContent: `${a.kind} · ${a.actor} · ${new Date(a.at).toLocaleString("en-GB")}` }))), "")];
    }

    const { deals } = await api("GET", `deals?pipeline=${encodeURIComponent(p.id)}`);
    const today = new Date().toISOString().slice(0, 10), open = deals.filter((d) => !d.closed_at), shut = deals.filter((d) => d.closed_at);
    const card = (d) => $("button", { className: "card", type: "button", onclick: () => { openDeal = d.id; show(); } }, $("span", { className: "t", textContent: d.title }),
      $("span", { className: "m" }, d.next_date && !d.closed_at && d.next_date < today && tag("overdue", "late"), [d.next_action, d.next_date && day(d.next_date)].filter(Boolean).join(" · ") || (d.closed_at ? d.stage : "No next step")));
    return [head("Pipeline", pick, w && btn("New", () => ask("New in " + p.name, coreFields(), (v) => api("POST", "deals", { ...clean(v), pipeline: p.id })))),
      $("div", { className: "board" }, ...p.stages.filter((st) => !p.closed.includes(st)).map((st) => { const here = open.filter((d) => d.stage === st);
        return $("section", {}, $("h3", {}, st, $("span", { textContent: String(here.length) })), ...here.map(card)); }),
        $("section", { className: "shut" }, $("h3", {}, "Closed", $("span", { textContent: String(shut.length) })), ...shut.slice(0, 30).map(card)))];
  },
  Due: async () => {
    const d = await api("GET", "due?days=90");
    const late = (x) => x < d.today && tag("overdue", "late");
    return [head("Next 90 days"),
      list([...d.tasks.map((t) => ({ ...t, when: t.due, what: "task" })), ...d.dated_items.map((i) => ({ ...i, when: i.expires, what: i.kind })),
        ...d.deals.map((x) => ({ ...x, title: `${x.title}: ${x.next_action || "next step"}`, when: x.next_date, what: x.ref }))].sort((a, b) => a.when.localeCompare(b.when)),
        (x) => $("li", {}, $("div", {}, $("div", { className: "t", textContent: x.title }), $("div", { className: "m" }, tag(x.entity, x.entity), late(x.when), `${x.what} · ${day(x.when)}`))),
        "Nothing due or expiring in the next 90 days."),
      d.no_next_step > 0 && $("p", { className: "note", textContent: `${d.no_next_step} open pipeline record(s) have no next step date.` })];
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
  nav.replaceChildren(...Object.keys(VIEWS).map((v) => { const b = $("button", { textContent: v, onclick: () => { current = v; openDeal = null; location.hash = v; show(); } }); if (v === current) b.setAttribute("aria-current", "page"); return b; }));
  try { ({ users: people } = await api("GET", "users")); main.replaceChildren(...(await VIEWS[current]())); }
  catch (e) { main.replaceChildren($("p", { className: "err", textContent: e.message })); }
}
try {
  me = await api("GET", "me");
  document.getElementById("who").textContent = `${me.user.name} · ${me.user.role}`;
  if (me.test) document.querySelector("header").before($("div", { className: "testbar", textContent: "Test mode: anyone with the test link can see and change this. Sample records only, no real client details." }));
  await show();
} catch (e) { main.replaceChildren($("p", { className: "err", textContent: e.message })); }
