// Automation: what waits for a decision, what the Desk did by itself, the house agents, playbooks and the queue.
import { $, api, state, scoped, head, list, row, etag, tag, when, day, btn, ask, act, can, note, label, table, section, entityField, dialog, toast, tiles } from "/ui.js";

const MODEL_NAMES = { "claude-opus-5-5": "Opus 5.5 (most capable)", "claude-sonnet-5-5": "Sonnet 5.5 (default, about half the price of Opus)", "claude-haiku-5-5": "Haiku 5.5 (cheapest)" };

const payloadText = (p) => [p.body, p.payload && Object.entries(p.payload).flatMap(([k, v]) => v && typeof v === "object" ? Object.entries(v).map(([k2, v2]) => `${label(k2)}: ${typeof v2 === "object" ? JSON.stringify(v2) : v2}`) : [`${label(k)}: ${v}`]).join("\n")].filter(Boolean).join("\n\n");
const flags = (p) => (p.flags || []).map((f) => tag(f, "late"));

export default { id: "automation", label: "Automation", group: "System", tabs: {
  Approvals: async () => {
    const { proposals, total } = await api("GET", scoped("proposals?status=pending"));
    const decide = can("owner", "manager");
    return [head("Waiting for a decision", decide && proposals.length > 1 && btn("Approve all without warnings", act(async () => { for (const p of proposals) if (!p.flags.length && p.proposed_by !== state.me.user.id) await api("POST", `proposals/${p.id}/approve`, {}).catch(() => {}); }), "ghost")),
      total > proposals.length && note(`Showing the newest ${proposals.length} of ${total} waiting. Decide these and the rest appear.`),
      list(proposals, (p) => row(p.title, [etag(p.entity), ...flags(p), `${label(p.kind)} · from ${p.proposed_by_name} · ${when(p.created_at)}${p.confidence != null ? ` · ${Math.round(p.confidence * 100)}% sure` : ""}`],
        decide && p.proposed_by !== state.me.user.id && [btn("Approve", act(() => api("POST", `proposals/${p.id}/approve`, {}))),
          btn("Reject", () => ask("Reject: why?", [{ key: "note", label: "Reason", type: "textarea" }], (v) => api("POST", `proposals/${p.id}/reject`, v)), "no")],
        payloadText(p) && $("pre", { textContent: payloadText(p) })),
        "Nothing is waiting. The Desk does routine filing by itself; anything outward-facing or unusual comes here for a tap.")];
  },
  Activity: async () => {
    const { proposals } = await api("GET", scoped("proposals?status=auto"));
    return [head("Done by the Desk"), note("Everything the agents and the AI reader did without asking, newest first. Undo removes the record that was created."),
      list(proposals, (p) => row(p.title, [etag(p.entity), tag("automatic", "green"), `${label(p.kind)} · ${p.proposed_by_name} · ${when(p.decided_at || p.created_at)}`],
        can("owner", "manager") && p.result?.resource && [btn("Undo", act(() => api("POST", `proposals/${p.id}/undo`, {})), "no small")], payloadText(p) && $("pre", { textContent: payloadText(p) })), "Nothing yet.")];
  },
  Requests: async () => {
    const [{ steps }, { mail }, wa] = await Promise.all([api("GET", "chat-steps"), api("GET", "mail-in"), api("GET", "whatsapp-status").catch(() => null)]);
    const who = (id) => state.people.find((p) => p.id === id)?.name || "";
    const STATUS = { done: ["done", "green"], waiting: ["waiting for approval", "gold"], check: ["please check", "gold"], undone: ["undone", ""] };
    const MAIL = { done: "green", working: "gold", failed: "late", unverified: "late", "unknown-sender": "late", refused: "late" };
    return [head("Requests to the Desk"), note("What Ask the Desk did from the chat and from emails, newest first. Undo removes what a step created, puts back what it changed and withdraws anything waiting. Anything edited since is left alone."),
      list(steps, (s) => row(s.title, [tag(STATUS[s.status][0], STATUS[s.status][1]), tag(s.via === "email" ? "by email" : s.via === "whatsapp" ? "by WhatsApp" : "in the chat"), `${state.people.find((p) => p.id === s.user_id)?.name || ""} · ${when(s.at)}`, s.summary && ` · ${s.summary}`],
        [...s.links.map((l) => $("a", { href: l.go, textContent: l.label })), s.undo && btn("Undo", act(async () => { const r = await api("POST", `chat-steps/${s.id}/undo`, {}); if (r.kept.length) toast(`Left as it was: ${r.kept.join("; ")}`); }), "no small")]),
        "Nothing yet. Ask the Desk (top right), or email the Desk's address, and each step it takes appears here."),
      section("Emails to the Desk", table([{ label: "When", get: (m) => when(m.created_at) }, { label: "From", get: (m) => m.from_addr }, { label: "Subject", get: (m) => m.subject },
        { label: "Status", get: (m) => tag(m.status.replace("-", " "), MAIL[m.status] || "") }, { label: "Files", num: true, get: (m) => m.files || "" }, { label: "Steps", num: true, get: (m) => m.steps || "" }, { label: "Note", get: (m) => m.note }],
        mail, { empty: "No emails yet. Only Desk users can email the Desk, and only from their own address." })),
      wa && section("WhatsApp to the Desk", [note(wa.on ? `Connected. Staff message the Desk's WhatsApp number from the number in Admin > Team; strangers get no answer.${wa.number_on_me ? "" : " Your own number is not in the Desk yet (an owner adds it in Admin > Team)."}`
          : `Not connected yet (owner steps: docs/go-live-keys.md, "WhatsApp"). Missing on the Desk: ${wa.missing.join(", ")}.`),
        table([{ label: "When", get: (m) => when(m.created_at) }, { label: "From", get: (m) => (m.user_id ? who(m.user_id) : m.from_phone ? `+${m.from_phone}` : "") }, { label: "Kind", get: (m) => m.kind },
          { label: "Status", get: (m) => tag(m.status.replace("-", " "), MAIL[m.status] || (m.status === "queued" ? "gold" : "")) }, { label: "Steps", num: true, get: (m) => m.steps || "" }, { label: "Note", get: (m) => m.note }],
          wa.incoming, { empty: "No WhatsApp messages yet." }),
        section("Sent by WhatsApp", table([{ label: "When", get: (m) => when(m.created_at) }, { label: "To", get: (m) => who(m.user_id) }, { label: "What", get: (m) => m.kind }, { label: "Text", get: (m) => m.summary },
          { label: "Status", get: (m) => tag(m.status, m.status === "failed" ? "late" : ["delivered", "read"].includes(m.status) ? "green" : "") }, { label: "Problem", get: (m) => m.error }], wa.outgoing, { empty: "Nothing sent yet." }))])];
  },
  Agents: async () => {
    const { agents } = await api("GET", "agents"), boss = can("owner", "manager");
    return [head("House agents", boss && btn("Run the daily round now", act(async () => { const { report } = await api("POST", "agents/run", {}); toast(`Round finished: ${report.reduce((n, r) => n + r.done, 0)} done, ${report.reduce((n, r) => n + r.proposed, 0)} waiting for you.`); }))),
      note("Each agent watches one thing every morning (07:00 Dubai) and either does the routine step or leaves a draft in Approvals."),
      list(agents, (a) => row(a.name, [tag(label(a.area)), !a.enabled && tag("switched off", "late"), a.about, a.last ? ` · last run ${when(a.last.at)}: ${a.last.done} done, ${a.last.proposed} waiting${a.last.error ? `, problem: ${a.last.error}` : ""}` : " · has not run yet"],
        boss && [btn("Run now", act(async () => { const { report } = await api("POST", `agents/${a.id}/run`, {}); toast(`${a.name}: ${report[0].done} done, ${report[0].proposed} waiting, ${report[0].skipped} already raised.`); }), "small"),
          btn(a.enabled ? "Switch off" : "Switch on", act(() => api("PATCH", `agents/${a.id}`, { enabled: !a.enabled })), a.enabled ? "no small" : "ghost small")]), "No agents are installed.")];
  },
  Autonomy: async () => {
    const owner = can("owner"), acts = state.me.actions, chatAsk = state.me.chat_mode === "ask", mailAsk = state.me.email_mode === "ask", waAsk = state.me.whatsapp_mode === "ask";
    const mode = (m) => tag(m === "auto" ? "by itself" : "ask first", m === "auto" ? "green" : "gold");
    return [head("What the Desk may do by itself"), note("“By itself” means the agents and the AI reader carry the step out at once and list it under Activity. “Ask first” puts it in Approvals. Anything a client or the public would see should stay on “Ask first” until you trust it."),
      section("Ask the Desk (the chat)", [note(chatAsk ? "Everything the chat does from a request or an attached document waits in Approvals."
        : "When someone asks in the chat (for example with receipts or a licence attached), internal record-keeping runs at once unless you set that step to “Ask first” below. Anything a client or the public would see waits for approval unless you set that step to “Let it run” below. Every step can be undone from the chat."),
        owner && btn(chatAsk ? "Let the chat do internal record-keeping" : "Make the chat ask first for everything", act(async () => { await api("PUT", "settings", { entity: "*", key: "auto.chat", value: chatAsk ? "internal" : "ask" }); state.me = await api("GET", "me"); }), "ghost small"),
        note(mailAsk ? "Requests sent by email: everything waits in Approvals." : "Requests sent by email follow the same rules as the chat."),
        owner && btn(mailAsk ? "Let email requests do internal record-keeping" : "Make email requests ask first for everything", act(async () => { await api("PUT", "settings", { entity: "*", key: "auto.email", value: mailAsk ? "internal" : "ask" }); state.me = await api("GET", "me"); }), "ghost small"),
        note(waAsk ? "Requests sent by WhatsApp: everything waits in Approvals." : "Requests sent by WhatsApp follow the same rules as the chat."),
        owner && btn(waAsk ? "Let WhatsApp requests do internal record-keeping" : "Make WhatsApp requests ask first for everything", act(async () => { await api("PUT", "settings", { entity: "*", key: "auto.whatsapp", value: waAsk ? "internal" : "ask" }); state.me = await api("GET", "me"); }), "ghost small"),
        note(state.me.whatsapp_confirm === "off" ? "On WhatsApp the Desk acts at once, without first summing up what it will do." : "On WhatsApp the Desk first sums up what it understood and what it will do, and acts only after \"Yes, go ahead\" (look-ups and files sent to you need no Yes)."),
        owner && btn(state.me.whatsapp_confirm === "off" ? "Sum up and wait for Yes on WhatsApp" : "Act at once on WhatsApp (no summary)", act(async () => { await api("PUT", "settings", { entity: "*", key: "whatsapp.confirm", value: state.me.whatsapp_confirm === "off" ? "on" : "off" }); state.me = await api("GET", "me"); }), "ghost small")]),
      section("AI model and effort", [note("Every chat message, email request and document read is charged by Anthropic per use. Sonnet is the default; Opus is the most capable and costs twice as much; Haiku costs about a twentieth of Sonnet and is usually enough for filing receipts and licences. Lower effort means less thinking and fewer steps. The cost of each answer shows under it in the chat; totals are under Queue."),
        $("p", {}, tag(`Model: ${MODEL_NAMES[state.me.ai_model] || "Sonnet 5.5 (default)"}`, "navy"), tag(`Effort: ${state.me.ai_effort || "low"}`, "navy")),
        owner && $("div", { className: "a" }, ...Object.entries(MODEL_NAMES).map(([id, name]) => btn(`Use ${name.split(" (")[0]}`, act(async () => { await api("PUT", "settings", { entity: "*", key: "ai.model", value: id }); state.me = await api("GET", "me"); }), state.me.ai_model === id ? "small" : "ghost small")),
          ...["low", "medium", "high"].map((e) => btn(`Effort ${e}`, act(async () => { await api("PUT", "settings", { entity: "*", key: "ai.effort", value: e }); state.me = await api("GET", "me"); }), (state.me.ai_effort || "low") === e ? "small" : "ghost small")))]),
      table([{ label: "Step", get: (a) => a.label }, { label: "Area", get: (a) => a.area === "core" ? "Shared" : label(a.area) }, { label: "Agents and reader", get: (a) => mode(a.auto) }, { label: "From the chat", get: (a) => mode(a.chat) },
        { label: "", get: (a) => owner && btn(a.auto === "auto" ? "Ask first" : "Let it run", act(async () => { await api("PUT", "settings", { entity: "*", key: `auto.${a.kind}`, value: a.auto === "auto" ? "ask" : "auto" }); state.me = await api("GET", "me"); }), "ghost small") }], acts)];
  },
  Playbooks: async () => {
    const { playbooks } = await api("GET", scoped("playbooks")), { pipelines } = await api("GET", "pipelines"), boss = can("owner", "manager");
    const stepsText = (pb) => (pb.steps || []).map((s) => `${s.offset_days || 0} | ${s.title}${s.role ? " | " + s.role : ""}`).join("\n");
    const parseSteps = (text) => text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [a, b, c] = l.split("|").map((x) => x.trim()); return b === undefined ? { title: a, offset_days: 0 } : { offset_days: +a || 0, title: b, role: c || undefined }; });
    const fields = (pb = {}) => [...(pb.id ? [] : entityField()), { key: "name", label: "Name", required: true, value: pb.name }, { key: "about", label: "What it is for", value: pb.about },
      { key: "trigger_pipeline", label: "Start by itself when a record in this pipeline…", options: [{ value: "", label: "Never (start by hand)" }, ...pipelines.map((p) => ({ value: p.id, label: p.name }))], value: pb.trigger_pipeline || "" },
      { key: "trigger_stage", label: "…reaches this stage (type it exactly)", value: pb.trigger_stage }, { key: "steps", label: "Steps, one per line: days from start | what to do | who", type: "textarea", rows: 9, value: stepsText(pb), placeholder: "0 | Collect passport copies | Operations\n2 | Submit name reservation | PRO" }];
    const save = (v) => ({ ...v, steps: parseSteps(v.steps || "") });
    return [head("Playbooks", boss && btn("New playbook", () => ask("New playbook", fields(), (v) => api("POST", "playbooks", save(v)), { wide: true }))),
      note("A playbook is a checklist that turns into dated tasks. It can start by itself when a deal or engagement reaches a stage."),
      list(playbooks, (pb) => row(pb.name, [etag(pb.entity), !pb.active && tag("off", "late"), [pb.about, `${(pb.steps || []).length} steps`, pb.trigger_stage && `starts at “${pb.trigger_stage}”`].filter(Boolean).join(" · ")],
        boss && [btn("Start", () => ask(`Start: ${pb.name}`, [{ key: "label", label: "For whom / what (appears on every task)" }, { key: "start", label: "Start date", type: "date" }], (v) => api("POST", `playbooks/${pb.id}/start`, v)), "small"),
          btn("Edit", () => ask("Edit playbook", fields(pb), (v) => api("PATCH", `playbooks/${pb.id}`, save(v)), { wide: true }), "ghost small")],
        (pb.steps || []).length ? $("pre", { textContent: pb.steps.map((s, i) => `${i + 1}. ${s.title}  (day ${s.offset_days || 0}${s.role ? ", " + s.role : ""})`).join("\n") }) : null), "No playbooks yet.")];
  },
  Queue: async () => {
    const [{ jobs, outbox, connections, ai }, spend] = await Promise.all([api("GET", "jobs"), api("GET", "ai-spend")]);
    const usd = (n) => `US$${(+n || 0).toFixed(2)}`;
    const held = outbox.filter((o) => o.status === "held").length + jobs.filter((j) => j.status === "held").length;
    return [head("Queue and connections", held > 0 && can("owner") && btn(`Release ${held} held`, act(() => api("POST", "jobs/release", {})))),
      held ? note(`${held} item${held > 1 ? "s were" : " was"} waiting when a backup was restored and ${held > 1 ? "are" : "is"} held so nothing old goes out by itself. Check them, then release.`) : null,
      section("AI spend (list prices)", tiles([{ label: "Today", value: usd(spend.today.c), hint: `${spend.today.n} requests` }, { label: "This month", value: usd(spend.month.c), hint: `${spend.month.n} requests` }]),
        table([{ label: "Used for", get: (b) => b.via === "chat" ? "Ask the Desk" : b.via === "email" ? "Email requests" : label(b.via.replace("job:", "Reading: ")) }, { label: "Model", get: (b) => MODEL_NAMES[b.model] || b.model || "" },
          { label: "Requests", num: true, get: (b) => b.n }, { label: "Cost", num: true, get: (b) => usd(b.cost) }], spend.by, { empty: "Nothing used yet this month." })),
      section("Connections", table([{ label: "Connection", get: (c) => c.label }, { label: "What it does", get: (c) => c.about }, { label: "Status", get: (c) => tag(c.ready ? "connected" : "not connected", c.ready ? "green" : "late") }, { label: "Needs", get: (c) => (c.needs || []).join(", ") }],
        [{ label: "Claude (AI reading, drafting, the assistant)", about: "Reads documents, drafts content and answers questions", ready: ai, needs: ["ANTHROPIC_API_KEY"] }, ...connections])),
      section("Waiting to go out", table([{ label: "What", get: (o) => o.title }, { label: "Via", get: (o) => o.kind }, { label: "Status", get: (o) => tag(o.status, o.status === "sent" ? "green" : o.status === "failed" ? "late" : "gold") }, { label: "When", get: (o) => when(o.sent_at || o.created_at) }, { label: "Problem", get: (o) => o.error }], outbox, { empty: "Nothing is waiting to be sent." })),
      section("AI jobs", table([{ label: "Job", get: (j) => `#${j.id} ${label(j.kind)}` }, { label: "Status", get: (j) => tag(j.status, j.status === "done" ? "green" : j.status === "failed" ? "late" : "gold") }, { label: "When", get: (j) => when(j.done_at || j.created_at) },
        { label: "Tokens", num: true, get: (j) => j.tokens_in != null ? `${j.tokens_in} in / ${j.tokens_out} out` : "" }, { label: "Problem", get: (j) => j.error }], jobs, { empty: "No AI jobs yet." }))];
  },
} };
