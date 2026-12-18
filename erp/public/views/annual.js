// Annual accounts and corporate tax: the section on each client's sheet (years, files, figures, checks, CT, share links) and the
// Clients > Accounts and tax tab (deadlines across clients, years to check, clients not tracked yet).
import { $, api, state, scoped, head, tiles, table, list, row, section, tag, btn, ask, dialog, act, writer, can, note, day, when, money, today, upload, fileLink, toast, facts } from "/ui.js";

const STATUS = { expected: ["Waiting for the accounts", "gold"], received: ["Received, not read", ""], reading: ["Reading", ""], read: ["Read: check the figures", "gold"], checked: ["Checked", "green"] };
const CT = { "not-started": ["CT not started", ""], "figures-ready": ["CT figures ready", "gold"], filed: ["CT filed", "green"], paid: ["CT paid", "green"], "not-required": ["No CT return", ""] };
const FIG = [["revenue", "Revenue"], ["expenses", "Expenses"], ["profit", "Profit or loss"], ["total_assets", "Total assets"], ["total_liabilities", "Total liabilities"], ["equity", "Equity (net assets)"], ["cash", "Cash and bank"]];
const st = (map, k) => tag(...(map[k] || [k, ""]));
const left = (n) => (n == null ? "" : n < 0 ? tag(`${-n} days late`, "late") : n <= 30 ? tag(`${n} days left`, "gold") : `${n} days left`);
const mmdd = (v) => (v ? new Date(`2024-${v}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }) : "");
async function copy(text) { try { await navigator.clipboard.writeText(text); toast("Copied."); } catch { toast("This browser would not copy it. Select the text and copy it by hand.", "bad"); } }
const lastDec = () => `${+today().slice(0, 4) - 1}-12-31`;

function profileDialog(c, p) {
  ask(`Financial year of ${c.name}`, [
    { key: "fy_end", label: "Financial year ends on (month and day)", type: "date", value: p ? `${lastDec().slice(0, 4)}-${p.fy_end}` : lastDec(), hint: "Any year: only the day and month are kept." },
    { key: "accounts_days", label: "Days after the year end that the accounts are due", type: "number", value: p?.accounts_days ?? 180, hint: "Set by the free zone or authority (often 6 months). Check it for each client." },
    { key: "audit_required", label: "An audit is required", type: "checkbox", value: !!p?.audit_required },
    { key: "ct_registered", label: "Registered for corporate tax (a return is due 9 months after the year end)", type: "checkbox", value: p ? !!p.ct_registered : true },
    { key: "first_year", label: "First year to track (its year end, optional)", type: "date", value: p?.first_year || "", hint: "Up to three years back. Left empty: the latest year that has ended." },
    { key: "notes", label: "Notes", type: "textarea", value: p?.notes || "" }],
  (v) => api("POST", `annual-profile/${c.id}`, { ...v, accounts_days: +v.accounts_days }).then(() => toast("Saved. The deadlines are under Expiries.")));
}
function addDialog(c, fy) {
  const files = $("input", { type: "file", multiple: true, accept: ".xlsx,.pdf,.csv,image/*" });
  const fyIn = $("input", { type: "date", value: fy || lastDec(), max: today() }), audited = $("input", { type: "checkbox" }), auditor = $("input", { placeholder: "Optional" });
  dialog(`Annual accounts of ${c.name}`, [note("Excel (.xlsx), PDF or photos of the statements. The files are kept exactly as received in the client's file; the AI reads the figures and checks that the statements agree."),
    $("label", {}, "Financial year ended", fyIn), $("label", {}, "Files", files), $("label", { className: "check" }, audited, "These accounts are audited"), $("label", {}, "Auditor", auditor)],
  async () => {
    if (!files.files.length) throw new Error("Pick at least one file");
    const blobs = []; for (const f of files.files) blobs.push((await upload(f)).id);
    const r = await api("POST", `annual-add/${c.id}`, { fy_end: fyIn.value, blobs, audited: audited.checked, auditor: auditor.value || undefined });
    toast(r.reading ? "Filed. The AI is reading the figures now." : "Filed. The figures are read once the AI is switched on.");
  }, { save: "File them", wide: true });
}
function ctDialog(y) {
  ask(`Corporate tax, ${y.label}`, [
    { key: "ct_status", label: "Status", options: Object.entries(CT).map(([value, [label]]) => ({ value, label })), value: y.ct_status },
    { key: "ct_reference", label: "FTA reference", value: y.ct_reference || "" },
    { key: "ct_filed_on", label: "Filed on", type: "date", value: y.ct_filed_on || "" }, { key: "ct_paid_on", label: "Paid on", type: "date", value: y.ct_paid_on || "" }],
  (v) => api("PATCH", `annual-accounts/${y.id}`, Object.fromEntries(Object.entries(v).filter(([, x]) => x !== ""))));
}
function shareDialog(c, years) {
  const boxes = years.filter((y) => y.files.length).map((y) => $("label", { className: "check" }, $("input", { type: "checkbox", value: y.id, checked: y === years.find((x) => x.files.length) }), y.label[0].toUpperCase() + y.label.slice(1)));
  if (!boxes.length) return toast("File a year's accounts first.", "bad");
  const who = $("input", { placeholder: "e.g. Sample Bank, relationship manager" }), daysIn = $("select", {}, ...[[7, "7 days"], [30, "30 days"], [90, "90 days"]].map(([v, l]) => $("option", { value: v, textContent: l, selected: v === 30 })));
  dialog(`Share accounts of ${c.name}`, [note("A private page with the chosen years' files, for a banker or auditor. It works until the end date, you can stop it at any time, and every opening is logged here. The address is shown once."),
    $("label", {}, "Who it is for", who), ...boxes, $("label", {}, "Open for", daysIn)],
  async () => {
    const r = await api("POST", `annual-share/${c.id}`, { name: who.value, years: boxes.map((b) => b.firstChild).filter((x) => x.checked).map((x) => +x.value), days: +daysIn.value });
    const url = location.origin + r.path;
    setTimeout(() => dialog("Send this link", [note(`It works until ${day(r.expires)}. It is not shown again: copy it now.`),
      $("input", { className: "linkbox", readOnly: true, value: url, onfocus: (e) => e.target.select() }), $("div", { className: "a" }, btn("Copy the link", () => copy(url), "small"))], null, { wide: true }));
  }, { save: "Make the link", wide: true });
}
function figures(y) {
  const cur = y.figures || {}, pr = y.prior || {}, cy = y.currency || "AED";
  const rows = FIG.filter(([k]) => cur[k] != null || pr[k] != null).map(([k, l]) => ({ l, a: cur[k], b: pr[k] }));
  return rows.length ? table([{ label: "", get: (r) => r.l }, { label: "This year", get: (r) => money(r.a, cy), num: true }, { label: "Year before", get: (r) => money(r.b, cy), num: true }], rows) : null;
}
function yearCard(c, y, s) {
  const w = writer(), e = y.ct_estimate, checks = y.flags.filter((f) => f.level === "check");
  return $("div", { className: "panel" },
    $("p", { className: "t" }, $("b", { textContent: y.label[0].toUpperCase() + y.label.slice(1) }), " ", st(STATUS, y.status), " ", st(CT, y.ct_status), y.audited ? [" ", tag("Audited", "navy")] : y.audit_required ? [" ", tag("Audit needed", "gold")] : null),
    $("p", { className: "m" }, ...[y.status === "expected" || (y.audit_required && !y.audited) ? [`Accounts due ${day(y.accounts_due)} `, left(y.accounts_days_left), " · "] : null,
      !["filed", "paid", "not-required"].includes(y.ct_status) ? [`CT return due ${day(y.ct_due)} `, left(y.ct_days_left)] : y.ct_filed_on ? `CT filed ${day(y.ct_filed_on)}${y.ct_reference ? ` (${y.ct_reference})` : ""}` : null].flat().filter(Boolean)),
    y.files.length > 0 && $("p", {}, ...y.files.flatMap((f, i) => [i ? " · " : "", fileLink(f)])),
    y.summary && note(y.summary),
    figures(y),
    y.flags.length > 0 && $("ul", { className: "checklist" }, ...y.flags.map((f) => $("li", { className: f.level === "check" ? "todo" : "" }, $("b", { textContent: f.level === "check" ? "Check" : "Note" }), $("span", { textContent: f.text })))),
    e && (e.notes || []).length > 0 && $("div", {}, e.tax_estimate != null && $("p", {}, $("b", { textContent: `Corporate tax estimate: ${money(e.tax_estimate)}` }),
      e.sbr_possible ? ` (without the relief: ${money(e.tax_without_relief)})` : ""), ...e.notes.map((n) => note(n))),
    y.tb_totals && note(`Trial balance: ${y.tb.length} lines, debits ${money(y.tb_totals.debit, y.currency)}, credits ${money(y.tb_totals.credit, y.currency)}.`),
    y.books_note && note(y.books_note),
    w && $("div", { className: "a" },
      btn(y.files.length ? "Add files" : "Add the accounts", () => addDialog(c, y.fy_end), "ghost small"),
      y.files.length > 0 && y.status !== "reading" && btn("Read again", act(() => api("POST", `annual-accounts/${y.id}/read`, {}).then(() => toast("Reading again."))), "ghost small"),
      y.status === "read" && btn("Figures checked", act(() => api("PATCH", `annual-accounts/${y.id}`, { status: "checked" })), "small"),
      !!y.audit_required && !y.audited && y.files.length > 0 && btn("Audit report in", act(() => api("PATCH", `annual-accounts/${y.id}`, { audited: true })), "ghost small"),
      btn("Corporate tax", () => ctDialog(y), "ghost small"),
      s.can_books && y.tb.length > 0 && !y.book_journal_id && btn(s.book ? "Opening balances to Client books" : "Open books first", s.book
        ? act(() => api("POST", `annual-accounts/${y.id}/to-books`, {}).then(() => toast("Matching the trial balance to the chart. The draft entry appears in Client books.")))
        : () => { location.hash = "#/books/Books"; }, "ghost small"),
      y.book_journal_id && btn("See the opening entry", () => { location.hash = `#/books/Books?id=${s.book?.id || ""}`; }, "ghost small")),
    checks.length > 0 && y.status === "read" && note("Look at the points marked Check before you press Figures checked."));
}

