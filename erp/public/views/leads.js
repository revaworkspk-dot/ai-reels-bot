// Sales > Leads (owners, 28 Dec 2026): work leads fast. A triage list (filters, sort, one-tap outcomes, keys), and one lead's sheet: the
// step it is at and what comes next, one obvious action, the outcome with an explicit Save, and the lead's WhatsApp chat with a reply box.
import { $, api, state, scoped, head, tag, etag, btn, ask, act, writer, can, has, go, toast, dialog, setParams, note, section, facts, list, row,
  person, peopleOptions, day, when, today, label, fileLink, money, entityField } from "/ui.js";

const OUT_TONE = { hot: "late", follow_up: "navy", nurture: "", no_answer: "gold", not_fit: "", won: "green", lost: "" };
const SOURCE = { ad: "Meta ad", whatsapp: "WhatsApp", website: "Website", referral: "Referral", other: "Other", none: "Not recorded" };
const QUICK = [["hot", "Hot", "h"], ["follow_up", "Follow up", "f"], ["nurture", "Nurture", "n"], ["no_answer", "No answer", "a"], ["not_fit", "Not a fit", "x"]];
export const scoreTag = (q) => q && q.score != null && tag(`score ${q.score}`, q.score >= 70 ? "green" : q.score >= 40 ? "gold" : "");
const outTag = (o) => o && tag(o.label + (o.key === "no_answer" && o.attempts > 1 ? ` ×${o.attempts}` : ""), OUT_TONE[o.key] ?? "");
/** "5 min ago", "3 h ago", "2 days ago". */
export const ago = (iso) => { if (!iso) return ""; const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 6e4));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const dueTag = (due, date) => ({ overdue: tag(`late: was ${day(date)}`, "late"), today: tag("due today", "gold"), soon: tag(`due ${day(date)}`, "navy"), later: tag(`due ${day(date)}`), none: tag("no next step", "late") })[due] || null;
const sourceText = (kind, source) => kind === "ad" ? `Meta ad${/:\s*(.+)$/.exec(source || "")?.[1] ? `: ${/:\s*(.+)$/.exec(source)[1]}` : ""}` : SOURCE[kind] || source || "";
const UNSAVED = "The outcome is not saved yet. Leave without saving?";
/** Run an action that redraws the screen, asking first when the outcome has changes not saved. */
const guarded = (fn) => async (...a) => { if (state.dirty && !confirm(UNSAVED)) return; state.dirty = false; return fn(...a); };

export const leadFields = () => [...entityField(), { key: "name", label: "Name", required: true }, { key: "phone", label: "Phone / WhatsApp" }, { key: "email", label: "Email", type: "email" }, { key: "company", label: "Company" },
  { key: "service", label: "What they asked about" }, { key: "message", label: "What they said", type: "textarea" }, { key: "source", label: "Where it came from", options: ["website", "instagram", "whatsapp", "referral", "walk-in", "event", "other"] },
  { key: "consent", label: "They agreed to be contacted on WhatsApp", type: "checkbox" }];

// ---------- the stage bar: where the lead is, and what comes after ----------
/** stageBar({ stages, closed, won }, deal): every step of the pipeline with the current one marked; a closed record shows how it closed. */
export function stageBar(p, d) {
  const won = d.closed_at && d.stage === p.won, i = p.stages.indexOf(d.stage);
  const steps = p.stages.map((st, k) => $("li", { className: won || k < i ? "done" : k === i && !d.closed_at ? "now" : k === i ? "done" : "" , ariaCurrent: k === i && !d.closed_at ? "step" : undefined },
    $("span", { className: "n", textContent: won || k < i ? "✓" : String(k + 1) }), $("span", { className: "s", textContent: st })));
  if (d.closed_at && !won) steps.push($("li", { className: "lost", ariaCurrent: "step" }, $("span", { className: "n", textContent: "×" }), $("span", { className: "s", textContent: d.stage })));
  return $("ol", { className: "stagebar", ariaLabel: "Stages" }, ...steps);
}

