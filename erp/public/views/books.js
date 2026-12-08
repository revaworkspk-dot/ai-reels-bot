// Client books: each client's ledger (owners' decisions 124-126). The list of books, then one book's sheet: overview with the upload
// zone, entries (draft, post, reverse), chart of accounts, trial balance, ledger, profit and loss, balance sheet, CSV for auditors.
import { $, api, state, scoped, head, tiles, table, list, row, section, facts, tag, btn, ask, dialog, act, can, writer, note, day, when, money, today,
  setParams, dropzone, upload, shrink, toast, fileLink } from "/ui.js";

const FW = { ifrs: "Full IFRS", "ifrs-sme": "IFRS for SMEs" };
const VAT = { SR: "Standard 5%", ZR: "Zero-rated", EX: "Exempt", OS: "Out of scope", RC: "Reverse charge" };
const ST = { draft: ["draft", "gold"], posted: ["posted", "green"], reversed: ["reversed", "late"] };
const VIEWS = ["Overview", "Entries", "Chart", "Trial balance", "Ledger", "Profit and loss", "Balance sheet"];
const amt = (n) => (n ? Number(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
const boss = () => can("owner", "manager");
if (!document.querySelector('link[href="/views/books.css"]')) document.head.append($("link", { rel: "stylesheet", href: "/views/books.css" }));
const text = (t) => $("span", { textContent: t }); // plain text, no Copy button

function download(name, text) {
  const a = $("a", { href: URL.createObjectURL(new Blob([text], { type: "text/csv" })), download: name }); a.click();
}
async function exportCsv(b, kind, params = {}) {
  const qs = new URLSearchParams({ kind, ...params }).toString(), r = await api("GET", `books/${b.id}/csv?${qs}`); download(r.filename, r.csv);
}

/** The entry editor: lines with a head, debit or credit, and the VAT treatment. VAT lines are added by the Desk. */
function editEntry(b, chart, j) {
  const heads = chart.filter((a) => !a.is_group && a.active), rows = $("div", { className: "lines" });
  const sum = $("p", { className: "note" });
  const line = (l = {}) => {
    const acc = $("select", { className: "acc" }, $("option", { value: "", textContent: "Head..." }), ...heads.map((a) => $("option", { value: a.id, textContent: `${a.code} ${a.name}`, selected: a.id === l.account_id })));
    const dr = $("input", { type: "number", step: "0.01", min: "0", placeholder: "Debit", value: l.debit || "" }), cr = $("input", { type: "number", step: "0.01", min: "0", placeholder: "Credit", value: l.credit || "" });
    const vat = $("select", {}, ...Object.entries(VAT).map(([k, v]) => $("option", { value: k, textContent: v, selected: k === (l.vat_code || "OS") })));
    acc.onchange = () => { const a = heads.find((x) => String(x.id) === acc.value); if (a?.vat_default) vat.value = a.vat_default; total(); };
    const desc = $("input", { placeholder: "Description", value: l.description || "" });
    const r = $("div", { className: "line" }, acc, dr, cr, vat, desc, btn("Remove", () => { r.remove(); total(); }, "ghost small"));
    for (const i of [dr, cr]) i.oninput = total; vat.onchange = total;
    rows.append(r);
  };
  const read = () => [...rows.children].map((r) => { const [acc, dr, cr, vat, desc] = r.querySelectorAll("select, input");
    return { account_id: +acc.value || null, debit: +dr.value || 0, credit: +cr.value || 0, vat_code: vat.value, description: desc.value || null }; }).filter((l) => l.account_id);
  function total() {
    let d = 0, c = 0;
    for (const l of read()) { const sr = l.vat_code === "SR" ? 0.05 : 0, rc = l.vat_code === "RC" ? (l.debit + l.credit) * 0.05 : 0; d += l.debit * (1 + sr) + rc; c += l.credit * (1 + sr) + rc; } // VAT goes on the line's own side
    sum.textContent = `Debits ${amt(d) || "0.00"} · credits ${amt(c) || "0.00"} (VAT included)${Math.abs(d - c) > 0.004 ? ` · difference ${amt(Math.abs(d - c))}` : " · balanced"}`;
  }
  (j?.lines?.filter((l) => l.vat_for == null) || [{}, {}]).forEach(line);
  total();
  const date = $("input", { type: "date", value: j?.date || today() }), memo = $("input", { placeholder: "What this entry is", value: j?.memo || "" }), ref = $("input", { placeholder: "Reference (invoice number)", value: j?.reference || "" });
  const save = async (andPost) => {
    const body = { date: date.value, memo: memo.value, reference: ref.value || null, lines: read() };
    const r = j ? await api("PATCH", `book-journals/${j.id}`, body) : await api("POST", "book-journals", { ...body, book_id: b.id });
    if (andPost) { await api("POST", `book-journals/${r.record.id}/post`, {}); toast("Posted."); } else toast("Saved as a draft.");
  };
  dialog(j ? `Change draft entry` : `New entry: ${b.name}`, [
    $("label", {}, "Date", date), $("label", {}, "Memo", memo), $("label", {}, "Reference", ref),
    note("Put each amount before VAT. Lines marked Standard 5% or Reverse charge get their VAT line added when saved; the bank or payable line carries the full amount."),
    rows, btn("Add a line", () => line(), "ghost small"), sum,
    $("div", { className: "bar", style: "justify-content:start" }, writer() && btn("Save and post", act(async () => { await save(true); document.querySelector("dialog")?.close(); }), "")),
  ], () => save(false), { save: "Save draft", wide: true });
}

function entrySheet(b, j, chart) {
  const lines = j.lines || [];
  return section(`${j.number || "Draft"} · ${day(j.date)}`,
    facts([["Status", tag(...ST[j.status])], ["Memo", j.memo], ["Reference", j.reference], ["Party", j.party], ["Source", { ai: "filed by the AI", manual: "entered by hand", reversal: "reversal" }[j.source] || j.source],
      ["Posted", j.posted_at ? when(j.posted_at) : ""], ["Reverses", j.reverses_id ? `entry #${j.reverses_id}` : ""], ["Reversed by", j.reversed_by ? `entry #${j.reversed_by}` : ""],
      ["Document", j.file_blob ? fileLink({ blob_id: j.file_blob, name: j.file_name || "the document" }) : ""]]),
    table([{ label: "Head", get: (l) => `${l.code} ${l.name}`, copy: false }, { label: "Description", get: (l) => l.description || "" }, { label: "VAT", get: (l) => (l.vat_for != null ? "VAT line" : VAT[l.vat_code] || ""), copy: false },
      { label: "Debit", get: (l) => amt(l.debit), num: true }, { label: "Credit", get: (l) => amt(l.credit), num: true }], lines),
    note(`Debits ${amt(j.debit)} · credits ${amt(j.credit)}${j.difference ? ` · difference ${amt(Math.abs(j.difference))}: it cannot be posted until it balances` : ""}`),
    $("div", { className: "bar", style: "justify-content:start" },
      j.status === "draft" && writer() && btn("Post", act(async () => { await api("POST", `book-journals/${j.id}/post`, {}); toast("Posted."); })),
      j.status === "draft" && writer() && btn("Change", () => editEntry(b, chart, j), "ghost"),
      j.status === "draft" && writer() && btn("Delete draft", act(async () => { if (confirm("Delete this draft?")) await api("DELETE", `book-journals/${j.id}`); setParams({ entry: "" }); }), "no"),
      j.status === "posted" && boss() && btn("Reverse", () => ask(`Reverse ${j.number}`, [{ key: "reason", label: "Why", required: true }, { key: "date", label: "Date of the reversal (leave empty for the same date, or today if that period is locked)", type: "date" }],
        async (v) => { const r = await api("POST", `book-journals/${j.id}/reverse`, { reason: v.reason, date: v.date || undefined }); toast(`Reversed by ${r.reversal.number}. Post the corrected entry next.`); }), "no"),
      btn("Back to entries", () => setParams({ entry: "" }), "ghost")));
}

async function sheet(id, params) {
  const { book: b, chart } = await api("GET", `books/${id}`), view = VIEWS.includes(params.view) ? params.view : "Overview";
  const nav = $("div", { className: "bar", style: "justify-content:start;flex-wrap:wrap" }, ...VIEWS.map((v) => btn(v, () => setParams({ view: v, entry: "" }), v === view ? "" : "ghost small")));
  const top = [head(b.name, btn("All books", () => setParams({ id: "", view: "", entry: "" }), "ghost"), writer() && btn("New entry", () => editEntry(b, chart))), nav];
  const to = params.to || today(), from = params.from || "";
  const period = (withFrom = true) => $("div", { className: "bar", style: "justify-content:start;flex-wrap:wrap" },
    withFrom && $("label", {}, "From ", $("input", { type: "date", value: from, onchange: (e) => setParams({ from: e.target.value }) })),
    $("label", {}, withFrom ? "To " : "At ", $("input", { type: "date", value: to, onchange: (e) => setParams({ to: e.target.value }) })));

  if (view === "Overview") {
    const send = async (files) => { let n = 0; for (const f of files) { try { const blob = await upload(await shrink(f)); await api("POST", "inbox", { blob_id: blob.id, entity: b.entity, ref_type: "book", ref_id: b.id, note: `For the books of ${b.name}` }); n++; } catch (e) { toast(`${f.name}: ${e.message}`, "bad"); } }
      if (n) toast(`${n} file${n > 1 ? "s" : ""} sent. The Desk reads ${n > 1 ? "them" : "it"}, picks the heads and posts, or asks in Approvals when unsure.`); };
    const { "book-journals": recent } = await api("GET", `book-journals?book_id=${b.id}&limit=8`);
    return [...top,
      tiles([{ label: "Framework", value: FW[b.framework] }, { label: "Entries posted", value: String(b.entries) }, { label: "Drafts", value: String(b.drafts), tone: b.drafts ? "gold" : "" },
        { label: "Locked up to", value: b.locked_until ? day(b.locked_until) : "nothing locked" }]),
      writer() && dropzone(`Send ${b.name}'s invoices and receipts`, send),
      section("Details", facts([["Client", b.name], ["TRN", b.trn], ["VAT registered", text(b.vat_registered ? "yes" : "no")], ["Currency", b.currency], ["Financial year starts", new Date(2000, (b.fy_start_month || 1) - 1, 1).toLocaleDateString("en-GB", { month: "long" })],
        ["Books start", b.start_date ? day(b.start_date) : ""], ["Notes", b.notes]]),
        $("div", { className: "bar", style: "justify-content:start;flex-wrap:wrap" },
          boss() && btn("Edit", () => ask(`Books of ${b.name}`, [{ key: "framework", label: "Framework", options: Object.entries(FW).map(([value, label]) => ({ value, label })), value: b.framework },
            { key: "trn", label: "TRN", value: b.trn }, { key: "vat_registered", label: "VAT registered", type: "checkbox", value: !!b.vat_registered }, { key: "currency", label: "Currency", value: b.currency },
            { key: "fy_start_month", label: "Financial year starts in month (1-12)", type: "number", value: b.fy_start_month }, { key: "start_date", label: "Books start on", type: "date", value: b.start_date || "" },
            { key: "notes", label: "Notes", type: "textarea", value: b.notes }], (v) => api("PATCH", `book-clients/${b.id}`, { ...v, fy_start_month: +v.fy_start_month, start_date: v.start_date || null })), "ghost"),
          boss() && btn("Lock a period", () => ask("Lock the books up to a date", [{ key: "until", label: "Nothing can be posted or reversed on or before", type: "date", value: b.locked_until || "" },
            { key: "reason", label: "Reason (needed to open a locked period again; owners only)" }], (v) => api("POST", `book-clients/${b.id}/lock`, { until: v.until || null, reason: v.reason })), "ghost"),
          btn("Journal CSV", () => exportCsv(b, "journal"), "ghost"), btn("Trial balance CSV", () => exportCsv(b, "tb"), "ghost"), btn("Chart CSV", () => exportCsv(b, "chart"), "ghost"))),
      section("Latest entries", list(recent, (j) => row(`${j.number || "Draft"} · ${j.memo || ""}`, [tag(...ST[j.status]), `${day(j.date)} · ${money(j.total, b.currency)}${j.source === "ai" ? " · filed by the AI" : ""}`],
        btn("Open", () => setParams({ view: "Entries", entry: j.id }), "ghost small")), "No entries yet. Send documents above, or press New entry."))];
  }
  if (view === "Entries") {
    if (params.entry) { const { record } = await api("GET", `book-journals/${params.entry}`); return [...top, entrySheet(b, record, chart)]; }
    const st = params.status || "", { "book-journals": js } = await api("GET", `book-journals?book_id=${b.id}${st ? `&status=${st}` : ""}`);
    return [...top, $("div", { className: "bar", style: "justify-content:start" }, ...[["", "All"], ["draft", "Drafts"], ["posted", "Posted"], ["reversed", "Reversed"]].map(([k, l]) => btn(l, () => setParams({ status: k }), k === st ? "" : "ghost small"))),
      table([{ label: "Date", get: (j) => day(j.date) }, { label: "Entry", get: (j) => j.number || "Draft" }, { label: "Memo", get: (j) => j.memo || "" }, { label: "Status", get: (j) => tag(...ST[j.status]) },
        { label: "Amount", get: (j) => amt(j.total), num: true }], js, { onRow: (j) => setParams({ entry: j.id }), empty: "No entries here yet." })];
  }
  if (view === "Chart") {
    const add = () => ask("Add a head", [{ key: "group_code", label: "Under the group", options: chart.filter((a) => a.is_group && a.code.length === 2).map((a) => ({ value: a.code, label: `${a.code} ${a.name}` })) },
      { key: "name", label: "Name", required: true }, { key: "vat_default", label: "Usual VAT", options: Object.entries(VAT).map(([value, label]) => ({ value, label })), value: "SR" }],
      async (v) => { const r = await api("POST", `books/${b.id}/accounts`, v); toast(`Added ${r.account.code} ${r.account.name}.`); });
    return [...top, head("Chart of accounts", boss() && btn("Add a head", add)),
      note("One IFRS-based chart for every client (1 Assets, 2 Liabilities, 3 Equity, 4 Income, 5 Cost of sales, 6 Operating expenses). When nothing fits a document, the AI proposes a new head in Approvals; it never adds one by itself."),
      table([{ label: "Code", get: (a) => a.code, copy: false }, { label: "Head", get: (a) => (a.is_group ? $("b", { textContent: a.name }) : a.name), copy: false }, { label: "Usual VAT", get: (a) => VAT[a.vat_default] || "", copy: false },
        { label: "", get: (a) => (a.is_group ? "" : !a.active ? tag("off", "late") : boss() && !a.system ? btn("Switch off", act(() => api("PATCH", `book-accounts/${a.id}`, { active: false })), "ghost small") : "") }], chart)];
  }
  if (view === "Trial balance") {
    const tb = await api("GET", `books/${b.id}/tb?to=${to}`);
    return [...top, period(false), head(`Trial balance at ${day(tb.to)}`, btn("CSV", () => exportCsv(b, "tb", { to }), "ghost")),
      !tb.balanced && note("The trial balance does not balance. This should never happen: tell the owners."),
      table([{ label: "Code", get: (r) => r.code, copy: false }, { label: "Head", get: (r) => r.name, copy: false }, { label: "Debit", get: (r) => amt(r.debit), num: true }, { label: "Credit", get: (r) => amt(r.credit), num: true }],
        [...tb.rows, { code: "", name: "Total", debit: tb.debit, credit: tb.credit }], { onRow: (r) => r.code && setParams({ view: "Ledger", account: chart.find((a) => a.code === r.code)?.id }), empty: "Nothing posted yet." })];
  }
  if (view === "Ledger") {
    const heads = chart.filter((a) => !a.is_group), acc = params.account || heads.find((a) => a.system === "bank")?.id;
    const g = await api("GET", `books/${b.id}/gl?account_id=${acc}${from ? `&from=${from}` : ""}${params.to ? `&to=${params.to}` : ""}`);
    const pick = $("select", { onchange: (e) => setParams({ account: e.target.value }) }, ...heads.map((a) => $("option", { value: a.id, textContent: `${a.code} ${a.name}`, selected: String(a.id) === String(acc) })));
    return [...top, $("div", { className: "bar", style: "justify-content:start;flex-wrap:wrap" }, pick), period(true),
      head(`${g.account.code} ${g.account.name}`, btn("Journal CSV", () => exportCsv(b, "journal", { ...(from && { from }), ...(params.to && { to: params.to }) }), "ghost")),
      note(`Opening ${amt(g.opening) || "0.00"} · closing ${amt(g.closing) || "0.00"} (debit balances are positive)`),
      table([{ label: "Date", get: (r) => day(r.date) }, { label: "Entry", get: (r) => r.number }, { label: "Description", get: (r) => r.description || r.memo || "" }, { label: "VAT", get: (r) => r.vat_code || "", copy: false },
        { label: "Debit", get: (r) => amt(r.debit), num: true }, { label: "Credit", get: (r) => amt(r.credit), num: true }, { label: "Balance", get: (r) => amt(r.balance) || "0.00", num: true }], g.rows,
        { onRow: (r) => setParams({ view: "Entries", entry: r.journal_id }), empty: "Nothing on this head in this period." })];
  }
  const stmt = (groups, sign) => groups.flatMap((g) => [{ code: g.code, name: g.name, amount: null, group: true }, ...g.items, { code: "", name: `Total ${g.name.toLowerCase()}`, amount: g.total, total: true }]);
  const stmtTable = (rows) => table([{ label: "Code", get: (r) => r.code, copy: false }, { label: "", get: (r) => (r.group || r.total ? $("b", { textContent: r.name }) : r.name), copy: false }, { label: b.currency, get: (r) => (r.amount == null ? "" : amt(r.amount) || "0.00"), num: true }], rows, { empty: "Nothing posted in this period." });
  if (view === "Profit and loss") {
    const p = await api("GET", `books/${b.id}/pl?to=${to}${from ? `&from=${from}` : ""}`);
    return [...top, period(true), head(`Profit and loss, ${day(p.from)} to ${day(p.to)}`), note(`${FW[p.framework]} layout comes with the year-end step; these are the ledger figures.`),
      tiles([{ label: "Income", value: money(p.income, b.currency) }, { label: "Gross profit", value: money(p.gross_profit, b.currency) }, { label: "Operating expenses", value: money(p.expenses, b.currency) },
        { label: p.profit < 0 ? "Loss" : "Profit", value: money(p.profit, b.currency), tone: p.profit < 0 ? "late" : "green" }]), stmtTable(stmt(p.groups))];
  }
  const s = await api("GET", `books/${b.id}/bs?to=${to}`);
  return [...top, period(false), head(`Balance sheet at ${day(s.to)}`), !s.balanced && note("Assets do not equal liabilities plus equity. This should never happen: tell the owners."),
    tiles([{ label: "Assets", value: money(s.assets, b.currency) }, { label: "Liabilities", value: money(s.liabilities, b.currency) }, { label: "Equity", value: money(s.equity, b.currency) }]),
    stmtTable([...stmt(s.groups), { code: "", name: `Profit or loss of earlier years (not yet closed)`, amount: s.earlier_profit, total: true }, { code: "", name: `Profit or loss since ${day(s.year_from)}`, amount: s.year_profit, total: true }])];
}

export default { id: "books", label: "Client books", group: "Departments", area: "books", tabs: {
  Books: async ({ params }) => {
    if (params.id) return sheet(params.id, params);
    const [{ "book-clients": books }, { clients = [] }] = await Promise.all([api("GET", scoped("book-clients")), api("GET", scoped("clients?limit=1000")).catch(() => ({ clients: [] }))]);
    const taken = new Set(books.map((x) => x.client_id)), free = clients.filter((c) => !taken.has(c.id));
    const open = () => ask("Open books for a client", [{ key: "client_id", label: "Client (from the clients register)", options: free.map((c) => ({ value: c.id, label: c.name })), required: true },
      { key: "framework", label: "Framework", options: Object.entries(FW).map(([value, label]) => ({ value, label })), value: "ifrs-sme" }, { key: "trn", label: "TRN (VAT number), if any" },
      { key: "vat_registered", label: "VAT registered", type: "checkbox", value: true }, { key: "fy_start_month", label: "Financial year starts in month (1-12)", type: "number", value: 1 },
      { key: "start_date", label: "Books start on", type: "date" }],
      async (v) => { const r = await api("POST", "book-clients", { ...v, client_id: +v.client_id, fy_start_month: +v.fy_start_month || 1, start_date: v.start_date || null }); setParams({ id: r.record.id }); });
    return [head("Client books", boss() && free.length && btn("Open books for a client", open)),
      note("Each client's own double-entry books, with an IFRS-based chart. Send invoices and receipts on a client's page (or to the Inbox, saying whose they are): the Desk picks the heads and posts, and asks in Approvals when it is unsure."),
      table([{ label: "Client", get: (x) => x.name }, { label: "Framework", get: (x) => FW[x.framework] }, { label: "Entries", get: (x) => String(x.entries), num: true }, { label: "Drafts", get: (x) => String(x.drafts || ""), num: true },
        { label: "Locked up to", get: (x) => (x.locked_until ? day(x.locked_until) : "") }, { label: "Status", get: (x) => tag(x.status, x.status === "active" ? "green" : "") }], books,
        { onRow: (x) => setParams({ id: x.id }), empty: boss() ? "No client books yet. Press \"Open books for a client\" to start one from the clients register." : "No client books yet. An owner or manager opens them." })];
  },
} };
