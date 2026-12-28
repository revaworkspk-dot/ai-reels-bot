// Sales > Leads (owners, 28 Dec 2026): work leads fast. A triage list (filters, sort, one-tap outcomes, keys), and one lead's sheet: the
// step it is at and what comes next, one obvious action, the outcome with an explicit Save, and the lead's WhatsApp chat with a reply box.
import { $, api, state, scoped, head, tag, etag, btn, ask, act, writer, can, has, go, toast, dialog, setParams, note, section, facts, list, row,
  person, peopleOptions, day, when, today, label, fileLink, money, entityField } from "/ui.js";

const OUT_TONE = { hot: "late", follow_up: "navy", nurture: "", no_answer: "gold", not_fit: "", won: "green", lost: "", junk: "" };
const SOURCE = { ad: "Meta ad", whatsapp: "WhatsApp", website: "Website", referral: "Referral", other: "Other", none: "Not recorded" };
const QUICK = [["hot", "Interested", "h"], ["follow_up", "Call again later", "f"], ["nurture", "Not now", "n"], ["no_answer", "No answer", "a"], ["not_fit", "Wants a job or visa", "x"]];
export const scoreTag = (q) => q && q.score != null && tag(`score ${q.score}`, q.score >= 70 ? "green" : q.score >= 40 ? "gold" : "");
const outTag = (o) => o && tag((o.short || o.label) + (o.key === "no_answer" && o.attempts > 1 ? ` ×${o.attempts}` : ""), OUT_TONE[o.key] ?? "");
/** "5 min ago", "3 h ago", "2 days ago". */
export const ago = (iso) => { if (!iso) return ""; const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 6e4));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const dueTag = (due, date) => ({ overdue: tag(`late: was ${day(date)}`, "late"), today: tag("due today", "gold"), soon: tag(`due ${day(date)}`, "navy"), later: tag(`due ${day(date)}`), none: tag("no next step", "late") })[due] || null;
/** One plain sentence saying what the lead needs now, for anyone on their first day. */
const statusLine = (l) => l.closed_at ? `Closed${l.lost_reason ? `: ${l.lost_reason}` : ""}, ${day(l.closed_at)}`
  : waits(l.wa, l.picked) ? (l.wa.window_open ? "Waiting for your reply" : "Waiting: call them (too late to message)") : l.due === "overdue" ? `Late: was due ${day(l.next_date)}${l.next_action ? ` (${l.next_action})` : ""}`
  : l.picked && !l.outcome ? `Intro opened by ${l.picked.by}, ${ago(l.picked.at)}: sent? Then say what happened`
  : l.due === "today" ? `Today: ${l.next_action || "call them"}` : l.next_action ? `Next: ${l.next_action}${l.next_date ? ` on ${day(l.next_date)}` : ""}` : "New: say what happened";
const statusTone = (l) => l.closed_at ? "" : waits(l.wa, l.picked) || l.due === "overdue" || l.due === "none" ? "late" : l.due === "today" ? "gold" : "";
const sourceText = (kind, source) => kind === "ad" ? `Meta ad${/:\s*(.+)$/.exec(source || "")?.[1] ? `: ${/:\s*(.+)$/.exec(source)[1]}` : ""}` : SOURCE[kind] || source || "";
const UNSAVED = "The outcome is not saved yet. Leave without saving?";
/** Run an action that redraws the screen, asking first when the outcome has changes not saved. */
const guarded = (fn) => async (...a) => { if (state.dirty && !confirm(UNSAVED)) return; state.dirty = false; return fn(...a); };

/** "Send intro on my WhatsApp": opens the person's own WhatsApp on this lead with the intro typed in, and logs that they picked the lead.
 *  A plain link, so phones open the WhatsApp app; someone else's lead asks first. The Desk sees the press, not whether they pressed Send. */
/** A link that opens the PERSONAL WhatsApp app, not WhatsApp Business (owner, 28 Dec: a phone with both opened Business).
 *  Android: an intent naming the app (com.whatsapp; falls back to wa.me if it is not installed). iPhone: whatsapp:// (the normal app).
 *  A computer: wa.me (WhatsApp Web or Desktop). */