/** The section on a client's sheet. */
export function clientAnnual(c) {
  const box = section("Annual accounts and tax", note("Loading..."));
  api("GET", `annual-sheet/${c.id}`).then((s) => {
    const p = s.profile, w = writer(), boss = can("owner", "manager");
    box.replaceChildren(...[$("h3", { textContent: `Annual accounts and tax · ${s.years.filter((y) => y.files.length).length} year${s.years.filter((y) => y.files.length).length === 1 ? "" : "s"} on file` }),
      p ? facts([["Financial year ends", mmdd(p.fy_end)], ["Accounts due", `${p.accounts_days} days after the year end${p.audit_required ? ", audited" : ""}`],
        ["CT return", p.ct_registered ? "due 9 months after the year end" : "not registered for corporate tax"], ["CT number", s.client.ct_no], ["Tracking", p.active ? "on" : "off"], ["Notes", p.notes]])
        : note("Not tracked yet. Set the financial year end and the Desk keeps the accounts and corporate tax deadlines under Expiries, adds tasks before they are due and asks whether the return is filed."),
      w && $("div", { className: "a" }, btn("Add annual accounts", () => addDialog(c), ""), btn(p ? "Change the year end" : "Set the financial year end", () => profileDialog(c, p), "ghost small"),
        boss && s.years.some((y) => y.files.length) && btn("Share with a bank or auditor", () => shareDialog(c, s.years), "ghost small")),
      ...s.years.map((y) => yearCard(c, y, s)),
      s.shares.length > 0 && $("h3", { textContent: "Shared with" }),
      s.shares.length > 0 && list(s.shares, (sh) => row(sh.name, [sh.open ? tag("Open", "green") : tag("Stopped"), " ", [sh.expires && `until ${day(sh.expires)}`,
        `years ${s.years.filter((y) => sh.years.includes(y.id)).map((y) => y.fy_end.slice(0, 4)).join(", ") || "removed"}`, `${sh.opens} opening${sh.opens === 1 ? "" : "s"}`, sh.last_open && `last ${when(sh.last_open)}`].filter(Boolean).join(" · ")],
        [boss && sh.open && btn("Stop", act(() => api("POST", `annual-share/${c.id}/stop`, { share_id: sh.id })), "no small"),
          sh.opens_log.length > 0 && btn("Openings", () => dialog(`Openings: ${sh.name}`, [table([{ label: "When", get: (o) => when(o.at) }, { label: "What", get: (o) => o.what }], sh.opens_log)]), "ghost small")].filter(Boolean)))]
      .filter(Boolean));
  }).catch((e) => box.replaceChildren(note(e.message)));
  return box;
}

