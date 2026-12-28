// Shared building blocks for every screen of the Desk. All text is written with textContent, never as HTML.
// The look is Fiori (Horizon theme) through UI5 Web Components (ui5-button, ui5-tag, ui5-toast, ...), loaded by /ui5/ui5.js.
export const $ = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.flat().filter((k) => k != null && k !== false)); return e; };
export const state = { me: null, people: [], entity: localStorage.deskEntity || "", refresh: () => {}, busy: 0, dirty: false }; // busy: uploads under way (no self-reload then); dirty: the question to ask before leaving unsaved work
const dlg = () => document.getElementById("dlg"), form = () => document.getElementById("form");

export async function api(method, path, body) {
  const r = await fetch("/api/" + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({ error: "The server sent something unreadable." }));
  if (!r.ok) throw new Error(d.error || "Something went wrong.");
  return d;
}
/** Adds the entity chosen in the top bar to a list address. */
export const scoped = (path) => (state.entity ? path + (path.includes("?") ? "&" : "?") + "entity=" + state.entity : path);
/** The file's type, from its name when the browser left it blank (some computers do for .webp - owner, 15 Dec). */
const BY_EXT = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", pdf: "application/pdf", txt: "text/plain", csv: "text/csv", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
export const imageType = (file) => file.type || BY_EXT[String(file.name || "").split(".").pop().toLowerCase()] || "";
export async function upload(file) {
  state.busy++;
  const r = await fetch("/api/upload", { method: "POST", headers: { "content-type": imageType(file) || "application/octet-stream", "x-file-name": encodeURIComponent(file.name) }, body: file }).finally(() => state.busy--);
  const d = await r.json().catch(() => ({ error: "The upload failed." }));
  if (!r.ok) throw new Error(d.error || "The upload failed.");
  return d.blob;
}
/** Phone photos are large: shrink them in the browser before sending. PDFs and small images pass through. */
export async function shrink(file, max = 2000) {
  if (!imageType(file).startsWith("image/") || file.size < 900_000) return file;
  try {
    const img = await createImageBitmap(file), k = Math.min(1, max / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch { return file; }
}

export const ENTITY = { shortlist: "Shortlist", atc: "Africa Trade Connect", loosegravel360: "LooseGravel360", brickandmortarglobal: "Brick & Mortar Global" };
const TAG = { green: ["Positive"], atc: ["Set2", "8"], gold: ["Critical"], shortlist: ["Set2", "6"], loosegravel360: ["Set2", "3"], brickandmortarglobal: ["Set2", "1"], late: ["Negative"], red: ["Negative"], navy: ["Information"] };
/** A status tag: cls "green" | "gold" | "red" | "late" | "navy" | "atc" | "shortlist" or "" (neutral). */
export const tag = (text, cls = "") => { const [design, scheme] = TAG[cls.split(" ")[0]] || ["Neutral"]; const t = $("ui5-tag", { className: "tag " + cls, textContent: text }); t.setAttribute("design", design); if (scheme) t.setAttribute("color-scheme", scheme); t.setAttribute("hide-state-icon", ""); return t; };
export const etag = (e) => tag(e === "atc" ? "ATC" : "Shortlist", e);
// The Desk shows Dubai time on every device (owner, 10 Dec): a moment in Asia/Dubai, a plain date as it is written.
export const TZ = "Asia/Dubai";
export const day = (iso) => iso ? (iso.length > 10 ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TZ })
  : new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })) : "";