export function waHref(digits, text = "") {
  const q = `phone=${digits}${text ? `&text=${encodeURIComponent(text)}` : ""}`, web = `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`, ua = navigator.userAgent;
  if (/Android/i.test(ua)) return `intent://send/?${q}#Intent;scheme=whatsapp;package=com.whatsapp;S.browser_fallback_url=${encodeURIComponent(web)};end`;
  if (/iPhone|iPad|iPod/i.test(ua)) return `whatsapp://send?${q}`;
  return web;
}
const waAttrs = (href) => (/^https:/.test(href) ? { href, target: "_blank", rel: "noopener" } : { href }); // an app link opens in place; a web link in a new tab

/** The standard intro (a copy of INTRO in src/modules/sales.js), shown when an owner edits it. */
export const INTRO = "Hi {first name}, thank you for getting in touch regarding business setup in the UAE. {where}Kindly answer the following so the right adviser can be assigned to you:\n\n1. What business activity do you have in mind?\n2. Mainland, free zone, or not sure yet?\n3. How many visas will you need?\n4. When would you like to start?\n5. Your email address\n\nYou can answer all of them in one message. To see how we work, visit https://shortlist.ae";
export function introLink(l, text = "Send intro on my WhatsApp", cls = "") {
  const digits = String(l.phone || "").replace(/\D/g, ""); if (!l.intro || !digits || !writer()) return null;
  return $("a", { className: "b " + cls, ...waAttrs(waHref(digits, l.intro)), textContent: text,
    onclick: (e) => { e.stopPropagation(); const other = l.owner_id && l.owner_id !== state.me.user.id;
      if (other && !confirm(`${person(l.owner_id) || "Someone"} has this lead. Take it over and send the intro from your WhatsApp?`)) return e.preventDefault();
      api("POST", `sales-lead/${l.id}/pick`, { force: !!other }).then((r) => { toast(`Logged: you picked ${l.name}${r.moved_to ? ` (now "${r.moved_to}")` : ""}. Press Send in WhatsApp.`); setTimeout(() => state.refresh(), 800); }, (err) => toast(err.message, "bad")); } });
}
const pickedText = (p) => p && `picked by ${p.by}, ${ago(p.at)}`;
/** They wrote last and nobody has answered - a pick after their last message counts as answered (the adviser wrote from their own WhatsApp). */
const waits = (wa, picked) => !!wa?.needs_reply && !(picked && wa.last_in_at && picked.at >= wa.last_in_at);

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
  const intro = introLink({ id: d.id, phone: c?.phone, intro: s.intro, owner_id: d.owner_id, name: c?.name || d.title }, s.picked ? "Send the intro again" : "Send intro on my WhatsApp");
  const outcome = outcomePanel(s), chat = chatPanel(s);
  const moveTo = (stage) => { if (stage === d.stage) return;
    if ((p.reason_for || []).includes(stage)) return ask(`${stage}: why?`, [{ key: "lost_reason", label: "Reason", type: "textarea", required: true }], (v) => api("POST", `deals/${d.id}/move`, { stage, ...v }));
    if (p.closed.includes(stage)) return act(() => api("POST", `deals/${d.id}/move`, { stage }))();
    ask(`Move to "${stage}": what happens next?`, [{ key: "next_action", label: "Next step", required: true, value: d.next_action }, { key: "next_date", label: "On", type: "date", required: true, value: d.next_date && d.next_date >= today() ? d.next_date : today() }],
      async (v) => { await api("POST", `deals/${d.id}/move`, { stage }); await api("PATCH", `deals/${d.id}`, v); }, { save: "Move" }); };
  const doPrimary = { take: guarded(act(() => api("POST", `wa-leads/${wa?.id}/take`, {}))), reply: () => chat.focus(), outcome: () => outcome.focus(), advance: guarded(() => moveTo(s.primary.stage)) }[s.primary.do];

  // now / next in one sentence, and one button: the single thing to do now
  const st = s.step, nowNext = $("div", { className: "nownext" },
    st.closed ? $("p", {}, $("b", { textContent: d.stage === p.won ? "Paid: this is a client now." : `Closed${d.lost_reason ? `: ${d.lost_reason}` : ""}.` }), " To open it again, choose an answer under \"What happened?\".")
      : $("p", {}, "Now: ", $("b", { textContent: st.stage }), " · Next: ", $("b", { textContent: st.next_action || "nothing planned yet" }), st.next_date && ` on ${day(st.next_date)}`, " ", st.due === "overdue" && tag("late", "late"), st.due === "today" && tag("today", "gold")),
    w && $("div", { className: "go" }, !s.outcome && intro ? intro : btn(s.primary.label, doPrimary)));

  const pick = $("select", { ariaLabel: "Stage", onchange: (e) => { const v = e.target.value; e.target.value = d.stage; guarded(() => moveTo(v))(); } }, ...[...p.stages, ...p.closed.filter((x) => !p.stages.includes(x))].map((x) => $("option", { value: x, textContent: x, selected: x === d.stage })));
  const coreFields = [{ key: "title", label: "Who / what (company or person)", required: true, value: d.title }, { key: "value", label: "Expected fee", type: "number", value: d.value },
    { key: "owner_id", label: "Owner", options: peopleOptions(), value: String(d.owner_id ?? "") }, { key: "source", label: "Source", value: d.source }, { key: "notes", label: "Notes", type: "textarea", value: d.notes }];
  const tools = w && $("div", { className: "bar more", style: "justify-content:start" }, $("label", { className: "inline" }, "Move to stage ", pick),
    btn("Edit", guarded(() => ask("Edit", coreFields, (v) => api("PATCH", `deals/${d.id}`, { ...v, owner_id: v.owner_id ? +v.owner_id : "" }))), "ghost small"),
    p.fields.length && btn("Details", guarded(() => ask(p.name + " details", p.fields.map((k) => ({ key: k, label: label(k), value: d.data[k] })), (v) => api("PATCH", `deals/${d.id}`, { data: v }))), "ghost small"),
    btn("Add note", guarded(() => ask("Add to the record", [{ key: "kind", label: "Kind", options: ["note", "call", "message", "meeting", "email"] }, { key: "text", label: "What happened", type: "textarea", required: true }], (v) => api("POST", `deals/${d.id}/activities`, v))), "ghost small"),
    has("sales") && btn("Write a message", guarded(() => go("sales", "Messages", { deal: d.id })), "ghost small"),
    state.me.ai && btn(s.score ? "Score again" : "Score with AI", act(async () => { const r = await api("POST", "sales-ai", { deal_id: d.id, job: "qualify" }); toast(r.ai ? "The AI is scoring this lead." : "Queued. It runs when the AI key is connected."); }), "ghost small"));

  const q = s.score, ad = wa?.ad;
  const about = section("About", facts([["Name", c?.name], ["Phone", c?.phone], ["Came from", sourceText(s.source_kind, wa?.source || d.source)], ["Owner", person(d.owner_id) || "Nobody yet"], ["Notes", d.notes]]));
  const extra = facts([["Email", c?.email], ["Country", c?.country], ["Ad", [ad?.source_id && `ad ${ad.source_id}`].filter(Boolean).join("")],
    ["Lead score", q && [`${q.score} of 100${q.band ? ` (${q.band})` : ""}`, ...(q.reasons || []).map((r) => "- " + r), q.next_step && `Suggested: ${q.next_step}`].filter(Boolean).join("\n")],
    ["Expected fee", d.value != null && money(d.value, d.currency || "AED")], ...p.fields.map((k) => [label(k), d.data[k]]), ["Pipeline", p.name], ["Reference", d.ref]]);
  const open = s.tasks.filter((x) => x.status === "open"), t = today();
  const tasks = s.tasks.length ? [$("h4", { textContent: `Tasks (${open.length} open)` }), list(s.tasks.slice(0, 12), (x) => row(x.title, [x.status !== "open" && tag(x.status, "green"), x.status === "open" && x.due && x.due < t && tag("late", "late"), [x.due && day(x.due), person(x.owner_id)].filter(Boolean).join(" · ")],
    w && x.status === "open" && [btn("Done", guarded(act(() => api("PATCH", `tasks/${x.id}`, { status: "done" }))), "small ghost")]), "")] : null;
  const files = s.files.length ? [$("h4", { textContent: "Documents" }), list(s.files, (f) => row(fileLink(f), [f.kind && label(f.kind), f.expires && "expires " + day(f.expires)].filter(Boolean).join(" · ")), "")] : null;
  const history = [$("h4", { textContent: `History (${s.activities.length})` }), list(s.activities, (a) => row(a.text || a.kind, `${a.kind} · ${a.actor} · ${when(a.at)}`), "")];
  // everything a first-day person does not need sits closed under "More"
  const more = $("details", { className: "panel history more" }, $("summary", { textContent: "More: edit, stage, tasks, history" }), tools, extra,
    ad?.source_url && $("p", {}, $("a", { href: ad.source_url, target: "_blank", rel: "noopener", textContent: "See the ad" })), tasks, files, history);

  return [head(name, btn(`← ${backLabel}`, guarded(back), "ghost")),
    $("p", { className: "m leadtags" }, etag(d.entity), outTag(s.outcome), s.picked && tag(pickedText(s.picked), "navy"), waits(wa, s.picked) && !d.closed_at && tag(wa.window_open ? "waiting for your reply" : "waiting: call them", "late")),
    section(null, stageBar(p, d), nowNext),
    $("div", { className: "leadgrid" }, $("div", {}, outcome.node, about, more), $("div", {}, chat.node))];
}

