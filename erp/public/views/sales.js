// Business development: the sales pipelines, follow-ups, the message writer, reports, and the people and companies behind them.
import { $, api, state, scoped, head, list, row, etag, tag, day, when, btn, ask, act, writer, entityField, peopleOptions, person, note, label, facts, board, cardBtn, setParams, money, fileLink, today,
  tiles, table, bars, section, split, can, has, go, toast, dialog, ENTITY } from "/ui.js";

import { leadsTab, leadSheet, stageBar, leadFields, INTRO } from "/views/leads.js";

if (!document.querySelector('link[href="/views/sales.css"]')) document.head.append($("link", { rel: "stylesheet", href: "/views/sales.css" }));

const scoreTag = (q) => q && tag(`score ${q.score} · ${q.band}`, q.band === "hot" ? "green" : q.band === "warm" ? "gold" : "");
const askAi = (deal_id, job, done) => act(async () => { const r = await api("POST", "sales-ai", { deal_id, job }); toast(r.ai ? done : "Queued. It will run when the AI key is connected."); });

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

    if (params.deal && area === "sales") return leadSheet(params.deal, { back: () => setParams({ deal: "" }), backLabel: "Pipeline" }); // a lead's sheet (views/leads.js)
    if (params.deal) { // one record's sheet
      let got; try { got = await api("GET", `deals/${params.deal}`); } catch { setParams({ deal: "" }); return [note("That record is not there any more.")]; }
      const d = got.deal, dp = all.find((x) => x.id === d.pipeline) || p, sales = dp.area === "sales" && has("sales"), q = d.data.qualify;
      const move = $("select", { ariaLabel: "Stage" }, ...dp.all_stages.map((st) => $("option", { value: st, textContent: st, selected: st === d.stage })));
      const doMove = () => { const stage = move.value; if (stage === d.stage) return;
        if ((dp.reason_for || []).includes(stage)) ask(`${stage}: why?`, [{ key: "lost_reason", label: "Reason", type: "textarea" }], (v) => api("POST", `deals/${d.id}/move`, { stage, ...v }));
        else if (sales && !dp.closed.includes(stage)) ask(`Moving to "${stage}": what happens next?`, [{ key: "next_action", label: "Next step", required: true, value: d.next_action }, { key: "next_date", label: "On", type: "date", required: true, value: d.next_date && d.next_date >= t ? d.next_date : t }],
          async (v) => { await api("POST", `deals/${d.id}/move`, { stage }); await api("PATCH", `deals/${d.id}`, v); }, { save: "Move" });
        else act(() => api("POST", `deals/${d.id}/move`, { stage }))(); };
      return [head(d.title, btn("← Back", () => setParams({ deal: "" }), "ghost")),
        section(null, stageBar({ ...dp, won: dp.won || null }, d)),
        $("p", { className: "m" }, etag(d.entity), tag(d.stage, "navy"), d.next_date && !d.closed_at && d.next_date < t && tag("overdue", "late"), !d.next_date && !d.closed_at && tag("no next step", "late"), sales && scoreTag(q), d.ref),
        w && $("div", { className: "bar", style: "justify-content:start" }, move, btn("Move", doMove), btn("Edit", () => ask("Edit", coreFields(d), (v) => api("PATCH", `deals/${d.id}`, clean(v))), "ghost"),
          btn("Details", () => ask(dp.name + " details", dp.fields.map((k) => ({ key: k, label: label(k), value: d.data[k] })), (v) => api("PATCH", `deals/${d.id}`, { data: v })), "ghost"),
          btn("Add note", () => ask("Add to the record", [{ key: "kind", label: "Kind", options: ["note", "call", "message", "meeting", "email"] }, { key: "text", label: "What happened", type: "textarea" }], (v) => api("POST", `deals/${d.id}/activities`, v))),
          sales && btn("Write a message", () => go("sales", "Messages", { deal: d.id }), "ghost"), sales && state.me.ai && btn(q ? "Score again" : "Score with AI", askAi(d.id, "qualify", "The AI is scoring this lead. The result appears on the record in a moment."), "ghost")),
        facts([["Next step", [d.next_action, d.next_date && day(d.next_date)].filter(Boolean).join(" · ")], ["Expected fee", d.value != null && money(d.value, d.currency || "AED")], ["Owner", person(d.owner_id)],
          ["Source", [d.source, d.reel_id, d.pillar].filter(Boolean).join(" · ")], ["Reason", d.lost_reason],
          ["Lead score", q && [`${q.score} of 100 (${q.band})`, ...(q.reasons || []).map((r) => "- " + r), q.next_step && `Suggested next step: ${q.next_step}`, q.service && `Likely service: ${q.service}`].filter(Boolean).join("\n")], ...dp.fields.map((k) => [label(k), d.data[k]]), ["Notes", d.notes]]),
        got.tasks?.length ? $("h3", { textContent: "Steps and tasks" }) : null,
        got.tasks?.length ? list(got.tasks, (x) => row(x.title, [x.status !== "open" && tag(x.status, "green"), x.status === "open" && x.due && x.due < t && tag("overdue", "late"), [x.due && day(x.due), person(x.owner_id), x.role].filter(Boolean).join(" · ")],
          w && x.status === "open" && [btn("Done", act(() => api("PATCH", `tasks/${x.id}`, { status: "done" })), "small")]), "") : null,
        got.files?.length ? $("h3", { textContent: "Documents" }) : null, got.files?.length ? list(got.files, (f) => row(fileLink(f), [f.kind && label(f.kind), f.expires && "expires " + day(f.expires)].filter(Boolean).join(" · ")), "") : null,
        $("h3", { textContent: "Record" }),
        list(got.activities, (a) => row(a.text || a.kind, `${a.kind} · ${a.actor} · ${when(a.at)}`), "")];
    }

    const { deals } = await api("GET", `deals?pipeline=${encodeURIComponent(p.id)}`);
    const open = deals.filter((d) => !d.closed_at), shut = deals.filter((d) => d.closed_at);
    const card = (d) => cardBtn(d.title, [d.data?.outcome && !d.closed_at && tag(d.data.outcome.label, d.data.outcome.key === "hot" ? "late" : ""), d.next_date && !d.closed_at && d.next_date < t && tag("overdue", "late"), !d.closed_at && scoreTag(d.data?.qualify), [d.value != null && money(d.value, d.currency || "AED"), d.next_action, d.next_date && day(d.next_date)].filter(Boolean).join(" · ") || (d.closed_at ? d.stage : "No next step")], () => setParams({ deal: d.id }));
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
      [has("sales") && (c.phone || c.email) && btn("Message", () => go("sales", "Messages", { contact: c.id }), "ghost small"), w && btn("Edit", () => ask("Edit person", fields(c), (v) => api("PATCH", `contacts/${c.id}`, clean(v))), "ghost small")]),
      "No people yet. Add someone here, or drop a business card in the Inbox.")];
};
// ---------- follow-ups: every open deal has a next step, and nothing goes quiet unnoticed ----------
const followupsTab = async ({ params }) => {
  const f = await api("GET", scoped("sales-followups")), w = writer(), c = f.counts, show = params.show || "chase";
  const kinds = { chase: ["To chase", (d) => d.untouched || d.stale || d.overdue], none: ["No next step", (d) => d.no_next], all: ["All open", () => true] };
  const rows = f.deals.filter(kinds[show]?.[1] || kinds.chase[1]);
  const why = (d) => [d.untouched && tag("new lead, not answered", "late"), !d.untouched && d.stale && tag(`quiet for ${d.quiet} days`, "late"), d.overdue && tag("next step overdue", "late"), d.no_next && tag("no next step", "gold"), scoreTag(d.score != null && { score: d.score, band: d.score >= 70 ? "hot" : d.score >= 40 ? "warm" : "cold" })];
  const touch = (d) => ask(`${d.title}: what happened, and what is next?`, [{ key: "kind", label: "What you did", options: ["call", "message", "email", "meeting", "note"] }, { key: "text", label: "In a line", type: "textarea", rows: 2, required: true },
    { key: "next_action", label: "Next step", required: true, value: d.next_action }, { key: "next_date", label: "On", type: "date", required: true, value: today() }],
    async (v) => { if (!v.text.trim()) throw new Error("Say what happened."); await api("POST", `deals/${d.id}/activities`, { kind: v.kind, text: v.text }); await api("PATCH", `deals/${d.id}`, { next_action: v.next_action, next_date: v.next_date }); });
  const formLink = () => ask("Address for a website enquiry form", [...entityField(), { key: "label", label: "Which form is it for", value: "Website enquiry form" }], async (v) => { const r = await api("POST", "lead-intake/link", v);
    setTimeout(() => dialog("Give this address to the website", [note("The form posts JSON (name, phone or email, company, service, message, source, page, consent) to this address. It is shown once, works for 90 days and 500 enquiries, and can only add enquiries."),
      $("pre", { textContent: `${location.origin}/api/public/${r.token}` }),
      note("Or link to this ready-made form page instead (it works on a phone and posts to the same address):"), $("pre", { textContent: `${location.origin}${r.path}` })]), 300); }, { save: "Make the address" });
  return [head("Follow-ups", w && btn("Add an enquiry", () => ask("New enquiry", leadFields(), (v) => api("POST", "lead-intake", v), { save: "Add" })), can("owner", "manager") && btn("Website form", formLink, "ghost"),
      can("owner") && btn("Quiet after…", () => ask("When does a deal count as gone quiet?", [...entityField(), { key: "value", label: "Days without a call, message or note", type: "number", value: Object.values(f.stale_days)[0] }],
        (v) => api("PUT", "settings", { entity: v.entity || state.me.entities[0], key: "sales.stale_days", value: Math.max(1, Math.round(+v.value) || 7) })), "ghost")),
    tiles([{ label: "Open deals", value: c.open, hint: `${c.healthy} on track` }, { label: "New, not answered", value: c.untouched, hint: "older than a day", tone: c.untouched ? "red" : "" }, { label: "Gone quiet", value: c.stale, hint: "no call, message or note", tone: c.stale ? "red" : "" },
      { label: "Next step overdue", value: c.overdue, hint: "the date has passed", tone: c.overdue ? "red" : "" }, { label: "No next step", value: c.no_next, hint: "needs a step and a date", tone: c.no_next ? "gold" : "" }]),
    $("div", { className: "bar", style: "justify-content:start" }, ...Object.entries(kinds).map(([k, [text]]) => btn(text, () => setParams({ show: k }), k === show ? "" : "ghost"))),
    list(rows, (d) => row(d.title, [etag(d.entity), ...why(d), [d.stage, d.next_action && `next: ${d.next_action}`, d.next_date && day(d.next_date), person(d.owner_id), d.contact?.name !== d.title && d.contact?.name, `last touched ${day(d.last_touch)}`].filter(Boolean).join(" · ")],
      [w && btn("Done, set next", () => touch(d), "small"), d.contact && (d.contact.phone || d.contact.email) && btn("Message", () => go("sales", "Messages", { deal: d.id }), "ghost small"),
        w && f.ai && d.contact && btn("AI draft", askAi(d.id, "draft", "The AI is drafting the message. It will wait for you in Approvals."), "ghost small"), btn("Open", () => go("sales", "Leads", { deal: d.id }), "ghost small")]),
      show === "all" ? "No open deals yet. New enquiries from the website, or added here, appear in this list." : "Nothing here: every open deal in this view is on track. Deals appear when a new lead waits more than a day, a deal goes quiet, or a next step is missing.")];
};

