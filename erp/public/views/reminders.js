// Reminders: emails the Desk sends at a set time, once or repeating. Set here or by asking the Desk ("remind Sara and me on the
// 25th every month to file VAT"). Desk people receive them at once; an outside address needs an owner or manager.
import { $, api, state, scoped, head, list, row, tag, btn, ask, act, can, note, when, section, toast, tiles, entityField } from "/ui.js";

const ZONES = [{ value: "Asia/Dubai", label: "Dubai time" }, { value: "Asia/Karachi", label: "Pakistan time" }, { value: "UTC", label: "UTC" }];
const REPEAT = { none: "once", daily: "every day", weekdays: "every weekday (Mon-Fri)", weekly: "every week", monthly: "every month", yearly: "every year" };
const CHANNEL = { email: "Email", whatsapp: "WhatsApp", both: "Email and WhatsApp" };
const ZONE = Object.fromEntries(ZONES.map((z) => [z.value, z.label]));
const local = (r) => { const [d, t] = String(r.at || "").split("T"); return `${new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })} ${t || ""}`; };
const soon = () => { const d = new Date(Date.now() + 864e5); return `${d.toISOString().slice(0, 10)}T09:00`; };

function edit(r) {
  const people = state.people.filter((p) => p.email && p.active && !p.house).map((p) => `${p.name} <${p.email}>`).join("\n");
  return ask(r ? `Change: ${r.title}` : "New reminder", [...(r ? [] : entityField()),
    { key: "title", label: "Subject", value: r?.title, required: true }, { key: "message", label: "Email text", type: "textarea", value: r?.message },
    { key: "recipients", label: "Send to (email addresses, comma separated)", value: r ? r.recipients.join(", ") : state.me.user.email || "", required: true, hint: people ? `Desk people: ${people.replace(/\n/g, "; ")}` : "" },
    { key: "channel", label: "Send by", options: Object.entries(CHANNEL).map(([value, label]) => ({ value, label })), value: r?.channel || "email", hint: "WhatsApp goes to Desk people with a WhatsApp number in Admin > Team." },
    { key: "at", label: "When (date and time)", type: "datetime-local", value: r?.at || soon(), required: true }, { key: "tz", label: "Time zone", options: ZONES, value: r?.tz || "Asia/Dubai" },
    { key: "repeat", label: "Repeat", options: Object.entries(REPEAT).map(([value, label]) => ({ value, label })), value: r?.repeat || "none" }, { key: "until", label: "Repeat until (optional)", type: "date", value: r?.until || "" }],
    async (v) => { const body = { ...v, until: v.until || null }; r ? await api("PATCH", `reminders/${r.id}`, body) : await api("POST", "reminders", body); toast("Saved."); });
}

export default { id: "reminders", label: "Reminders", tabs: {
  Reminders: async () => {
    const [{ reminders }, st] = await Promise.all([api("GET", scoped("reminders")), api("GET", "reminder-status")]);
    const active = reminders.filter((r) => ["active", "sending", "paused"].includes(r.status)), past = reminders.filter((r) => !active.includes(r));
    const card = (r) => row(r.title, [tag(r.status === "active" ? REPEAT[r.repeat] : r.status, r.status === "active" ? "green" : r.status === "paused" ? "gold" : ""), r.external ? tag("outside the Desk", "gold") : null,
      `${local(r)} ${ZONE[r.tz] || r.tz} · ${CHANNEL[r.channel] || "Email"} to ${r.recipients.join(", ")}${r.attachments?.length ? ` · attached: ${r.attachments.map((a) => a.name).join(", ")}` : ""}${r.sent_count ? ` · sent ${r.sent_count} time${r.sent_count > 1 ? "s" : ""}, last ${when(r.last_sent_at)}` : ""}${r.last_error ? ` · NOT SENT: ${r.last_error}` : ""}`],
      [btn("Change", () => edit(r), "ghost small"), r.status === "active" && btn("Pause", act(() => api("PATCH", `reminders/${r.id}`, { status: "paused" })), "ghost small"),
        r.status === "paused" && btn("Resume", act(() => api("PATCH", `reminders/${r.id}`, { status: "active" })), "ghost small"),
        st.sending && r.status !== "cancelled" && btn("Send now", act(async () => { await api("POST", `reminders/${r.id}/send-now`, {}); toast("Sending within a minute."); }), "ghost small"),
        !["cancelled", "done"].includes(r.status) && btn("Stop", act(() => api("PATCH", `reminders/${r.id}`, { status: "cancelled" })), "no small")]);
    return [head("Reminders", btn("New reminder", () => edit())),
      !st.sending && note("Email sending is not switched on yet, so reminders are kept and go out once it is (owner steps: docs/go-live-keys.md, \"Email reminders\")."),
      note("Ask the Desk can set these for you, e.g. \"remind me and Sara every month on the 25th at 10:00 to file VAT\". Reminders to people outside the Desk wait for an owner's approval."),
      tiles([{ label: "Scheduled", value: String(active.filter((r) => r.status !== "paused").length) }, { label: "Paused", value: String(active.filter((r) => r.status === "paused").length) },
        { label: "Sending", value: st.sending ? "on" : "off", hint: st.from ? `from ${st.from}` : "not connected yet", tone: st.sending ? "green" : "late" }]),
      section("Coming up", list(active, card, "No reminders yet. Press New reminder, or ask the Desk.")),
      past.length ? section("Done and stopped", list(past.slice(0, 30), card, "")) : null];
  },
} };