/** "What happened?": one choice, an optional line, Save. The next step is filled in for you and shown as a sentence; "Change" opens it. */
function outcomePanel(s) {
  const d = s.deal, cur = s.outcome, w = writer(), byKey = Object.fromEntries(s.outcomes.map((o) => [o.key, o]));
  let chosen = cur?.key || "", touched = false;
  const status = $("span", { className: "savestate", ariaLive: "polite" });
  const show = (kind, text) => { status.className = "savestate " + kind; status.textContent = text; };
  const reason = $("select", { name: "reason", ariaLabel: "Why (optional)" }, $("option", { value: "", textContent: "Why? (optional)" }), ...s.lost_reasons.map((r) => $("option", { value: r, textContent: r, selected: r === cur?.reason })));
  const noteEl = $("textarea", { name: "note", rows: 2, placeholder: "Anything to remember? (optional)", ariaLabel: "Note" });
  const nextA = $("input", { type: "text", name: "next_action", placeholder: "Next step", ariaLabel: "Next step", value: d.closed_at ? "" : d.next_action || "" });
  const nextD = $("input", { type: "date", name: "next_date", min: today(), ariaLabel: "Next step date", value: !d.closed_at && d.next_date && d.next_date >= today() ? d.next_date : "" });
  const reasonRow = $("label", { className: "field" }, "Why (optional)", reason), nextRow = $("div", { className: "nextrow" }, $("label", { className: "field" }, "Next step", nextA), $("label", { className: "field" }, "On", nextD));
  const nextText = $("span", {}), change = $("button", { type: "button", className: "linkish", textContent: "Change", onclick: () => { nextRow.hidden = false; nextLine.hidden = true; nextA.focus(); } });
  const nextLine = $("p", { className: "nextline" }, nextText, " ", change);
  const save = btn("Save", () => submit());
  const dirty = () => { state.dirty = UNSAVED; show("dirty", "Not saved yet: press Save"); };
  const sync = () => { const o = byKey[chosen]; reasonRow.hidden = o?.key !== "lost";
    const closing = !o || !!o.close; nextLine.hidden = closing || !nextRow.hidden; if (closing) nextRow.hidden = true;
    nextText.textContent = closing ? "" : `Next: ${nextA.value || "nothing planned"}${nextD.value ? ` on ${day(nextD.value)}` : ""}.`; save.disabled = !o; };
  const chips = $("div", { className: "chips", role: "radiogroup", ariaLabel: "What happened?" }, ...s.outcomes.map((o) => $("label", { className: `chip o-${o.key}` },
    $("input", { type: "radio", name: "outcome", value: o.key, checked: o.key === chosen, disabled: !w, onchange: () => { chosen = o.key;
      if (!o.close && !touched) { nextA.value = chosen === "no_answer" && cur?.key === "no_answer" ? `Try again (no answer ${(cur.attempts || 0) + 1} times)` : o.next; nextD.value = new Date(Date.parse(today() + "T00:00:00Z") + (o.days || 0) * 864e5).toISOString().slice(0, 10); }
      sync(); dirty(); } }), $("span", {}, $("b", { textContent: o.short || o.label }), o.hint && $("small", { textContent: o.hint })))));
  for (const el of [noteEl, reason]) el.addEventListener("input", dirty);
  for (const el of [nextA, nextD]) el.addEventListener("input", () => { touched = true; dirty(); });
  const submit = async () => {
    const o = byKey[chosen]; if (!o) return show("bad", "First choose what happened.");
    if (o.key === "won" && !confirm(`Did "${d.title}" pay? It becomes a client.`)) return;
    save.disabled = true; show("busy", "Saving…");
    try { const r = await api("POST", `sales-lead/${d.id}/outcome`, { outcome: chosen, note: noteEl.value, reason: o.key === "lost" ? reason.value : "", ...(o.close ? {} : { next_action: nextA.value, next_date: nextD.value }) });
      state.dirty = false; toast(`Saved: ${o.short || o.label}${r.moved_to ? `. Now at "${r.moved_to}"` : ""}.`); await state.refresh(); }
    catch (e) { save.disabled = false; show("bad", e.message); }
  };
  nextRow.hidden = true;
  const box = section("What happened?", $("form", { className: "outcome", onsubmit: (e) => { e.preventDefault(); submit(); },
    onkeydown: (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } } }, chips, reasonRow, nextLine, nextRow, noteEl, w && $("div", { className: "saverow" }, save, status)));
  if (cur) show("saved", `Saved: ${cur.short || cur.label}, ${when(cur.at)}, by ${cur.by}${cur.note ? `. "${cur.note}"` : ""}`); else show("dirty", "Not saved yet");
  sync();
  return { node: box, focus: () => { box.scrollIntoView({ behavior: "smooth", block: "center" }); box.classList.add("flash"); setTimeout(() => box.classList.remove("flash"), 1200); (box.querySelector("input:checked") || box.querySelector("input"))?.focus(); } };
}