// ---------- one lead's sheet ----------
export async function leadSheet(id, { back, backLabel = "All leads" } = {}) {
  let s; try { s = await api("GET", `sales-lead/${id}`); } catch { setParams({ deal: "" }); return [note("That lead is not there any more.")]; }
  state.dirty = false;
  const d = s.deal, w = writer(), wa = s.wa, c = s.contact, p = s.pipeline, name = c?.name && c.name !== d.title ? `${d.title} (${c.name})` : d.title;
  const outcome = outcomePanel(s), chat = chatPanel(s);
  const moveTo = (stage) => { if (stage === d.stage) return;
    if ((p.reason_for || []).includes(stage)) return ask(`${stage}: why?`, [{ key: "lost_reason", label: "Reason", type: "textarea", required: true }], (v) => api("POST", `deals/${d.id}/move`, { stage, ...v }));
    if (p.closed.includes(stage)) return act(() => api("POST", `deals/${d.id}/move`, { stage }))();
    ask(`Move to "${stage}": what happens next?`, [{ key: "next_action", label: "Next step", required: true, value: d.next_action }, { key: "next_date", label: "On", type: "date", required: true, value: d.next_date && d.next_date >= today() ? d.next_date : today() }],
      async (v) => { await api("POST", `deals/${d.id}/move`, { stage }); await api("PATCH", `deals/${d.id}`, v); }, { save: "Move" }); };
  const doPrimary = { take: guarded(act(() => api("POST", `wa-leads/${wa?.id}/take`, {}))), reply: () => chat.focus(), outcome: () => outcome.focus(), advance: guarded(() => moveTo(s.primary.stage)) }[s.primary.do];

  // now / next: the step it is at, the next step and its date, and the stage after this one
  const st = s.step, nowNext = $("div", { className: "nownext" },
    st.closed ? $("p", {}, $("b", { textContent: d.stage === p.won ? "Won" : `Closed: ${d.stage}` }), d.lost_reason && ` (${d.lost_reason})`, d.closed_at && ` on ${day(d.closed_at)}. Choose an open outcome below to reopen it.`)
      : $("p", {}, $("span", { className: "k", textContent: `Step ${st.index + 1} of ${p.stages.length}` }), $("b", { textContent: st.stage }),
        $("span", { className: "k", textContent: "Next step" }), $("b", { textContent: st.next_action || "none yet" }), dueTag(st.due, st.next_date),
        st.next_stage && [$("span", { className: "k", textContent: "Then" }), $("span", { textContent: st.next_stage })]),
    w && $("div", { className: "go" }, btn(s.primary.label, doPrimary),
      s.primary.do !== "advance" && st.next_stage && !st.closed && btn(`Move to ${st.next_stage}`, guarded(() => moveTo(st.next_stage)), "ghost")));

  const pick = $("select", { ariaLabel: "Stage", onchange: (e) => { const v = e.target.value; e.target.value = d.stage; guarded(() => moveTo(v))(); } }, ...[...p.stages, ...p.closed.filter((x) => !p.stages.includes(x))].map((x) => $("option", { value: x, textContent: x, selected: x === d.stage })));
  const coreFields = [{ key: "title", label: "Who / what (company or person)", required: true, value: d.title }, { key: "value", label: "Expected fee", type: "number", value: d.value },
    { key: "owner_id", label: "Owner", options: peopleOptions(), value: String(d.owner_id ?? "") }, { key: "source", label: "Source", value: d.source }, { key: "notes", label: "Notes", type: "textarea", value: d.notes }];
  const more = w && $("div", { className: "bar more", style: "justify-content:start" }, $("label", { className: "inline" }, "Stage ", pick),
    btn("Edit", guarded(() => ask("Edit", coreFields, (v) => api("PATCH", `deals/${d.id}`, { ...v, owner_id: v.owner_id ? +v.owner_id : "" }))), "ghost small"),
    btn("Details", guarded(() => ask(p.name + " details", p.fields.map((k) => ({ key: k, label: label(k), value: d.data[k] })), (v) => api("PATCH", `deals/${d.id}`, { data: v }))), "ghost small"),
    btn("Add note", guarded(() => ask("Add to the record", [{ key: "kind", label: "Kind", options: ["note", "call", "message", "meeting", "email"] }, { key: "text", label: "What happened", type: "textarea", required: true }], (v) => api("POST", `deals/${d.id}/activities`, v))), "ghost small"),
    has("sales") && btn("Write a message", guarded(() => go("sales", "Messages", { deal: d.id })), "ghost small"),
    state.me.ai && btn(s.score ? "Score again" : "Score with AI", act(async () => { const r = await api("POST", "sales-ai", { deal_id: d.id, job: "qualify" }); toast(r.ai ? "The AI is scoring this lead." : "Queued. It runs when the AI key is connected."); }), "ghost small"));

  const q = s.score, ad = wa?.ad;
  const about = section("About", facts([["Name", c?.name], ["Phone", c?.phone], ["Email", c?.email], ["Country", c?.country],
    ["Came from", [sourceText(s.source_kind, wa?.source || d.source), ad?.source_id && `ad ${ad.source_id}`].filter(Boolean).join(" · ")], ["Owner", person(d.owner_id) || "Nobody yet"],
    ["Lead score", q && [`${q.score} of 100${q.band ? ` (${q.band})` : ""}`, ...(q.reasons || []).map((r) => "- " + r), q.next_step && `Suggested: ${q.next_step}`].filter(Boolean).join("\n")],
    ["Expected fee", d.value != null && money(d.value, d.currency || "AED")], ...p.fields.map((k) => [label(k), d.data[k]]), ["Notes", d.notes], ["Reference", d.ref]]),
    ad?.source_url && $("p", {}, $("a", { href: ad.source_url, target: "_blank", rel: "noopener", textContent: "See the ad" })));
  const open = s.tasks.filter((x) => x.status === "open"), t = today();
  const tasks = s.tasks.length ? section(`Tasks (${open.length} open)`, list(s.tasks.slice(0, 12), (x) => row(x.title, [x.status !== "open" && tag(x.status, "green"), x.status === "open" && x.due && x.due < t && tag("late", "late"), [x.due && day(x.due), person(x.owner_id)].filter(Boolean).join(" · ")],
    w && x.status === "open" && [btn("Done", guarded(act(() => api("PATCH", `tasks/${x.id}`, { status: "done" }))), "small ghost")]), "")) : null;
  const files = s.files.length ? section("Documents", list(s.files, (f) => row(fileLink(f), [f.kind && label(f.kind), f.expires && "expires " + day(f.expires)].filter(Boolean).join(" · ")), "")) : null;
  const history = $("details", { className: "panel history" }, $("summary", { textContent: `History (${s.activities.length})` }), list(s.activities, (a) => row(a.text || a.kind, `${a.kind} · ${a.actor} · ${when(a.at)}`), ""));

  return [head(name, btn(`← ${backLabel}`, guarded(back), "ghost")),
    $("p", { className: "m leadtags" }, etag(d.entity), tag(p.name, "navy"), outTag(s.outcome), scoreTag(q), wa?.waiting && tag("waiting for a person", "late"), wa?.needs_reply && !wa.waiting && tag("they wrote last", "gold")),
    section(null, stageBar(p, d), nowNext), more,
    $("div", { className: "leadgrid" }, $("div", {}, outcome.node, about, tasks, files, history), $("div", {}, chat.node))];
}