/** Clients > Accounts and tax. */
export async function annualTab() {
  const o = await api("GET", scoped("annual-overview")), boss = can("owner", "manager"), late = o.due.filter((d) => d.days_left < 0).length;
  const goClient = (r) => { location.hash = `#/clients/Clients?id=${r.client_id}`; };
  return [head("Accounts and tax", boss && o.untracked.length > 0 && btn(`Track ${o.untracked.length} more client${o.untracked.length === 1 ? "" : "s"}`, () => ask("Track every live company client",
      [{ key: "fy_end", label: "Their financial year ends on", type: "date", value: lastDec(), hint: "Used for all of them; change a client's own year end on its sheet." }],
      (v) => api("POST", "annual-track", { fy_end: v.fy_end }).then((r) => toast(`${r.tracked} client${r.tracked === 1 ? "" : "s"} now tracked.`))), "ghost")),
    note("Each client's annual accounts by financial year, kept in its file, with the deadlines for the accounts, the audit and the corporate tax return. The Desk adds a task before accounts are due and asks whether the CT return is filed. Corporate tax figures are estimates from the accounts for the person filing."),
    tiles([{ label: "Due in 120 days", value: String(o.due.length), tone: o.due.length ? "gold" : "" }, { label: "Late", value: String(late), tone: late ? "red" : "green" },
      { label: "Years on file", value: String(o.filed), hint: `${o.years} year${o.years === 1 ? "" : "s"} tracked` }, { label: "Not tracked", value: String(o.untracked.length), hint: "live company clients" }]),
    section("Coming up and late", table([{ label: "Client", get: (r) => r.client }, { label: "What", get: (r) => `${r.what}, year ended ${day(r.fy_end)}` },
      { label: "Due", get: (r) => $("span", {}, day(r.due), " ", left(r.days_left)) }], o.due, { onRow: goClient, empty: "Nothing due in the next 120 days." })),
    o.to_check.length > 0 && section("Figures to check", list(o.to_check, (r) => row(`${r.client} · ${r.label}`, [`${r.flags} point${r.flags === 1 ? "" : "s"} raised`], btn("Open", () => goClient(r), "ghost small")))),
    section("Not tracked yet", list(o.untracked, (r) => row(r.name, [], btn("Open", () => goClient({ client_id: r.id }), "ghost small")), "Every live company client is tracked."))].filter(Boolean);
}