/** The lead's WhatsApp chat, newest at the bottom, with a reply box while WhatsApp allows one. */
function chatPanel(s) {
  const wa = s.wa, c = s.contact, w = writer();
  if (!wa) {
    const digits = String(c?.phone || "").replace(/\D/g, "");
    const box = section("WhatsApp", note(digits ? "No chat here yet. Call them or message them from your WhatsApp, then say what happened." : "No phone number on file for this lead."),
      digits && $("div", { className: "bar", style: "justify-content:start" }, introLink({ id: s.deal.id, phone: c.phone, intro: s.intro, owner_id: s.deal.owner_id, name: c?.name || s.deal.title }, s.picked ? "Send the intro again" : "Send intro on my WhatsApp")
        || $("a", { className: "b", ...waAttrs(waHref(digits)), textContent: "Open WhatsApp" }),
));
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
    $("p", { className: "m" }, wa.opted_out ? "They asked us to stop messaging." : wa.window_open ? `You can reply here (about ${left} hours left).` : "Too late to message here: call them.",
      wa.followup_answer ? ` Follow-up answer: ${wa.followup_answer}.` : wa.followup_at ? " Follow-up sent." : ""),
    c?.phone && $("p", { className: "calls" }, $("a", { href: `tel:${String(c.phone).replace(/[^\d+]/g, "")}`, textContent: `Call ${c.phone}` }), " · ",
      introLink({ id: s.deal.id, phone: c.phone, intro: s.intro, owner_id: s.deal.owner_id, name: who }, s.picked ? "Send the intro again" : "Send intro on my WhatsApp", "ghost small")
        || $("a", { ...waAttrs(waHref(String(c.phone).replace(/\D/g, ""))), textContent: "Open in my WhatsApp" })),
    log,
    canReply ? $("form", { className: "reply", onsubmit: (e) => { e.preventDefault(); send(); }, onkeydown: (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } } },
      ta, $("div", { className: "saverow" }, btn("Send", send)))
      : null);
  return { node: box, focus: () => { box.scrollIntoView({ behavior: "smooth", block: "center" }); (canReply ? ta : log).focus(); } };
}