/** The outcome: one choice, a note, the next step and date, and Save - with "unsaved" / "saved" shown all the time. */
function outcomePanel(s) {
  const d = s.deal, cur = s.outcome, w = writer(), byKey = Object.fromEntries(s.outcomes.map((o) => [o.key, o]));
  let chosen = cur?.key || "", touched = false;
  const status = $("span", { className: "savestate", ariaLive: "polite" });
  const show = (kind, text) => { status.className = "savestate " + kind; status.textContent = text; };
  const reason = $("select", { name: "reason", ariaLabel: "Why it was lost" }, $("option", { value: "", textContent: "Why was it lost?" }), ...s.lost_reasons.map((r) => $("option", { value: r, textContent: r, selected: r === cur?.reason })));
  const noteEl = $("textarea", { name: "note", rows: 2, placeholder: "What happened, in a line (optional)", ariaLabel: "Note" });
  const nextA = $("input", { type: "text", name: "next_action", placeholder: "Next step", ariaLabel: "Next step", value: d.closed_at ? "" : d.next_action || "" });
  const nextD = $("input", { type: "date", name: "next_date", min: today(), ariaLabel: "Next step date", value: !d.closed_at && d.next_date && d.next_date >= today() ? d.next_date : "" });
  const reasonRow = $("label", { className: "field" }, "Reason", reason), nextRow = $("div", { className: "nextrow" }, $("label", { className: "field" }, "Next step", nextA), $("label", { className: "field" }, "By", nextD));
  const save = btn("Save", () => submit());
  const dirty = () => { state.dirty = UNSAVED; show("dirty", "Not saved yet"); };
  const sync = () => { const o = byKey[chosen]; reasonRow.hidden = !o?.needs_reason; nextRow.hidden = !o || !!o.close; save.disabled = !o; };
  const chips = $("div", { className: "chips", role: "radiogroup", ariaLabel: "Outcome" }, ...s.outcomes.map((o) => $("label", { className: `chip o-${o.key}` },
    $("input", { type: "radio", name: "outcome", value: o.key, checked: o.key === chosen, disabled: !w, onchange: () => { chosen = o.key;
      if (!o.close && !touched) { nextA.value = chosen === "no_answer" && cur?.key === "no_answer" ? `Try again (no answer ${(cur.attempts || 0) + 1} times)` : o.next; nextD.value = new Date(Date.parse(today() + "T00:00:00Z") + (o.days || 0) * 864e5).toISOString().slice(0, 10); }
      sync(); dirty(); } }), $("span", { textContent: o.label }))));
  for (const el of [noteEl, reason]) el.addEventListener("input", dirty);
  for (const el of [nextA, nextD]) el.addEventListener("input", () => { touched = true; dirty(); });
  const submit = async () => {
    const o = byKey[chosen]; if (!o) return show("bad", "Choose an outcome first.");
    if (o.needs_reason && !reason.value) { reason.focus(); return show("bad", "Say why it was lost."); }
    if (o.key === "won" && !confirm(`Mark "${d.title}" as won? It moves to "${s.pipeline.won}".`)) return;
    save.disabled = true; show("busy", "Saving…");
    try { const r = await api("POST", `sales-lead/${d.id}/outcome`, { outcome: chosen, note: noteEl.value, reason: reason.value, ...(o.close ? {} : { next_action: nextA.value, next_date: nextD.value }) });
      state.dirty = false; toast(`Saved: ${o.label}${r.moved_to ? `. Now at "${r.moved_to}"` : ""}.`); await state.refresh(); }
    catch (e) { save.disabled = false; show("bad", e.message); }
  };
  const box = section("Outcome", $("form", { className: "outcome", onsubmit: (e) => { e.preventDefault(); submit(); },
    onkeydown: (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } } }, chips, reasonRow, noteEl, nextRow, w && $("div", { className: "saverow" }, save, status)));
  if (cur) show("saved", `Saved ${when(cur.at)} by ${cur.by}${cur.note ? `: ${cur.note}` : ""}`); else show("dirty", "No outcome yet");
  sync();
  return { node: box, focus: () => { box.scrollIntoView({ behavior: "smooth", block: "center" }); box.classList.add("flash"); setTimeout(() => box.classList.remove("flash"), 1200); (box.querySelector("input:checked") || box.querySelector("input"))?.focus(); } };
}

