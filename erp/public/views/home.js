// Home: the numbers that matter today, what is due, and what the Desk did by itself.
import { $, dubaiDay, dubaiHour, api, state, scoped, head, tiles, section, split, list, row, etag, tag, day, when, btn, ask, act, writer, entityField, peopleOptions, person, note, toast } from "/ui.js";

const taskFields = (t = {}) => [...(t.id ? [] : entityField()), { key: "title", label: "What needs doing", required: true, value: t.title }, { key: "due", label: "Due", type: "date", value: t.due },
  { key: "owner_id", label: "Who", options: peopleOptions(), value: String(t.owner_id ?? "") }, { key: "notes", label: "Notes", type: "textarea", value: t.notes }];
const cleanTask = (v) => ({ ...v, owner_id: v.owner_id ? +v.owner_id : "" });

/** One question from the Desk, with its answers as buttons. */
export function questionCard(q, after) {
  const box = $("div", { className: "panel question" });
  const draw = (x) => box.replaceChildren($("b", { textContent: x.title }), x.body ? $("p", { className: "note", textContent: x.body }) : "",
    x.status === "open" ? $("div", { className: "a" }, ...x.options.map((o) => btn(o.label, async () => { try { const r = await api("POST", `questions/${x.id}/answer`, { option: o.i }); draw(r.question); if (r.next) box.after(questionCard(r.next, after)); after?.(); } catch (e) { toast(e.message, "bad"); } }, o.label.startsWith("Leave it") ? "ghost small" : "small")))
      : $("p", {}, tag(x.status === "answered" ? `Answered: ${x.answer?.label || ""}` : "Dismissed", x.status === "answered" ? "green" : ""), " ", x.result?.summary || "", ...(x.result?.links || []).map((l) => [" ", $("a", { href: l.go, textContent: l.label })])));
  draw(q); return box;
}

export default { id: "home", label: "Home", tabs: {
  Overview: async () => {
    const [d, due] = await Promise.all([api("GET", scoped("dashboard")), api("GET", scoped("due?days=14"))]);
    const late = (x) => x < due.today && tag("overdue", "late");
    const agenda = [...due.tasks.map((t) => ({ ...t, when: t.due, what: "task" })), ...due.dated_items.map((i) => ({ ...i, when: i.expires, what: i.kind })),
      ...due.deals.map((x) => ({ ...x, title: `${x.title}: ${x.next_action || "next step"}`, when: x.next_date, what: x.ref }))].sort((a, b) => a.when.localeCompare(b.when));
    return [head(`Good ${dubaiHour() < 12 ? "morning" : dubaiHour() < 17 ? "afternoon" : "evening"}, ${state.me.user.name.split(" ")[0]}`),
      tiles(d.tiles),
      ...d.sections.filter((s) => s.tiles.length).flatMap((s) => [$("h3", { textContent: s.label }), tiles(s.tiles)]),
      split(section("Next 14 days", list(agenda.slice(0, 14), (x) => row(x.title, [etag(x.entity), late(x.when), `${x.what} · ${day(x.when)}`]), "Nothing due in the next two weeks.")),
        section("Latest from the Desk and its agents", list(d.feed, (p) => row(p.title, [etag(p.entity), tag(p.status === "auto" ? "done automatically" : p.status, p.status === "auto" ? "green" : p.status === "pending" ? "gold" : ""), `${p.by_name} · ${when(p.decided_at || p.created_at)}`]),
          "Nothing yet. Drop a document in the Inbox, or wait for the daily round.")))];
  },
  Questions: async () => {
    const [{ questions, total }, done] = await Promise.all([api("GET", scoped("questions")), api("GET", scoped("questions?status=answered"))]);
    return [head("Questions for you"), total > questions.length && note(`Showing the newest ${questions.length} of ${total} open questions.`), note("When the Desk is not sure (whose passport, which client, which invoice), it asks here instead of guessing. One tap answers it and finishes the filing."),
      questions.length ? $("div", {}, ...questions.map((q) => questionCard(q))) : note("Nothing to answer. Questions appear here when a document matches more than one person, client or invoice."),
      done.questions.length > 0 && section("Answered lately", list(done.questions.slice(0, 15), (q) => row(q.title, [`${q.answer?.label || ""} · ${when(q.answered_at)}`, q.result?.summary || ""].filter(Boolean)), ""))];
  },
  Due: async () => {
    const d = await api("GET", scoped("due?days=90"));
    const late = (x) => x < d.today && tag("overdue", "late");
    return [head("Next 90 days"),
      list([...d.tasks.map((t) => ({ ...t, when: t.due, what: "task" })), ...d.dated_items.map((i) => ({ ...i, when: i.expires, what: i.kind })),
        ...d.deals.map((x) => ({ ...x, title: `${x.title}: ${x.next_action || "next step"}`, when: x.next_date, what: x.ref }))].sort((a, b) => a.when.localeCompare(b.when)),
        (x) => row(x.title, [etag(x.entity), late(x.when), `${x.what} · ${day(x.when)}`]), "Nothing due or expiring in the next 90 days."),
      d.no_next_step > 0 && note(`${d.no_next_step} open pipeline record(s) have no next step date.`)];
  },
  Tasks: async () => {
    const { tasks } = await api("GET", scoped("tasks?status=open"));
    const todayIso = dubaiDay();
    return [head("Open tasks", writer() && btn("New task", () => ask("New task", taskFields(), (v) => api("POST", "tasks", cleanTask(v))))),
      list(tasks, (t) => row(t.title, [etag(t.entity), t.due && t.due < todayIso && tag("overdue", "late"), [t.due && "due " + day(t.due), person(t.owner_id), t.role, t.notes].filter(Boolean).join(" · ")],
        writer() && [btn("Done", act(() => api("PATCH", `tasks/${t.id}`, { status: "done" })), "small"), btn("Edit", () => ask("Edit task", taskFields(t), (v) => api("PATCH", `tasks/${t.id}`, cleanTask(v))), "ghost small")]), "No open tasks.")];
  },
  Expiries: async () => {
    const { ["dated-items"]: items } = await api("GET", scoped("dated-items?status=active"));
    const fields = (i = {}) => [...(i.id ? [] : entityField()), { key: "kind", label: "Kind", options: ["licence", "visa", "emirates-id", "passport", "tenancy", "tax-filing", "contract", "insurance", "other"], value: i.kind },
      { key: "title", label: "What", required: true, value: i.title }, { key: "expires", label: "Expires", type: "date", required: true, value: i.expires },
      { key: "authority", label: "Authority", value: i.authority }, { key: "reference", label: "Reference", value: i.reference }, { key: "notes", label: "Notes", type: "textarea", value: i.notes }];
    const todayIso = dubaiDay();
    return [head("Things that expire", writer() && btn("Add", () => ask("Add an expiry", fields(), (v) => api("POST", "dated-items", v)))),
      list(items, (i) => row(i.title, [etag(i.entity), i.expires < todayIso && tag("expired", "late"), [i.kind, day(i.expires), i.authority, i.reference].filter(Boolean).join(" · ")],
        writer() && [btn("Renewed", act(() => api("PATCH", `dated-items/${i.id}`, { status: "renewed" })), "small"), btn("Edit", () => ask("Edit", fields(i), (v) => api("PATCH", `dated-items/${i.id}`, v)), "ghost small")]),
        "Nothing recorded yet: licences, visas, filings and contracts go here. Documents dropped in the Inbox add their dates by themselves.")];
  },
} };