// ---------- messages: pick a deal or a person and a template, check the words, then send it yourself by WhatsApp or email ----------
const messagesTab = async ({ params }) => {
  const [{ deals }, { pipelines }, { contacts }, { templates: allT }] = await Promise.all([api("GET", scoped("deals?open=1")), api("GET", "pipelines"), api("GET", scoped("contacts")), api("GET", scoped("templates"))]);
  const boss = can("owner", "manager"), w = writer(), mine = deals.filter((d) => pipelines.find((p) => p.id === d.pipeline)?.area === "sales");
  const deal = mine.find((d) => String(d.id) === params.deal), who = deal ? contacts.find((c) => c.id === deal.contact_id) : contacts.find((c) => String(c.id) === params.contact);
  const entity = deal?.entity || who?.entity, templates = allT.filter((x) => ["whatsapp", "email"].includes(x.channel)), usable = templates.filter((x) => !entity || x.entity === entity), tpl = usable.find((x) => String(x.id) === params.template);
  const tFields = (x = {}) => [...(x.id ? [] : entityField(entity)), { key: "name", label: "Name", required: true, value: x.name }, { key: "channel", label: "Sent by", options: [{ value: "whatsapp", label: "WhatsApp" }, { value: "email", label: "Email" }], value: x.channel },
    { key: "subject", label: "Subject (email only)", value: x.subject }, { key: "body", label: "Message", type: "textarea", rows: 8, required: true, value: x.body, hint: "Filled in for you: {{first_name}} {{name}} {{company}} {{service}} {{stage}} {{next_step}} {{next_date}} {{ref}} {{my_name}} {{brand}}" }];
  const sel = (aria, value, options, onchange) => $("select", { ariaLabel: aria, onchange: (e) => onchange(e.target.value) }, ...options.map((o) => $("option", { value: o.value, textContent: o.label, selected: String(o.value) === String(value ?? "") })));
  const picks = $("div", { className: "bar", style: "justify-content:start" },
    sel("Deal", params.deal, [{ value: "", label: "Choose a deal…" }, ...mine.map((d) => ({ value: d.id, label: `${d.title} · ${d.stage}` }))], (v) => setParams({ deal: v, contact: "", template: "" })),
    !deal && sel("Person", params.contact, [{ value: "", label: "…or a person" }, ...contacts.filter((c) => c.phone || c.email).map((c) => ({ value: c.id, label: c.name }))], (v) => setParams({ contact: v, template: "" })),
    (deal || who) && sel("Template", params.template, [{ value: "", label: usable.length ? "Choose a template…" : "No templates yet" }, ...usable.map((x) => ({ value: x.id, label: `${x.name} (${x.channel === "email" ? "email" : "WhatsApp"})` }))], (v) => setParams({ template: v })));

  let writerBox = note("Choose a deal (or a person) and a template. The message is filled in for you; you check it and send it from your own WhatsApp or email. Nothing is sent by the Desk.");
  if (deal || who) {
    const channel = sel("Sent by", tpl?.channel || (who?.phone ? "whatsapp" : "email"), [{ value: "whatsapp", label: "WhatsApp" }, { value: "email", label: "Email" }], () => check());
    const subject = $("input", { type: "text", ariaLabel: "Subject", placeholder: "Subject (email)", value: "" }), ta = $("textarea", { rows: 9, ariaLabel: "Message", placeholder: "Write the message, or choose a template." });
    const warn = $("div", { className: "m" }), open = $("a", { className: "b", target: "_blank", rel: "noopener", textContent: "Open WhatsApp" }), sent = w && deal && btn("I sent it", () => ask("Keep it on the record", [{ key: "next_action", label: "Next step", value: "Follow up on the message", required: true },
      { key: "next_date", label: "On", type: "date", required: true }], (v) => api("POST", "sales-message", { ...body(), log: true, ...v }), { save: "Save to the record" }), "ghost");
    const body = () => ({ deal_id: deal?.id, contact_id: who?.id, channel: channel.value, text: ta.value, subject: subject.value });
    let timer = null, first = true;
    const check = async () => { // the server fills the blanks, checks the wording and makes the link
      try {
        const r = await api("POST", "sales-message", first && tpl ? { deal_id: deal?.id, contact_id: who?.id, template_id: tpl.id, channel: tpl.channel } : body());
        if (first) { ta.value = r.text; subject.value = r.subject; channel.value = r.channel; first = false; }
        const mail = channel.value === "email", to = mail ? r.to.email : r.to.phone;
        subject.hidden = !mail; open.textContent = mail ? "Open email" : "Open WhatsApp";
        if (r.link) open.href = r.link; else open.removeAttribute("href");
        open.classList.toggle("ghost", !r.link);
        warn.replaceChildren(...r.flags.map((x) => tag(x, "late")), ...r.missing.map((k) => tag(`{{${k}}} is empty`, "gold")), !to && tag(mail ? "no email on file for this person" : "no phone number on file for this person", "late"),
          `To: ${[r.to.name, to && (mail ? to : "+" + to)].filter(Boolean).join(" · ") || "nobody yet: link a person to this deal"}`);
      } catch (e) { warn.replaceChildren(tag(e.message, "late")); }
    };
    ta.oninput = subject.oninput = () => { clearTimeout(timer); timer = setTimeout(check, 450); };
    if (tpl) check(); else { first = false; check(); }
    writerBox = section(deal ? `To ${who?.name || deal.title}` : `To ${who.name}`, $("div", { className: "bar", style: "justify-content:start" }, channel), subject, ta, warn,
      $("div", { className: "bar", style: "justify-content:start" }, open, btn("Copy", async () => { await navigator.clipboard.writeText(ta.value); toast("Copied."); }, "ghost"), sent,
        w && deal && state.me.ai && btn("Ask the AI for a draft", askAi(deal.id, "draft", "The AI is drafting the message. It will wait for you in Approvals."), "ghost")));
  }
  return [head("Messages", boss && btn("New template", () => ask("New template", tFields(), (v) => api("POST", "templates", v), { wide: true }))), picks, writerBox,
    $("h3", { textContent: "Templates" }),
    list(usable, (x) => row(x.name, [etag(x.entity), tag(x.channel === "email" ? "email" : "WhatsApp"), x.subject],
      [(deal || who) && btn("Use", () => setParams({ template: x.id }), "small"), boss && btn("Edit", () => ask("Edit template", tFields(x), (v) => api("PATCH", `templates/${x.id}`, v), { wide: true }), "ghost small"),
        boss && btn("Remove", act(() => api("DELETE", `templates/${x.id}`)), "no small")], $("pre", { textContent: x.body })),
      "No message templates yet. A template is a message you send often, with blanks such as {{first_name}} that are filled in for each person."),
    boss && btn("Add the starter templates", act(async () => { const ents = entity ? [entity] : state.entity ? [state.entity] : state.me.entities; let n = 0; for (const e of ents) n += (await api("POST", "sales-message/starters", { entity: e })).added.length;
      toast(n ? `${n} template(s) added.` : "The starter templates are already there."); }), "ghost")];
};