export const when = (iso) => iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ }) : "";
/** Dubai's date n days from now (YYYY-MM-DD). */
export const dubaiDay = (n = 0) => new Date(Date.now() + 4 * 36e5 + n * 864e5).toISOString().slice(0, 10);
/** The hour in Dubai now (0-23). */
export const dubaiHour = () => new Date(Date.now() + 4 * 36e5).getUTCHours();
export const today = () => dubaiDay();
export const money = (n, cur = "AED") => n == null || n === "" ? "" : `${cur} ${Number(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const DESIGN = { ghost: "Default", no: "Negative", gold: "Emphasized" };
/** A button: cls "" (main action) | "ghost" (other actions) | "no" (removes or refuses) | "gold", plus "small". */
export const btn = (text, fn, cls = "") => { const b = $("ui5-button", { className: "b " + cls, textContent: text, onclick: fn }); b.setAttribute("design", DESIGN[cls.split(" ").find((c) => DESIGN[c])] || "Emphasized"); return b; };
export const can = (...roles) => roles.includes(state.me.user.role);
export const writer = () => can("owner", "manager", "staff");
export const has = (area) => state.me.areas.includes(area);
export const person = (id) => state.people.find((u) => u.id === id)?.name || "";
export const peopleOptions = (none = "Nobody yet") => [{ value: "", label: none }, ...state.people.filter((u) => u.role !== "agent" && u.active).map((u) => ({ value: String(u.id), label: u.name }))];
export const label = (k) => k.replace(/[_-]/g, " ").replace(/^./, (c) => c.toUpperCase());
/** Wrap an action: run it, show a problem if there is one, then redraw the screen. */
export const act = (fn) => async () => { try { await fn(); await state.refresh(); } catch (e) { toast(e.message, "bad"); } };
/** A message toast at the bottom of the screen; cls "bad" for a problem. */
export function toast(text, cls = "") {
  const t = $("ui5-toast", { className: "toast " + cls, textContent: text, duration: cls === "bad" ? 6000 : 4000 }); t.setAttribute("placement", "BottomCenter");
  t.addEventListener("close", () => t.remove()); document.body.append(t); requestAnimationFrame(() => { t.open = true; }); setTimeout(() => t.remove(), 9000);
}

/** Go to a screen: go("accounts", "Invoices", { id: 3 }). */
export function go(mod, tab, params) { const qs = params ? "?" + new URLSearchParams(params) : ""; location.hash = `#/${mod}/${encodeURIComponent(tab || "")}${qs}`; }
export function route() {
  const [path, qs] = location.hash.replace(/^#\/?/, "").split("?"), [mod, tab] = path.split("/");
  return { mod: mod || "home", tab: tab ? decodeURIComponent(tab) : "", params: Object.fromEntries(new URLSearchParams(qs || "")) };
}
export function setParams(params) { const r = route(); go(r.mod, r.tab, Object.fromEntries(Object.entries({ ...r.params, ...params }).filter(([, v]) => v != null && v !== ""))); }

function field(f) {
  const input = f.options ? $("select", { name: f.key }, ...f.options.map((o) => $("option", { value: o.value ?? o, textContent: o.label ?? o, selected: String(o.value ?? o) === String(f.value ?? "") })))
    : f.type === "textarea" ? $("textarea", { name: f.key, rows: f.rows || 4, value: f.value ?? "", placeholder: f.placeholder || "" })
    : f.type === "checkbox" ? $("input", { name: f.key, type: "checkbox", checked: !!f.value })
    : $("input", { name: f.key, type: f.type || "text", value: f.value ?? "", required: !!f.required, placeholder: f.placeholder || "", step: f.type === "number" ? (f.step || "any") : undefined });
  return $("label", { className: f.type === "checkbox" ? "check" : "" }, f.type === "checkbox" ? [input, f.label] : [f.label, input], f.hint && $("small", { textContent: f.hint }));
}
/** Ask for a few fields in a dialog. fields: [{ key, label, type, options, required, value, hint, placeholder }]. submit(values) may be async. */
export function ask(title, fields, submit, { save = "Save", wide = false } = {}) {
  return dialog(title, fields.map(field), () => { const v = Object.fromEntries(new FormData(form())); for (const f of fields) if (f.type === "checkbox") v[f.key] = !!form().elements[f.key].checked; return submit(v); }, { save, wide });
}
/** A dialog with any content. onSave may be async; throwing shows the message and keeps the dialog open. */
export function dialog(title, nodes, onSave, { save = "Save", wide = false } = {}) {
  const f = form(), err = $("p", { className: "err" });
  dlg().className = wide ? "wide" : "";
  const saveBtn = onSave && $("ui5-button", { textContent: save }); if (saveBtn) { saveBtn.setAttribute("design", "Emphasized"); saveBtn.setAttribute("type", "Submit"); }
  const close = $("ui5-button", { textContent: onSave ? "Cancel" : "Close", onclick: () => dlg().close() }); close.setAttribute("design", "Transparent");
  // Fiori dialog: title bar, scrolling content, footer toolbar. The hidden native button keeps Enter-to-save in text fields.
  f.replaceChildren($("header", { className: "dh" }, $("h2", { textContent: title })), $("div", { className: "dc" }, ...[nodes].flat().filter(Boolean), err),
    $("footer", { className: "a" }, onSave && $("button", { type: "submit", hidden: true, tabIndex: -1 }), saveBtn, close));
  f.onsubmit = async (ev) => { ev.preventDefault(); if (!onSave) return dlg().close(); try { await onSave(); dlg().close(); await state.refresh(); } catch (e) { err.textContent = e.message; } };
  dlg().showModal();
}
export const closeDialog = () => dlg().close();
export const entityField = (value) => state.me.entities.length > 1 ? [{ key: "entity", label: "Entity", options: state.me.entities.map((e) => ({ value: e, label: ENTITY[e] })), value: value || state.entity || state.me.entities[0] }] : [];

export const head = (title, ...actions) => $("div", { className: "bar" }, $("h2", { textContent: title }), $("div", { className: "a" }, ...actions));
export const note = (text) => $("p", { className: "note", textContent: text });
export const list = (items, row, empty) => items.length ? $("ul", { className: "rows" }, ...items.map(row)) : note(empty);
/** A list row: row(title, meta nodes, action nodes, extra). */
export const row = (title, meta, actions, extra) => $("li", {}, $("div", {}, $("div", { className: "t" }, title), $("div", { className: "m" }, ...[meta].flat())), actions && $("div", { className: "a" }, ...[actions].flat()), extra);
/** Number tiles: [{ label, value, hint, tone: "gold"|"red"|"green", go: "#/..." }] */
export const tiles = (items) => $("div", { className: "tiles" }, ...items.map((t) => $(t.go ? "a" : "div", { className: "tile " + (t.tone || ""), href: t.go || undefined },
  $("span", { className: "k", textContent: t.label }), $("b", { textContent: t.value ?? "0" }), t.hint && $("span", { className: "h", textContent: t.hint }))));
/** A table: cols = [{ label, get: (row) => text or node, num?: true }] */
export function table(cols, rows, { onRow, empty = "Nothing here yet." } = {}) {
  if (!rows.length) return note(empty);
  return $("div", { className: "tablewrap" }, $("table", {}, $("thead", {}, $("tr", {}, ...cols.map((c) => $("th", { className: c.num ? "num" : "", textContent: c.label })))),
    $("tbody", {}, ...rows.map((r) => { const tr = $("tr", { className: onRow ? "click" : "" }, ...cols.map((c) => { const v = c.get(r) ?? "";
      return $("td", { className: c.num ? "num" : "" }, !c.num && c.copy !== false && plain(v) && v !== "" && (c.copy || copyLabel(c.label || "")) ? copyable(v, c.label) : v); })); if (onRow) { tr.tabIndex = 0; tr.onclick = () => onRow(r); tr.onkeydown = (e) => e.key === "Enter" && onRow(r); } return tr; }))));
}
/** Horizontal bars: [{ label, value, note }] */
export function bars(items, { unit = "" } = {}) {
  const max = Math.max(1, ...items.map((i) => +i.value || 0));
  return items.length ? $("div", { className: "bars" }, ...items.map((i) => $("div", { className: "barrow" }, $("span", { className: "bl", textContent: i.label }),
    $("span", { className: "bt" }, $("i", { style: `width:${Math.round(((+i.value || 0) / max) * 100)}%` })), $("span", { className: "bv", textContent: `${unit}${(+i.value || 0).toLocaleString("en-GB")}${i.note ? " · " + i.note : ""}` })))) : note("No numbers yet.");
}
/** Things people copy and paste (names, numbers, TRNs, IDs, emails, phones, IBANs, references): a label like these gets a Copy button
 *  beside a plain-text value, in every fact list and table across the Desk. */
export const COPY_LABEL = /\b(name|names|number|no|trn|vat|passport|emirates id|visa|uid|licen[cs]e|email|e-mail|phone|mobile|whatsapp|iban|swift|account|reference|ref|username|user|code|id|address|bill to|tax|registration)\b/i;
/** A small Copy button for one value. */
export function copyButton(text, what = "Copied") {
  const b = $("button", { type: "button", className: "copy", textContent: "Copy", title: `Copy ${text}`, ariaLabel: `Copy ${text}`, onclick: async (e) => {
    e.stopPropagation(); e.preventDefault();
    try { await navigator.clipboard.writeText(String(text)); b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy"; }, 1500); } catch { toast("This browser would not copy it. Select the text and copy it by hand.", "bad"); } } });
  return b;
}
/** Text with a Copy button. */
export const copyable = (text, what) => (text == null || text === "" ? "" : $("span", { className: "copyable" }, $("span", { textContent: String(text) }), copyButton(text, what)));
const plain = (v) => typeof v === "string" || typeof v === "number";
const NO_COPY = /\b(date|dates|details|expires|expiry|ends|ended|started|issued|valid|status|type|role|roles|share|risk|kind)\b/i; // labels of dates and states: nothing to copy
const copyLabel = (k) => COPY_LABEL.test(k) && !NO_COPY.test(k);
/** Label / value pairs. */
export const facts = (pairs) => $("dl", { className: "facts" }, ...pairs.filter(([, v]) => v != null && v !== "" && v !== false).flatMap(([k, v]) => [$("dt", { textContent: k }),
  $("dd", {}, plain(v) && copyLabel(k) ? copyable(v, k) : v)]));
export const section = (title, ...kids) => $("section", { className: "panel" }, title && $("h3", { textContent: title }), ...kids);
export const split = (...cols) => $("div", { className: "split" }, ...cols);
/** A kanban board: columns = [{ title, items }], card(item) -> node */
export const board = (columns, card) => $("div", { className: "board" }, ...columns.map((c) => $("section", { className: c.cls || "" }, $("h3", {}, c.title, $("span", { textContent: String(c.items.length) })), ...c.items.map(card))));
export const cardBtn = (title, meta, onclick) => $("button", { className: "card", type: "button", onclick }, $("span", { className: "t", textContent: title }), $("span", { className: "m" }, ...[meta].flat().filter(Boolean)));
/** Open a stored file in a new tab. */
export const fileLink = (f, text) => f.blob_id ? $("a", { href: `/api/blobs/${f.blob_id}`, target: "_blank", rel: "noopener", textContent: text || f.name }) : $("span", { textContent: text || f.name });
/** A box to drop or pick files. onFiles(FileList) */
export function dropzone(text, onFiles, { multiple = true, accept = "application/pdf,image/*" } = {}) {
  const input = $("input", { type: "file", multiple, accept, hidden: true, onchange: () => input.files.length && onFiles([...input.files]) });
  const z = $("button", { className: "drop", type: "button", onclick: () => input.click() }, $("ui5-icon", { name: "upload-to-cloud" }), $("b", { textContent: text }), $("span", { textContent: "Drop files here, or tap to choose or take a photo. PDF or picture, up to 15 MB each." }), input);
  z.ondragover = (e) => { e.preventDefault(); z.classList.add("over"); }; z.ondragleave = () => z.classList.remove("over");
  z.ondrop = (e) => { e.preventDefault(); z.classList.remove("over"); if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]); };
  return z;
}
