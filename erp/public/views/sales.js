// Business development: the sales pipelines, and the people and companies behind them.
import { $, api, state, scoped, head, list, row, etag, tag, day, when, btn, ask, act, writer, entityField, peopleOptions, person, note, label, facts, board, cardBtn, setParams, money, fileLink, today } from "/ui.js";

/** A pipeline screen (board + one record's sheet), reused by other departments: pipelineView({ area, title }). */
export function pipelineView({ area = "sales", title = "Pipeline" } = {}) {
  return async ({ params }) => {
    const { pipelines: all } = await api("GET", "pipelines");
    const pipelines = all.filter((p) => p.area === area && (!state.entity || p.entity === state.entity));
    if (!pipelines.length) return [head(title), note("No pipeline here for the entity you have chosen.")];
    const p = pipelines.find((x) => x.id === (params.pipeline || localStorage["pipeline." + area])) || pipelines[0], w = writer(), t = today();
    const pick = $("select", { ariaLabel: "Pipeline", onchange: (e) => { localStorage["pipeline." + area] = e.target.value; setParams({ pipeline: e.target.value, deal: "" }); } }, ...pipelines.map((x) => $("option", { value: x.id, textContent: x.name, selected: x.id === p.id })));
    const coreFields = (d = {}) => [{ key: "title", label: "Who / what (company or person)", required: true, value: d.title }, { key: "value", label: "Expected fee", type: "number", value: d.value }, { key: "next_action", label: "Next step", value: d.next_action },
      { key: "next_date", label: "Next step date", type: "date", value: d.next_date }, { key: "owner_id", label: "Owner", options: peopleOptions(), value: String(d.owner_id ?? "") },
      { key: "source", label: "Source (instagram, website, referral…)", value: d.source }, { key: "notes", label: "Notes", type: "textarea", value: d.notes }];
    const clean = (v) => ({ ...v, owner_id: v.owner_id ? +v.owner_id : "" });

    if (params.deal) { // one record's sheet
      let got; try { got = await api("GET", `deals/${params.deal}`); } catch { setParams({ deal: "" }); return [note("That record is not there any more.")]; }
      const d = got.deal, dp = all.find((x) => x.id === d.pipeline) || p;
      const move = $("select", { ariaLabel: "Stage" }, ...dp.all_stages.map((st) => $("option", { value: st, textContent: st, selected: st === d.stage })));
      const doMove = () => { const stage = move.value; if (stage === d.stage) return;
        if ((dp.reason_for || []).includes(stage)) ask(`${stage}: why?`, [{ key: "lost_reason", label: "Reason", type: "textarea" }], (v) => api("POST", `deals/${d.id}/move`, { stage, ...v }));
        else act(() => api("POST", `deals/${d.id}/move`, { stage }))(); };
      return [head(d.title, btn("← Back", () => setParams({ deal: "" }), "ghost")),
        $("p", { className: "m" }, etag(d.entity), tag(d.stage, "navy"), d.next_date && !d.closed_at && d.next_date < t && tag("overdue", "late"), d.ref),
        w && $("div", { className: "bar", style: "justify-content:start" }, move, btn("Move", doMove), btn("Edit", () => ask("Edit", coreFields(d), (v) => api("PATCH", `deals/${d.id}`, clean(v))), "ghost"),
          btn("Details", () => ask(dp.name + " details", dp.fields.map((k) => ({ key: k, label: label(k), value: d.data[k] })), (v) => api("PATCH", `deals/${d.id}`, { data: v })), "ghost"),
          btn("Add note", () => ask("Add to the record", [{ key: "kind", label: "Kind", options: ["note", "call", "message", "meeting", "email"] }, { key: "text", label: "What happened", type: "textarea" }], (v) => api("POST", `deals/${d.id}/activities`, v)))),
        facts([["Next step", [d.next_action, d.next_date && day(d.next_date)].filter(Boolean).join(" · ")], ["Expected fee", d.value != null && money(d.value, d.currency || "AED")], ["Owner", person(d.owner_id)],
          ["Source", [d.source, d.reel_id, d.pillar].filter(Boolean).join(" · ")], ["Reason", d.lost_reason], ...dp.fields.map((k) => [label(k), d.data[k]]), ["Notes", d.notes]]),
        got.tasks?.length ? $("h3", { textContent: "Steps and tasks" }) : null,
        got.tasks?.length ? list(got.tasks, (x) => row(x.title, [x.status !== "open" && tag(x.status, "green"), x.status === "open" && x.due && x.due < t && tag("overdue", "late"), [x.due && day(x.due), person(x.owner_id), x.role].filter(Boolean).join(" · ")],
          w && x.status === "open" && [btn("Done", act(() => api("PATCH", `tasks/${x.id}`, { status: "done" })), "small")]), "") : null,
        got.files?.length ? $("h3", { textContent: "Documents" }) : null, got.files?.length ? list(got.files, (f) => row(fileLink(f), [f.kind && label(f.kind), f.expires && "expires " + day(f.expires)].filter(Boolean).join(" · ")), "") : null,
        $("h3", { textContent: "Record" }),
        list(got.activities, (a) => row(a.text || a.kind, `${a.kind} · ${a.actor} · ${when(a.at)}`), "")];
    }

    const { deals } = await api("GET", `deals?pipeline=${encodeURIComponent(p.id)}`);
    const open = deals.filter((d) => !d.closed_at), shut = deals.filter((d) => d.closed_at);
    const card = (d) => cardBtn(d.title, [d.next_date && !d.closed_at && d.next_date < t && tag("overdue", "late"), [d.value != null && money(d.value, d.currency || "AED"), d.next_action, d.next_date && day(d.next_date)].filter(Boolean).join(" · ") || (d.closed_at ? d.stage : "No next step")], () => setParams({ deal: d.id }));
    return [head(title, pick, w && btn("New", () => ask("New in " + p.name, coreFields(), (v) => api("POST", "deals", { ...clean(v), pipeline: p.id })))),
      board([...p.stages.filter((st) => !p.closed.includes(st)).map((st) => ({ title: st, items: open.filter((d) => d.stage === st) })), { title: "Closed", cls: "shut", items: shut.slice(0, 30) }], card)];
  };
}

