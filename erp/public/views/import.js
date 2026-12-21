// Admin > Import (owners only): CSV files exported from Supabase (or anywhere) into clients, people, vault logins and other records.
// The file is read in this browser and sent only to the Desk. Nothing is saved until "Import"; a backup is taken first; Undo per import.
import { $, api, state, head, note, section, btn, tag, table, tiles, toast, when, ENTITY, dropzone, upload, shrink, setParams } from "/ui.js";
import { unzip } from "/views/unzip.js";

let cur = null; // { name, text, kind, entity, mapping, label, add, preview }
const STATUS = { new: ["new", "green"], match: ["matches", "gold"], duplicate: ["already there", ""], problem: ["problem", "late"] };

function select(options, value, onchange) {
  const s = $("select", { onchange: () => onchange(s.value) }, ...options.map((o) => $("option", { value: o.value, textContent: o.label, selected: o.value === value })));
  return s;
}

async function run(box) {
  box.replaceChildren(note("Reading the file..."));
  try {
    cur.preview = await api("POST", "data-import", { op: "preview", kind: cur.kind, text: cur.text, entity: cur.entity, mapping: cur.mapping, label: cur.label, options: { add_missing_companies: cur.add } });
    cur.mapping = cur.preview.mapping;
  } catch (e) { box.replaceChildren(note(e.message), btn("Pick another file", () => { cur = null; state.refresh(); }, "ghost")); return; }
  draw(box);
}

function draw(box) {
  const p = cur.preview, c = p.counts;
  const map = table([{ label: "Column in the file", get: (x) => x.header, copy: false }, { label: "Example", get: (x) => x.example, copy: false },
    { label: "Goes to", get: (x) => select(p.targets.filter((t) => !x.secret_looking || t.secret || t.value === "skip").map((t) => ({ value: t.value, label: t.label + (t.secret ? " (sealed)" : "") })), p.mapping[x.header],
      (v) => { cur.mapping = { ...cur.mapping, [x.header]: v }; run(box); }) }], p.columns);
  const rows = table([{ label: "Row", get: (r) => String(r.n), num: true }, { label: "What", get: (r) => tag(...STATUS[r.status]) },
    { label: "Record", get: (r) => r.label || "(no name)", copy: false },
    { label: "Details", get: (r) => [r.match && `matches ${r.match.type} ${r.match.name}`, r.company && `company: ${r.company}`, r.sealed && `${r.sealed} sealed`, r.extra && `${r.extra} extra in notes`, ...r.problems, ...r.notes].filter(Boolean).join(" · "), copy: false }], p.rows);
  const go = btn(`Import ${c.new + c.match} rows`, async () => {
    if (!confirm(`Import ${c.new} new and ${c.match} matching rows into ${ENTITY[cur.entity]}? A backup is taken first, and the whole import can be undone.`)) return;
    go.disabled = true; box.prepend(note("Taking a backup, then importing..."));
    try {
      const r = await api("POST", "data-import", { op: "commit", confirm: true, kind: cur.kind, text: cur.text, entity: cur.entity, mapping: cur.mapping, label: cur.label, options: { add_missing_companies: cur.add } });
      const k = r.import.counts; cur = null;
      toast(`Imported: ${k.created} new, ${k.matched} matched${k.sealed ? `, ${k.sealed} secrets sealed` : ""}${k.failed ? `, ${k.failed} rows could not be saved` : ""}.`);
      if (r.failures?.length) alert(`These rows could not be saved:\n${r.failures.map((f) => `Row ${f.n}: ${f.why}`).join("\n")}`);
      state.refresh();
    } catch (e) { go.disabled = false; toast(e.message, "bad"); }
  });
  go.disabled = !(c.new + c.match);
  const add = $("label", { className: "check" }, $("input", { type: "checkbox", checked: !!cur.add, onchange: (e) => { cur.add = e.target.checked; run(box); } }), " Add companies that are missing from the register");
  box.replaceChildren(
    tiles([{ label: "Rows", value: String(c.rows) }, { label: "New", value: String(c.new), tone: "green" }, { label: "Match existing", value: String(c.match), hint: "blanks are filled, nothing is overwritten", tone: "gold" },
      { label: "Already there", value: String(c.duplicate), hint: "left out" }, { label: "Problems", value: String(c.problem), hint: "left out", tone: c.problem ? "late" : "" },
      ...(c.sealed ? [{ label: "Secrets to seal", value: String(c.sealed) }] : []), ...(c.new_companies ? [{ label: "Companies to add", value: String(c.new_companies) }] : []),
      ...(c.date_doubts ? [{ label: "Dates to check", value: String(c.date_doubts), hint: "day and month could be either way round", tone: "late" }] : [])]),
    section("1. Columns", note("Each column gets a place in the Desk. The first guess is shown; change any. Columns kept as extra details go into the record's notes. Columns that look secret can only be sealed or left out."), map),
    ["people", "logins", "other"].includes(cur.kind) ? add : null,
    section("2. Check the rows", note(p.more ? `The first ${p.rows.length} rows are shown (${p.more} more are checked the same way).` : "Nothing is saved yet."), rows),
    $("div", { className: "bar", style: "justify-content:start" }, go, btn("Cancel", () => { cur = null; state.refresh(); }, "ghost")));
}