// ---------- reports ----------
/** WhatsApp lead chats (src/leads.js): the AI answers leads at once; a lead can ask for a person; the support list is alerted; staff take over here. */
const MODE = { ai: ["AI answering", "green"], human: ["with a person", "gold"], stopped: ["asked us to stop", ""] };
const whatsappTab = async ({ params }) => {
  const w = writer(), boss = can("owner", "manager"), o = can("owner");
  if (params.id) {
    let got; try { got = await api("GET", `wa-leads/${params.id}`); } catch { setParams({ id: "" }); return [note("That chat is not there any more.")]; }
    const l = got.lead, mine = l.owner_id === state.me.user.id;
    const bubble = (m) => $("div", { className: `msg ${m.dir === "in" ? "assistant" : "user"}` }, $("small", { textContent: `${m.dir === "in" ? l.name || "Lead" : m.by_name || "AI"} · ${when(m.at)}${m.status === "failed" ? ` · NOT SENT: ${m.error || ""}` : ""}` }), $("div", { textContent: m.text || (m.media ? "(a file)" : "") }));
    return [head(`${l.name || "Lead"} (+${l.phone})`, btn("All chats", () => setParams({ id: "" }), "ghost"),
        w && !l.owner_id && btn("Take over", act(() => api("POST", `wa-leads/${l.id}/take`, {})), "ghost"),
        w && l.mode === "human" && (mine || boss) && btn("Give back to the AI", act(() => api("POST", `wa-leads/${l.id}/release`, {})), "ghost"),
        w && btn("Reply", () => ask(`Reply to ${l.name || "the lead"} on WhatsApp`, [{ key: "text", label: l.window_open ? "Message" : "More than 24 hours since they wrote: WhatsApp will refuse a normal message. Call them instead.", type: "textarea", required: true }],
          async (v) => { await api("POST", `wa-leads/${l.id}/reply`, { text: v.text }); toast("Sending."); }))),
      $("p", {}, etag(l.entity), l.kind === "client" && tag("client: own companies only"), tag(MODE[l.mode][0], MODE[l.mode][1]), l.owner_name && tag(`taken by ${l.owner_name}`), l.handoff_reason && l.mode === "human" && tag(`why: ${l.handoff_reason}`), tag(l.source || "whatsapp")),
      l.deal && note(`Sales record ${l.deal.ref}: ${l.deal.title} (${l.deal.stage}).`), l.deal && btn("Open the lead (outcome, next step, reply)", () => go("sales", "Leads", { deal: l.deal.id })),
      section("Chat", $("div", { className: "chatlog" }, ...got.messages.map(bubble)))];
  }
  const { leads, support, leads_on, lead_ai } = await api("GET", scoped("wa-leads")), withPhone = state.people.filter((p) => p.phone && p.active && !p.house);
  const waiting = leads.filter((l) => l.mode === "human" && !l.owner_id);
  const setSupport = () => ask("Who is alerted when a lead asks for a person", withPhone.map((p) => ({ key: "u" + p.id, label: `${p.name} (+${p.phone})`, type: "checkbox", value: support.includes(p.id) })),
    (v) => api("PUT", "settings", { entity: "*", key: "whatsapp.support", value: withPhone.filter((p) => v["u" + p.id]).map((p) => p.id) }));
  const briefs = () => ask("What the AI tells leads about us", state.me.entities.map((e) => ({ key: e, label: `${e === "atc" ? "Africa Trade Connect" : "Shortlist"}: services, what a first consultation is, office hours (leave empty for the standard text). Prices only if you want the AI to quote them.`, type: "textarea" })),
    async (v) => { for (const e of state.me.entities) if (v[e]) await api("PUT", "settings", { entity: "*", key: `whatsapp.lead_brief.${e}`, value: v[e] }); });
  const followTpl = async () => { const { settings } = await api("GET", "settings"), get = (k) => settings.find((x) => x.entity === "*" && x.key === k)?.value;
    ask("Follow-up template for unanswered chats", [{ key: "name", label: "Template name, exactly as approved in Meta", value: get("whatsapp.template.lead_followup") || "shortlist_lead_followup", required: true },
      { key: "lang", label: "Template language code (as in Meta, e.g. en or en_US)", value: get("whatsapp.template_lang.lead_followup") || get("whatsapp.template_lang") || "en", required: true }],
    async (v) => { await api("PUT", "settings", { entity: "*", key: "whatsapp.template.lead_followup", value: v.name.trim() }); await api("PUT", "settings", { entity: "*", key: "whatsapp.template_lang.lead_followup", value: v.lang.trim() }); }); };
  const introText = async () => { const { settings } = await api("GET", "settings"), get = (k) => settings.find((x) => x.entity === "*" && x.key === k)?.value;
    ask("Intro message (\"Send intro on my WhatsApp\")", [{ key: "text", label: "What opens in the adviser's own WhatsApp. {first name} becomes the lead's first name (or \"there\"); {where} becomes where they found us (\"You reached us through our ad ...\", or the website, or nothing). Leave empty for the standard text.", type: "textarea", rows: 10, value: get("sales.intro_text.shortlist") || INTRO }],
      (v) => api("PUT", "settings", { entity: "*", key: "sales.intro_text.shortlist", value: v.text.trim() && v.text.trim() !== INTRO ? v.text.trim() : null })); };
  return [head("WhatsApp leads", o && btn("Support list", setSupport, "ghost"), o && btn("Intro message", introText, "ghost"), o && btn("Follow-up template", followTpl, "ghost"), o && lead_ai && btn("What the AI says", briefs, "ghost"),
      o && btn(leads_on ? "Switch leads off" : "Switch leads on", act(() => api("PUT", "settings", { entity: "*", key: "whatsapp.leads", value: leads_on ? "off" : "on" })), leads_on ? "no" : "")),
    note(lead_ai ? "People who are not Desk staff and write to the Desk's WhatsApp number (from the website button or an ad) are leads. The AI answers them at once, finds out what they need and keeps each one in Sales. Once a lead is qualified or asks for a person, the AI stops and everyone on the support list gets a WhatsApp alert. Work each lead in Sales > Leads: take the chat, reply, and save the outcome."
      : "People who are not Desk staff and write to the Desk's WhatsApp number (from the website button or an ad) are leads. Each gets one written acknowledgement, the support list is alerted, and the lead waits in Sales > Leads for a person (no AI, decision 290). Open a lead to take the chat, reply and save the outcome, or tap \"I'll take it\" on the alert and reply on WhatsApp as \"#12 your message\"."),
    tiles([{ label: "Waiting for a person", value: String(waiting.length), tone: waiting.length ? "late" : "" }, lead_ai ? { label: "AI answering", value: String(leads.filter((l) => l.mode === "ai").length) } : { label: "Taken by a person", value: String(leads.filter((l) => l.owner_id).length) },
      { label: "Support list", value: String(support.length), hint: support.length ? withPhone.filter((p) => support.includes(p.id)).map((p) => p.name).join(", ") : "nobody yet: add people (owner)", tone: support.length ? "" : "late" }]),
    list(leads, (l) => row(`${l.name || "Lead"} (+${l.phone})`, [etag(l.entity), l.kind === "client" && tag("client"), tag(MODE[l.mode][0], MODE[l.mode][1]), l.owner_name && tag(l.owner_name), l.handoff_reason && l.mode === "human" && !l.owner_id && tag(`waiting: ${l.handoff_reason}`, "late"),
      `${l.source || "whatsapp"} · ${when(l.updated_at)}${l.last_text ? ` · ${l.last_text.slice(0, 80)}` : ""}`], [l.deal ? btn("Open the lead", () => go("sales", "Leads", { deal: l.deal.id }), "small") : btn("Open", () => setParams({ id: l.id }), "small"), l.deal && btn("Chat only", () => setParams({ id: l.id }), "ghost small")]),
      "No WhatsApp leads yet. Once WhatsApp is connected, put a WhatsApp button on the website (wa.me link to the Desk number with \"(ref:web)\" in the text) or run click-to-WhatsApp ads.")];
};