// ---------- the list ----------
// Four views anyone understands; the rest sits closed under "More filters".
const VIEWS = [["reply", "Reply now", { show: "reply" }], ["due", "Call today", { show: "due" }], ["all", "All open", {}], ["closed", "Closed", { closed: "1" }]];
const MORE_VIEWS = [["none", "Nothing saved yet", { outcome: "none" }], ["hot", "Interested", { outcome: "hot" }], ["follow_up", "Call again later", { outcome: "follow_up" }],
  ["nurture", "Not now", { outcome: "nurture" }], ["no_answer", "No answer", { outcome: "no_answer" }], ["mine", "Mine", { owner: "me" }]];
const FILTERS = ["show", "outcome", "owner", "closed"];
const QUICK_KEY = "desk.leads.quick";
let focusAfter = null; // the row to focus after a one-tap answer redraws the list
let filtersOpen = false; // "More filters" stays open across redraws once opened

export async function leadsTab({ params }) {
  if (params.deal) return leadSheet(params.deal, { back: () => setParams({ deal: "" }) });
  const q = Object.fromEntries(["show", "outcome", "source", "stage", "owner", "sort", "closed", "q"].map((k) => [k, params[k] || ""]).filter(([, v]) => v));
  const qs = new URLSearchParams(q).toString(), r = await api("GET", scoped(`sales-leads${qs ? "?" + qs : ""}`)), w = writer(), c = r.counts;
  const all = [...VIEWS, ...MORE_VIEWS], view = all.find(([, , f]) => FILTERS.every((k) => (f[k] || "") === (params[k] || "")))?.[0];
  const count = { all: c.all, reply: c.needs_reply, due: c.due, none: c.none, hot: c.hot, follow_up: c.follow_up, nurture: c.nurture, no_answer: c.no_answer, mine: c.mine };
  const viewBtn = ([k, text, f]) => $("button", { type: "button", role: "tab", className: "view" + (k === view ? " on" : ""), ariaSelected: String(k === view),
    onclick: () => setParams({ ...Object.fromEntries(FILTERS.map((x) => [x, ""])), ...f }) }, text, !params.closed && k !== "closed" && count[k] != null && $("span", { textContent: String(count[k]) }));
  const views = $("div", { className: "views", role: "tablist", ariaLabel: "Views" }, ...VIEWS.map(viewBtn));
  const sel = (aria, key, options) => $("select", { ariaLabel: aria, onchange: (e) => setParams({ [key]: e.target.value }) }, ...options.map(([v, t]) => $("option", { value: v, textContent: t, selected: v === (params[key] || "") })));
  const stages = [...new Set(r.pipelines.flatMap((p) => p.stages))];
  const search = $("input", { type: "search", placeholder: "Search a name or number", ariaLabel: "Search leads", value: params.q || "", onkeydown: (e) => { if (e.key === "Enter") setParams({ q: e.target.value.trim() }); } });
  let quickOn = localStorage.getItem(QUICK_KEY) === "1";
  const moreOpen = filtersOpen || MORE_VIEWS.some(([k]) => k === view) || !!(params.source || params.stage || params.sort);
  const moreFilters = $("details", { className: "morefilters", open: moreOpen, ontoggle: (e) => { filtersOpen = e.target.open; } }, $("summary", { textContent: "More filters" }),
    $("div", { className: "views" }, ...MORE_VIEWS.map(viewBtn)),
    $("div", { className: "bar filters", style: "justify-content:start" },
      sel("Source", "source", [["", "All sources"], ...Object.entries(SOURCE).filter(([k]) => r.sources.includes(k) || k === params.source)]),
      sel("Stage", "stage", [["", "All stages"], ...stages.map((s) => [s, s])]),
      sel("Sort", "sort", [["", "Newest first"], ["hot", "Interested first"], ["due", "Due first"], ["quiet", "Quiet longest"]]),
      w && btn(quickOn ? "Hide quick answers" : "Show quick answers", () => { localStorage.setItem(QUICK_KEY, quickOn ? "0" : "1"); state.refresh(); }, "ghost small")),
    $("p", { className: "keys" }, "Keys: j / k move · Enter opens · h interested · f call again later · n not now · a no answer · x wants a job or visa · / search"));

  const quick = (l, key) => guarded(async () => { const o = r.outcomes.find((x) => x.key === key);
    try { const res = await api("POST", `sales-lead/${l.id}/outcome`, { outcome: key }); toast(`${l.contact?.name || l.title}: ${o.short || o.label}${res.moved_to ? ` (now "${res.moved_to}")` : ""}.`); focusAfter = r.leads.indexOf(l); await state.refresh(); }
    catch (e) { toast(e.message, "bad"); } });
  const open = (l) => setParams({ deal: l.id });
  const rowFor = (l) => {
    const name = l.contact?.name && l.contact.name !== l.title ? `${l.title} · ${l.contact.name}` : l.title, last = l.wa?.last_text;
    return $("li", { className: "lead" + (waits(l.wa, l.picked) && !l.closed_at ? " waiting" : ""), tabIndex: 0, onclick: (e) => { if (!e.target.closest("ui5-button, button, a")) open(l); } },
      $("div", {}, $("div", { className: "t" }, $("a", { href: `#/sales/Leads?deal=${l.id}`, textContent: name, onclick: (e) => { e.preventDefault(); open(l); } }), " ", outTag(l.outcome)),
        $("div", { className: "status" }, tag(statusLine(l), statusTone(l))),
        last && $("div", { className: "m last" }, `${l.wa.last_dir === "in" ? "They" : "We"}: ${last}`),
        $("div", { className: "m" }, [etag(l.entity), " ", [ago(l.last_at), sourceText(l.source_kind, l.source), pickedText(l.picked) || person(l.owner_id) || "nobody yet"].filter(Boolean).join(" · ")])),
      $("div", { className: "a" }, ...(w && quickOn ? QUICK.filter(([k]) => k !== l.outcome?.key || k === "no_answer").map(([k, text]) => btn(text, quick(l, k), `ghost small q-${k}`)) : []), introLink({ id: l.id, phone: l.contact?.phone, intro: l.intro, owner_id: l.owner_id, name: l.contact?.name || l.title }, l.picked ? "Send intro again" : "Send intro", "small"),
        btn("Open", () => open(l), quickOn || l.intro ? "ghost small" : "small"),
        w && !l.closed_at && btn("Junk", quick(l, "junk"), "ghost small q-junk")));
  };
  const rows = r.leads.length ? $("ul", { className: "rows leads", ariaLabel: "Leads" }, ...r.leads.map(rowFor)) : null;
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
  const empty = params.closed ? "No leads closed in the last 30 days." : params.show === "reply" ? "Nobody is waiting for a reply. Well done." : params.show === "due" ? "Nothing to call today."
    : Object.keys(q).length ? "No lead matches. Press \"All open\" to see every lead." : "No open leads yet. New WhatsApp chats and website enquiries appear here.";
  return [head("Leads", w && btn("Add a lead", () => ask("New lead", leadFields(), (v) => api("POST", "lead-intake", v), { save: "Add" }), "ghost"),
      boss && has("sales") && btn("Follow up unanswered chats", followUpChats, "ghost")),
    views, $("div", { className: "bar search", style: "justify-content:start" }, search), moreFilters,
    rows ? [rows, r.more ? $("p", { className: "keys" }, `${r.more} more: search or use More filters`) : null] : note(empty)];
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
