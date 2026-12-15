// Inbox: drop any document or photo. The AI reads it, names it, and files it where it belongs.
import { $, api, state, scoped, head, list, row, etag, tag, when, day, btn, act, writer, note, dropzone, upload, shrink, toast, fileLink, facts, dialog, closeDialog, ask, label, ENTITY, table, setParams } from "/ui.js";

import { unzip } from "/views/unzip.js";
const STATUS = { reading: ["being read", "gold"], filed: ["filed", "green"], "needs-review": ["needs a look", "late"], failed: ["could not be read", "late"] };
async function send(dropped, extra = {}) { // a zip is opened here and each PDF or picture in it goes in on its own
  let n = 0; const files = [];
  for (const f of dropped) if (/\.zip$/i.test(f.name) || /zip/.test(f.type)) { try { const z = await unzip(f); files.push(...z.files); if (z.skipped.length) toast(`Left out of ${f.name}: ${z.skipped.length} file(s) that are not PDF or pictures.`); } catch (e) { toast(`${f.name}: ${e.message}`, "bad"); } } else files.push(f);
  for (const f of files) { try { const blob = await upload(await shrink(f)); await api("POST", "inbox", { blob_id: blob.id, entity: state.entity || undefined, ...extra }); n++; } catch (e) { toast(`${f.name}: ${e.message}`, "bad"); } }
  if (n) toast(`${n} file${n > 1 ? "s" : ""} sent. ${state.me.ai ? "Reading now." : "Waiting for the AI key to be connected."}`);
  await state.refresh();
  if (n && state.me.ai) for (const ms of [5000, 12000, 25000]) setTimeout(() => location.hash.includes("inbox") && state.refresh(), ms);
}
function open(f) {
  const data = f.data && typeof f.data === "object" ? Object.entries(f.data).filter(([, v]) => v != null && v !== "" && typeof v !== "object") : [];
  dialog(f.name, [facts([["What it is", f.kind && label(f.kind)], ["Summary", f.summary], ["Entity", ENTITY[f.entity]], ["Expires", f.expires && day(f.expires)], ["Filed on", f.ref_type ? `${label(f.ref_type)} #${f.ref_id}` : "Nothing yet"], ["Note", f.notes], ...data.map(([k, v]) => [label(k), String(v)])]),
    f.blob_id && $("p", {}, fileLink(f, "Open the file"), " ", writer() && state.me.ai && f.status !== "reading" && btn(f.ref_type ? "Read again" : "Read and file it", act(async () => {
      await api("POST", `inbox/${f.id}/retry`, {}); closeDialog(); toast("Reading it. A passport, visa or Emirates ID goes on the person it names; a licence on its company."); }), "ghost small"))], null, { wide: true });
}
export default { id: "inbox", label: "Inbox", tabs: {
  Inbox: async () => {
    const { files, ai } = await api("GET", "inbox");
    return [head("Inbox"),
      !ai && note("The AI key is not connected yet: files are stored and will be read as soon as it is."),
      writer() && dropzone("Drop anything here", (fs) => send(fs), { accept: "application/pdf,image/*,.zip,application/zip" }),
      note(`The Desk reads each file and files it by itself: ${state.me.intake.map((t) => t.label.toLowerCase()).join("; ")}.`),
      list(files, (f) => row($("a", { href: "#", textContent: f.name, onclick: (e) => { e.preventDefault(); open(f); } }),
        [etag(f.entity), tag(...(STATUS[f.status] || [f.status])), [f.kind && label(f.kind), f.summary, when(f.created_at)].filter(Boolean).join(" · ")],
        writer() && f.status !== "reading" && [btn("Read again", act(async () => { if (f.status === "filed" && !confirm("Read this document again? What it shows is filed again (dates and details are updated; a receipt already recorded is not added twice).")) return; await api("POST", `inbox/${f.id}/retry`, {}); }), "ghost small")],
        f.status !== "filed" && f.notes && $("pre", { textContent: f.notes })), "Nothing has been sent in yet.")];
  },
  Documents: async ({ params }) => {
    const q = params.q || "", kind = params.kind || "";
    const { files } = await api("GET", scoped(`files?limit=500${q ? "&q=" + encodeURIComponent(q) : ""}${kind ? "&kind=" + encodeURIComponent(kind) : ""}`));
    const kinds = [...new Set(files.map((f) => f.kind).filter(Boolean))].sort();
    const search = $("input", { type: "search", placeholder: "Find a document", value: q, onchange: (e) => setParams({ q: e.target.value }) });
    const pick = $("select", { ariaLabel: "Kind", onchange: (e) => setParams({ kind: e.target.value }) }, $("option", { value: "", textContent: "Every kind" }), ...[...new Set([kind, ...kinds].filter(Boolean))].map((k) => $("option", { value: k, textContent: label(k), selected: k === kind })));
    if (params.file) { const f = files.find((x) => String(x.id) === params.file); if (f) setTimeout(() => open(f)); }
    return [head("Documents", $("span", { className: "inline" }, search), pick,
        writer() && btn("Add a link", () => ask("A document kept somewhere else", [{ key: "name", label: "Name", required: true }, { key: "kind", label: "Kind" }, { key: "location", label: "Where it is (address or folder)", required: true }, { key: "expires", label: "Expires", type: "date" }, { key: "notes", label: "Notes", type: "textarea" }], (v) => api("POST", "files", { ...v, entity: state.entity || undefined })), "ghost")),
      table([{ label: "Document", get: (f) => f.name }, { label: "Kind", get: (f) => f.kind && label(f.kind) }, { label: "Entity", get: (f) => etag(f.entity) }, { label: "Area", get: (f) => f.area === "core" ? "" : label(f.area) },
        { label: "Expires", get: (f) => f.expires && day(f.expires) }, { label: "Added", get: (f) => day(f.created_at) }], files, { onRow: open, empty: "No documents yet. Everything dropped in the Inbox lands here, named and sorted." })];
  },
} };