/** The lead's WhatsApp chat, newest at the bottom, with a reply box while WhatsApp allows one. */
function chatPanel(s) {
  const wa = s.wa, c = s.contact, w = writer();
  if (!wa) {
    const digits = String(c?.phone || "").replace(/\D/g, "");
    const box = section("WhatsApp", note(digits ? "This lead has not written to the Desk's WhatsApp number, so there is no chat here. Message them from your own WhatsApp, then save the outcome." : "No phone number on file for this lead."),
      digits && $("div", { className: "bar", style: "justify-content:start" }, $("a", { className: "b", href: `https://wa.me/${digits}`, target: "_blank", rel: "noopener", textContent: "Open WhatsApp" }),
        btn("Write from a template", guarded(() => go("sales", "Messages", { deal: s.deal.id })), "ghost")));
    return { node: box, focus: () => box.scrollIntoView({ behavior: "smooth" }) };
  }
  const who = c?.name || s.deal.title, left = wa.window_open ? Math.max(0, 24 - Math.round((Date.now() - Date.parse(wa.last_in_at)) / 36e5)) : 0;
  const bubble = (m) => $("div", { className: `msg ${m.dir === "in" ? "assistant" : "user"}${m.status === "failed" ? " bad" : ""}` },
    $("small", { textContent: `${m.dir === "in" ? who : m.by_name || "Desk (automatic)"} · ${when(m.at)}${m.status === "failed" ? ` · NOT SENT: ${m.error || ""}` : m.status === "queued" || m.status === "sending" ? " · sending" : ""}` }),
    $("div", { textContent: m.text || (m.media ? "(a file)" : "") }));
  const log = $("div", { className: "chatlog", tabIndex: 0, ariaLabel: "WhatsApp messages" }, ...wa.messages.map(bubble));
  requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
  const ta = $("textarea", { rows: 3, placeholder: `Reply to ${who} on WhatsApp`, ariaLabel: "Reply", oninput: () => { if (ta.value.trim()) state.dirty = "Your WhatsApp reply is not sent yet. Leave without sending?"; } });
  const send = async () => { const text = ta.value.trim(); if (!text) return ta.focus();
    try { await api("POST", `wa-leads/${wa.id}/reply`, { text }); state.dirty = false; toast("Sending on WhatsApp."); await state.refresh(); } catch (e) { toast(e.message, "bad"); } };
  const canReply = w && wa.window_open && !wa.opted_out;
  const box = section("WhatsApp chat",
    $("p", { className: "m" }, wa.opted_out ? tag("asked us to stop", "late") : wa.window_open ? tag(`can reply for about ${left} h`, "green") : tag("24-hour window closed", "gold"),
      wa.owner_name ? tag(`with ${wa.owner_name}`) : tag("nobody has taken it", "late"), wa.followup_at && tag(wa.followup_answer ? `follow-up answer: ${wa.followup_answer}` : "follow-up sent", "navy")),
    c?.phone && $("p", { className: "calls" }, $("a", { href: `tel:${String(c.phone).replace(/[^\d+]/g, "")}`, textContent: `Call ${c.phone}` }), " · ", $("a", { href: `https://wa.me/${String(c.phone).replace(/\D/g, "")}`, target: "_blank", rel: "noopener", textContent: "Open in my WhatsApp" })),
    log,
    canReply ? $("form", { className: "reply", onsubmit: (e) => { e.preventDefault(); send(); }, onkeydown: (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } } },
      ta, $("div", { className: "saverow" }, btn("Send", send), $("span", { className: "savestate", textContent: "Ctrl + Enter sends" }), !wa.owner_id && $("span", { className: "savestate", textContent: "Sending takes the chat." })))
      : note(wa.opted_out ? "This person asked for no more messages." : "More than 24 hours since they last wrote: WhatsApp only allows an approved template now. Call them, or use \"Follow up unanswered chats\" on the Leads list."),
    w && !wa.owner_id && btn("I'll take it", guarded(act(() => api("POST", `wa-leads/${wa.id}/take`, {}))), "ghost"));
  return { node: box, focus: () => { box.scrollIntoView({ behavior: "smooth", block: "center" }); (canReply ? ta : log).focus(); } };
}