function start(data) {
  const box = $("div", {});
  if (cur) { run(box); return box; }
  const kind = select(data.kinds, "clients", () => {}), entity = select(state.me.entities.map((e) => ({ value: e, label: ENTITY[e] })), state.entity || state.me.entities[0], () => {});
  const pick = async (files) => {
    const f = files[0]; if (!f) return;
    if (!/\.(csv|txt|tsv)$/i.test(f.name) && !/csv|text/.test(f.type)) return toast("Pick a CSV file (in Supabase: Table Editor > the table > Export > Export to CSV).", "bad");
    if (f.size > 4 * 1024 * 1024) return toast("The file is over 4 MB: export it in parts.", "bad");
    cur = { name: f.name, text: await f.text(), kind: kind.value, entity: entity.value, label: f.name.replace(/\.[a-z]+$/i, "").slice(0, 120), add: false, mapping: null };
    state.refresh();
  };
  box.append(section("New import", note("Do the companies first, then people, then logins: people and logins find their company by its name or by its Supabase id from the companies file."),
    $("div", { className: "form" }, $("label", {}, "What the file holds ", kind), state.me.entities.length > 1 && $("label", {}, " Into ", entity)),
    dropzone("Drop a CSV file", pick, { multiple: false, accept: ".csv,.tsv,.txt,text/csv" })));
  return box;
}

async function docs(files) { // many documents at once, or a zip of them: each one goes to the Inbox, where the Desk reads and files it
  let list = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name) || f.type === "application/zip" || f.type === "application/x-zip-compressed") {
      try { const got = await unzip(f); list.push(...got.files); if (got.skipped.length) toast(`Left out of ${f.name}: ${got.skipped.length} file(s) that are not PDF or pictures.`); }
      catch (e) { toast(`${f.name}: ${e.message}`, "bad"); }
    } else list.push(f);
  }
  list = list.filter((f) => /pdf|image\//.test(f.type));
  let n = 0;
  for (const [i, f] of list.entries()) {
    toast(`Sending ${i + 1} of ${list.length}...`);
    try { const blob = await upload(await shrink(f)); await api("POST", "inbox", { blob_id: blob.id, entity: state.entity || undefined, note: "From the Supabase move" }); n++; } catch (e) { toast(`${f.name}: ${e.message}`, "bad"); }
  }
  toast(`${n} document(s) sent to the Inbox: the Desk reads and files each one.`);
}

export async function importTab({ params = {} } = {}) {
  if (!state.me || state.me.user.role !== "owner") return [head("Import"), note("Only owners can import.")];
  const data = await api("GET", "data-import");
  if (params.records) {
    const { records } = await api("GET", `data-import/records${params.q ? `?q=${encodeURIComponent(params.q)}` : ""}`);
    return [head("Imported records", btn("Back", () => setParams({ records: null, q: null }), "ghost")),
      table([{ label: "From", get: (r) => r.source, copy: false }, { label: "Title", get: (r) => r.title }, { label: "Client", get: (r) => r.client_name || "" },
        { label: "Details", get: (r) => Object.entries(r.data).map(([k, v]) => `${k}: ${v}`).join(" · "), copy: false }, { label: "Sealed part", get: (r) => (r.vault_item_id ? "in the Vault (Secure notes)" : ""), copy: false }], records, { empty: "No other records imported yet." })];
  }
  const undo = (i) => async () => {
    if (!confirm(`Undo the import "${i.label}"? What it added is removed and what it filled is emptied again. Records changed since are kept.`)) return;
    try { const r = await api("POST", `data-import/${i.id}/undo`, {}); toast(`Undone: ${r.removed} removed, ${r.emptied_fields} fields emptied${r.kept_changed + r.kept_in_use ? `, ${r.kept_changed + r.kept_in_use} kept (changed or in use since)` : ""}.`); state.refresh(); }
    catch (e) { toast(e.message, "bad"); }
  };
  const sum = (k) => [k.created && `${k.created} new`, k.matched && `${k.matched} matched`, k.linked && `${k.linked} linked`, k.sealed && `${k.sealed} sealed`, k.duplicates && `${k.duplicates} already there`, k.problems && `${k.problems} problems`, k.failed && `${k.failed} failed`].filter(Boolean).join(" · ") || "nothing";
  return [head("Import", data.records ? btn(`Imported records (${data.records})`, () => setParams({ records: 1 }), "ghost") : null),
    note("Bring in what is kept elsewhere (e.g. Supabase). The file goes from this browser to the Desk only: never to the AI. Passwords, PINs and security answers are sealed in the Vault on the way in. A backup is taken right before each import is saved."),
    start(data),
    section("Documents", note("Download the files from Supabase Storage (or anywhere), then drop them here: many at once, or one zip. Each PDF or picture goes to the Inbox, where the Desk reads it and files it on the right client or person."),
      dropzone("Drop documents or a zip", docs, { multiple: true, accept: "application/pdf,image/*,.zip,application/zip" })),
    section("Past imports", table([{ label: "When", get: (i) => when(i.created_at), copy: false }, { label: "What", get: (i) => `${i.kind_label}: ${i.label}`, copy: false }, { label: "Result", get: (i) => sum(i.counts), copy: false },
      { label: "Backup", get: (i) => i.backup_id || (data.test ? "test mode" : ""), copy: false }, { label: "", get: (i) => (i.status === "done" ? btn("Undo", undo(i), "no small") : tag(`undone ${when(i.undone_at)}`)) }], data.imports, { empty: "No imports yet." }))];
}