const reportsTab = async ({ params }) => {
  const days = params.days ?? "90", r = await api("GET", scoped(`sales-report?days=${encodeURIComponent(days)}`)), t = r.totals, cur = r.currency, pct = (n) => (n == null ? "n/a" : `${n}%`);
  const period = $("select", { ariaLabel: "Period", onchange: (e) => setParams({ days: e.target.value }) }, ...[["30", "Last 30 days"], ["90", "Last 90 days"], ["365", "Last 12 months"], ["0", "All time"]].map(([v, text]) => $("option", { value: v, textContent: text, selected: v === String(days) })));
  return [head("Sales reports", period, btn("Print", () => window.print(), "ghost")),
    tiles([{ label: "New leads", value: t.leads, hint: "opened in the period" }, { label: "Open deals", value: t.open, hint: `${money(t.open_value, cur)} expected`, go: "#/sales/Pipeline" },
      { label: "Forecast", value: Math.round(t.forecast).toLocaleString("en-GB"), hint: `${cur}, weighted by stage` }, { label: "Won", value: t.won, hint: money(t.won_value, cur), tone: "green" },
      { label: "Win rate", value: pct(t.win_rate), hint: `${t.won} won, ${t.lost} closed without a sale`, tone: "gold" }, { label: "Days to close", value: t.avg_days_to_close ?? "n/a", hint: "average, won deals" },
      { label: "To chase", value: t.stale, hint: `${t.no_next_step} with no next step`, go: "#/sales/Follow-ups", tone: t.stale ? "red" : "" }]),
    ...r.funnels.map((f) => section(`${f.name}: how far leads get`, f.leads ? bars(f.stages.map((s) => ({ label: s.stage, value: s.reached, note: `${s.share}% · ${s.now} there now` }))) : note("No leads were opened in this period."))),
    split(section("Where leads come from", bars(r.sources.map((s) => ({ label: label(s.source), value: s.leads, note: `${s.won} won` }))),
        table([{ label: "Source", get: (s) => label(s.source) }, { label: "Leads", num: true, get: (s) => s.leads }, { label: "Open", num: true, get: (s) => s.open }, { label: "Won", num: true, get: (s) => s.won },
          { label: "Win rate", num: true, get: (s) => pct(s.win_rate) }, { label: "Won value", num: true, get: (s) => money(s.won_value, cur) }], r.sources, { empty: "Sources appear once deals carry one (website, instagram, referral…)." })),
      section("Why deals were not won", r.lost_reasons.length ? bars(r.lost_reasons.map((x) => ({ label: x.reason, value: x.count }))) : note("No deals closed without a sale in this period. Reasons given when a deal is closed appear here."))),
    section("By owner", table([{ label: "Owner", get: (o) => o.owner }, { label: "Open", num: true, get: (o) => o.open }, { label: "Open value", num: true, get: (o) => money(o.open_value, cur) }, { label: "Won", num: true, get: (o) => o.won },
      { label: "Won value", num: true, get: (o) => money(o.won_value, cur) }], r.owners, { empty: "Nothing yet: give each deal an owner to see who carries what." }))];
};

export default { id: "sales", label: "Sales", group: "Departments", area: "sales",
  // staff see only what they work with; owners and managers see every tab (plain-language pass, 28 Dec)
  visible: (n) => ["Leads", "Pipeline", "Contacts"].includes(n) || can("owner", "manager"),
  tabs: { Leads: leadsTab, Pipeline: pipelineView({ area: "sales", title: "Sales pipeline" }), "Follow-ups": followupsTab, WhatsApp: whatsappTab, Messages: messagesTab, Reports: reportsTab, Contacts: contactsTab } };