// ---------- the triage list ----------
const VIEWS = [["all", "All open", {}], ["reply", "Waiting for a reply", { show: "reply" }], ["due", "Due or late", { show: "due" }], ["none", "Not decided", { outcome: "none" }],
  ["hot", "Hot", { outcome: "hot" }], ["follow_up", "Follow up", { outcome: "follow_up" }], ["nurture", "Nurture", { outcome: "nurture" }], ["no_answer", "No answer", { outcome: "no_answer" }],
  ["mine", "Mine", { owner: "me" }], ["closed", "Closed, 30 days", { closed: "1" }]];
const FILTERS = ["show", "outcome", "owner", "closed"];
let focusAfter = null; // the row to focus after a one-tap outcome redraws the list

export async function leadsTab({ params }) {
  if (params.deal) return leadSheet(params.deal, { back: () => setParams({ deal: "" }) });
  const q = Object.fromEntries(["show", "outcome", "source", "stage", "owner", "sort", "closed", "q"].map((k) => [k, params[k] || ""]).filter(([, v]) => v));
  const qs = new URLSearchParams(q).toString(), r = await api("GET", scoped(`sales-leads${qs ? "?" + qs : ""}`)), w = writer(), c = r.counts;
  const view = VIEWS.find(([, , f]) => FILTERS.every((k) => (f[k] || "") === (params[k] || "")))?.[0];
  const count = { all: c.all, reply: c.needs_reply, due: c.due, none: c.none, hot: c.hot, follow_up: c.follow_up, nurture: c.nurture, no_answer: c.no_answer, mine: c.mine };
  const views = $("div", { className: "views", role: "tablist", ariaLabel: "Views" }, ...VIEWS.map(([k, text, f]) => $("button", { type: "button", role: "tab", className: "view" + (k === view ? " on" : ""), ariaSelected: String(k === view),
    onclick: () => setParams({ ...Object.fromEntries(FILTERS.map((x) => [x, ""])), ...f }) }, text, !params.closed && k !== "closed" && count[k] != null && $("span", { textContent: String(count[k]) }))));
  const sel = (aria, key, options) => $("select", { ariaLabel: aria, onchange: (e) => setParams({ [key]: e.target.value }) }, ...options.map(([v, t]) => $("option", { value: v, textContent: t, selected: v === (params[key] || "") })));
  const stages = [...new Set(r.pipelines.flatMap((p) => p.stages))];
  const search = $("input", { type: "search", placeholder: "Search name, number, words", ariaLabel: "Search leads", value: params.q || "", onkeydown: (e) => { if (e.key === "Enter") setParams({ q: e.target.value.trim() }); } });
  const filters = $("div", { className: "bar filters", style: "justify-content:start" },
    sel("Source", "source", [["", "All sources"], ...Object.entries(SOURCE).filter(([k]) => r.sources.includes(k) || k === params.source)]),
    sel("Stage", "stage", [["", "All stages"], ...stages.map((s) => [s, s])]),
    sel("Sort", "sort", [["", "Newest first"], ["hot", "Hot first"], ["due", "Due first"], ["quiet", "Quiet longest"]]), search);

  const quick = (l, key) => guarded(async () => { const o = r.outcomes.find((x) => x.key === key);
    try { const res = await api("POST", `sales-lead/${l.id}/outcome`, { outcome: key }); toast(`${l.contact?.name || l.title}: ${o.label}${res.moved_to ? ` (now "${res.moved_to}")` : ""}.`); focusAfter = r.leads.indexOf(l); await state.refresh(); }
    catch (e) { toast(e.message, "bad"); } });
  const open = (l) => setParams({ deal: l.id });
  const rowFor = (l) => {
    const name = l.contact?.name && l.contact.name !== l.title ? `${l.title} · ${l.contact.name}` : l.title, last = l.wa?.last_text;
    return $("li", { className: "lead" + (l.wa?.needs_reply && !l.closed_at ? " waiting" : ""), tabIndex: 0, onclick: (e) => { if (!e.target.closest("ui5-button, button, a")) open(l); } },
      $("div", {}, $("div", { className: "t" }, $("a", { href: `#/sales/Leads?deal=${l.id}`, textContent: name, onclick: (e) => { e.preventDefault(); open(l); } }), " ", outTag(l.outcome), l.wa?.needs_reply && !l.closed_at && tag(l.wa.waiting ? "waiting for a person" : "they wrote last", "late"), scoreTag({ score: l.score })),
        $("div", { className: "m" }, etag(l.entity), [sourceText(l.source_kind, l.source), l.stage, l.closed_at ? l.lost_reason || `closed ${day(l.closed_at)}` : l.next_action && `next: ${l.next_action}`].filter(Boolean).join(" · "), " ", !l.closed_at && dueTag(l.due, l.next_date)),
        last && $("div", { className: "m last" }, `${l.wa.last_dir === "in" ? "They" : "We"}: ${last}`),
        $("div", { className: "m" }, `${ago(l.last_at)} · ${person(l.owner_id) || "nobody yet"}${l.contact?.phone ? ` · ${l.contact.phone}` : ""}`)),
      $("div", { className: "a" }, ...(w ? QUICK.filter(([k]) => k !== l.outcome?.key || k === "no_answer").map(([k, text, key]) => btn(text, quick(l, k), `ghost small q-${k}`)) : []), btn("Open", () => open(l), "ghost small")));
  };
  const rows = r.leads.length ? $("ul", { className: "rows leads", ariaLabel: "Leads. Keys: j and k move, Enter opens, h hot, f follow up, n nurture, a no answer, x not a fit" }, ...r.leads.map(rowFor)) : null;
  if (rows) rows.addEventListener("keydown", (e) => {
    if (e.target.closest("input, textarea, select") || e.ctrlKey || e.metaKey || e.altKey) return;
    const items = [...rows.children], i = items.indexOf(e.target.closest("li.lead")); if (i < 0) return;
    const k = e.key.toLowerCase(), hit = QUICK.find(([, , key]) => key === k);
    if (k === "j" || e.key === "ArrowDown") { e.preventDefault(); items[Math.min(items.length - 1, i + 1)].focus(); }
    else if (k === "k" || e.key === "ArrowUp") { e.preventDefault(); items[Math.max(0, i - 1)].focus(); }
    else if (e.key === "Enter") { e.preventDefault(); open(r.leads[i]); }
    else if (hit && w) { e.preventDefault(); quick(r.leads[i], hit[0])(); }
  });
  if (rows && focusAfter != null) { const n = Math.min(focusAfter, rows.children.length - 1); focusAfter = null; requestAnimationFrame(() => rows.children[n]?.focus()); }
  const slash = (e) => { if (e.key === "/" && !e.target.closest?.("input, textarea, select") && document.body.contains(search)) { e.preventDefault(); search.focus(); } else if (!document.body.contains(search)) removeEventListener("keydown", slash); };
  addEventListener("keydown", slash);

  const boss = can("owner", "manager");
  return [head("Leads", w && btn("Add an enquiry", () => ask("New enquiry", leadFields(), (v) => api("POST", "lead-intake", v), { save: "Add" }), "ghost"),
      boss && has("sales") && btn("Follow up unanswered chats", followUpChats, "ghost")),
    views, filters,
    rows ? [rows, $("p", { className: "keys" }, "Keys: j / k move · Enter opens · h hot · f follow up · n nurture · a no answer · x not a fit · / search", r.more ? ` · ${r.more} more: narrow the filters` : "")]
      : note(params.closed ? "No leads closed in the last 30 days." : Object.keys(q).length ? "No lead matches these filters. Choose \"All open\" to see every open lead." : "No open leads. New WhatsApp chats, website enquiries and leads added here appear in this list.")];
}