export const contactsTab = async () => {
  const [{ contacts }, { companies }] = await Promise.all([api("GET", scoped("contacts")), api("GET", scoped("companies"))]);
  const fields = (c = {}) => [...(c.id ? [] : entityField()), { key: "name", label: "Name", required: true, value: c.name },
    { key: "company_id", label: "Company", options: [{ value: "", label: "None" }, ...companies.map((x) => ({ value: String(x.id), label: x.name }))], value: String(c.company_id ?? "") },
    { key: "role", label: "Role", value: c.role }, { key: "email", label: "Email", type: "email", value: c.email }, { key: "phone", label: "Phone / WhatsApp", value: c.phone },
    { key: "country", label: "Country", value: c.country }, { key: "source", label: "How they found us", value: c.source }, { key: "notes", label: "Notes", type: "textarea", value: c.notes }];
  const clean = (v) => ({ ...v, company_id: v.company_id ? +v.company_id : "" }), w = writer();
  return [head("People and companies", w && btn("New company", () => ask("New company", [...entityField(), { key: "name", label: "Name", required: true }, { key: "country", label: "Country" }, { key: "sector", label: "Sector" }, { key: "website", label: "Website" }], (v) => api("POST", "companies", v)), "ghost"),
      w && btn("New person", () => ask("New person", fields(), (v) => api("POST", "contacts", clean(v))))),
    list(contacts, (c) => row(c.name, [etag(c.entity), [c.role, companies.find((x) => x.id === c.company_id)?.name, c.email, c.phone, c.country].filter(Boolean).join(" · ")],
      w && [btn("Edit", () => ask("Edit person", fields(c), (v) => api("PATCH", `contacts/${c.id}`, clean(v))), "ghost small")]), "No people yet.")];
};

export default { id: "sales", label: "Sales", group: "Departments", area: "sales", tabs: { Pipeline: pipelineView({ area: "sales", title: "Sales pipeline" }), Contacts: contactsTab } };