/** The follow-up template to chats that got only the automatic acknowledgement: count and estimated cost first, sent only on a confirm. */
async function followUpChats() {
  let plan; try { plan = await api("GET", scoped("wa-followup")); } catch (e) { return toast(e.message, "bad"); }
  if (!plan.count) return toast("No chats to follow up: every chat has a reply from us, is taken, was followed up already, or is still inside its 24 hours.");
  const countries = Object.entries(plan.by_country).map(([cc, n]) => `${n} on +${cc}`.replace("+other", "other numbers")).join(", ");
  dialog("Send the follow-up to unanswered chats?", [
    facts([["Chats", `${plan.count} (${countries})`], ["Template", `${plan.template} (${plan.lang}, Marketing)`], ["Estimated cost", `about US$ ${plan.cost_usd.toFixed(2)} at Meta's Marketing rates; Meta's invoice is what counts`]]),
    $("div", { className: "msg assistant tplpreview" }, $("div", { textContent: plan.body.replace("{{1}}", "{first name}") }), $("div", { className: "chips" }, ...plan.answers.map((a) => $("span", { className: "chip", textContent: a })))),
    note("Goes to people who got only the automatic acknowledgement: no reply from us, nobody took the chat, more than 24 hours since they wrote. Each person gets it once. Their answer is saved on the lead (timeline and score), and \"This month\" alerts the advisers. Send only once Meta has approved this template.")],
  async () => { const r = await api("POST", scoped("wa-followup"), { confirm: true, count: plan.count }); toast(`${r.queued} follow-up message(s) going out on WhatsApp.`); }, { save: `Send to ${plan.count}` });
}
