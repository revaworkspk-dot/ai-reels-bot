// Vault: shared logins and portal accounts (sealed on the server, shown only on request, every look written down),
// the document library across departments, and for owners who can open what.
import { $, api, state, scoped, head, tiles, table, list, row, facts, section, tag, etag, btn, ask, dialog, closeDialog, writer, can, note, day, when, label, setParams,
  entityField, peopleOptions, person, fileLink, toast, ENTITY } from "/ui.js";

const HIDE_AFTER = 30000;
const SHARE = { private: "Only the owners and the person looking after it", all: "Everyone who works in the Vault", people: "Chosen people" };
const ACTIONS = { create: "added", update: "changed", rotate: "secret changed", reveal: "secret looked at", delete: "removed", "step-add": "sign-in step added", "step-change": "sign-in step changed", "step-remove": "sign-in step removed" };
let TYPES = [], STEPS = [], CLIENTS = [], PROVIDERS = []; // login types and sign-in step kinds, as the server describes them (filled by the Passwords tab)
const stepOf = (k) => STEPS.find((f) => f.value === k) || { label: k, detail: "Details" };
const secretWord = (kind) => (kind === "note" ? "Secret text" : kind === "api_key" ? "Key" : "Password");
const safeUrl = (u) => (/^https:\/\//i.test(u || "") ? u : null);
const onClose = (fn) => document.getElementById("dlg").addEventListener("close", fn, { once: true });
const field = (text, input, hint) => $("label", {}, text, input, hint && $("small", { textContent: hint }));

/** A random password made in the browser; it is never sent anywhere until the item is saved. */
function generate(length = 20) {
  const sets = ["abcdefghijkmnpqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", "23456789", "!@#$%*-_=+?"], every = sets.join("");
  const pick = (chars) => { const max = 256 - (256 % chars.length), b = new Uint8Array(1); do crypto.getRandomValues(b); while (b[0] >= max); return chars[b[0] % chars.length]; };
  const out = [...sets.map(pick), ...Array.from({ length: Math.max(12, length) - sets.length }, () => pick(every))];
  for (let i = out.length - 1; i > 0; i--) { const max = 256 - (256 % (i + 1)), b = new Uint8Array(1); do crypto.getRandomValues(b); while (b[0] >= max); const j = b[0] % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join("");
}
/** A plain hint, not a guarantee: length and variety. */
function strength(s) {
  if (!s) return ["", ""];
  const pool = (/[a-z]/.test(s) ? 26 : 0) + (/[A-Z]/.test(s) ? 26 : 0) + (/\d/.test(s) ? 10 : 0) + (/[^A-Za-z0-9]/.test(s) ? 32 : 0), bits = s.length * Math.log2(pool || 1);
  if (s.length < 12 || new Set(s).size < 6 || bits < 60 || /pass ?word|123456|qwerty|letmein|welcome/i.test(s)) return ["Weak: too short or too simple. Use Generate, or a long phrase (15 characters or more).", "late"];
  return bits < 80 ? ["Fair: longer would be better.", "gold"] : bits < 110 ? ["Good.", "green"] : ["Strong.", "green"];
}

let wipe = null;
/** Ask the server for the secret (this writes a history line) and put it on the clipboard for 30 seconds. */
async function copySecret(it) {
  const got = api("POST", `vault-items/${it.id}/reveal`, { how: "copy" }).then((r) => r.secret);
  try {
    if (window.ClipboardItem && navigator.clipboard?.write) await navigator.clipboard.write([new ClipboardItem({ "text/plain": got.then((t) => new Blob([t], { type: "text/plain" })) })]).catch(async () => navigator.clipboard.writeText(await got));
    else await navigator.clipboard.writeText(await got);
  } catch (e) { return toast(e instanceof DOMException ? "This browser would not copy it. Use Show instead." : e.message, "bad"); }
  toast("Copied. The clipboard is cleared in 30 seconds.");
  clearTimeout(wipe); wipe = setTimeout(() => navigator.clipboard.writeText(" ").catch(() => {}), HIDE_AFTER);
}
async function copyText(text, what) { try { await navigator.clipboard.writeText(text); toast(`${what} copied.`); } catch { toast("This browser would not copy it.", "bad"); } }

function sharedText(it) {
  if (it.shared_with === "all") return SHARE.all;
  return it.shared_with.length ? it.shared_with.map((id) => person(id) || `person #${id}`).join(", ") : SHARE.private;
}
const vaultPeople = () => state.people.filter((u) => u.active && !u.house && u.role !== "agent" && u.areas.includes("vault"));

/** Add or change an item. An empty secret box on an existing item keeps what is stored. */
function editItem(it, keyReady) {
  const isNew = !it, manage = isNew || it.can_manage, v = it || { kind: "login", shared_with: [], rotate_days: 0, owner_id: state.me.user.id };
  const input = (props) => $("input", { type: "text", ...props });
  const entity = isNew && state.me.entities.length > 1 && $("select", {}, ...state.me.entities.map((e) => $("option", { value: e, textContent: ENTITY[e], selected: e === (state.entity || state.me.entities[0]) })));
  const kind = $("select", {}, ...[["login", "Login"], ["portal", "Portal (government, free zone, bank)"], ["api_key", "API key"], ["note", "Secure note"]].map(([k, t]) => $("option", { value: k, textContent: t, selected: k === v.kind })));
  const ltype = $("select", {}, $("option", { value: "", textContent: "Not said" }), ...TYPES.map((t) => $("option", { value: t.value, textContent: t.label, selected: t.value === v.login_type })));
  const providerList = $("datalist", { id: "vault-providers" }, ...PROVIDERS.map((n) => $("option", { value: n })));
  const provider = input({ value: v.provider || "", placeholder: "e.g. FTA (EmaraTax), Emirates NBD" }); provider.setAttribute("list", "vault-providers");
  const title = input({ value: v.title || "", required: true, placeholder: "e.g. Free zone portal" }), url = input({ type: "url", value: v.url || "", placeholder: "https://" }), username = input({ value: v.username || "", autocomplete: "off" });
  const secret = $("input", { type: "password", autocomplete: "new-password", placeholder: it?.has_password ? "Leave empty to keep the stored one" : "" });
  const hint = $("small", {}), showHint = () => { const [t, cls] = kind.value === "note" ? ["", ""] : strength(secret.value); hint.textContent = t; hint.className = cls ? "tag " + cls : ""; };
  secret.oninput = showHint;
  const tools = $("div", { className: "a" }, btn("Generate", () => { secret.value = generate(); secret.type = "text"; showHint(); }, "ghost small"), btn("Show or hide", () => { secret.type = secret.type === "password" ? "text" : "password"; }, "ghost small"));
  const secretLabel = $("span", { textContent: secretWord(v.kind) });
  kind.onchange = () => { secretLabel.textContent = secretWord(kind.value); tools.firstChild.hidden = kind.value === "note"; showHint(); };
  const otp = input({ value: v.otp_note || "", placeholder: "e.g. codes go to the office phone" }), client = input({ value: v.client_id ? "" : v.client_name || "", placeholder: "Only if the client is not on the register" });
  const clientPick = $("select", {}, $("option", { value: "", textContent: "Our own (no client)" }), ...CLIENTS.map((c) => $("option", { value: String(c.id), textContent: c.name, selected: c.id === v.client_id || (isNew && String(c.id) === String(new URLSearchParams(location.hash.split("?")[1] || "").get("client") || "")) })));
  const notes = $("textarea", { rows: 3, value: v.notes || "" }), rotate = input({ type: "number", min: "0", max: "3650", step: "1", value: String(v.rotate_days ?? 90) });
  const owner = $("select", {}, ...peopleOptions("Nobody").map((o) => $("option", { value: o.value, textContent: o.label, selected: o.value === String(v.owner_id ?? "") })));
  const mode = $("select", {}, ...Object.entries(SHARE).map(([k, t]) => $("option", { value: k, textContent: t, selected: k === (v.shared_with === "all" ? "all" : v.shared_with.length ? "people" : "private") })));
  const boxes = vaultPeople().filter((u) => u.role !== "owner").map((u) => $("label", { className: "check" }, $("input", { type: "checkbox", value: String(u.id), checked: v.shared_with !== "all" && v.shared_with.includes(u.id) }), u.name));
  const chosen = $("div", {}, ...(boxes.length ? boxes : [note("Nobody else has the Vault area yet. An owner gives it in Admin, Team.")]));
  const showChosen = () => { chosen.hidden = mode.value !== "people"; }; mode.onchange = showChosen; showChosen(); tools.firstChild.hidden = v.kind === "note";
  onClose(() => { secret.value = ""; });
  dialog(isNew ? "New vault item" : `Change: ${it.title}`, [
    !keyReady && note("The vault key is not set up yet, so a secret cannot be saved. The other details can."),
    entity && field("Entity", entity), field("Kind", kind), field("Provider", provider, "The authority, bank or service. Left empty, the Desk fills it from the address."), providerList, field("Type of account", ltype, "Tells the Desk which sign-in steps to expect (codes, memorable words, PINs)."), field("Name", title), field("Address", url, "Starts with https://"), field("Username", username),
    $("label", {}, secretLabel, secret, hint), tools,
    field("Notes on codes", otp, "Older free-text note. Use the sign-in steps on the item for codes, questions and PINs."), field("Client", clientPick, "Whose account this is. Logins are grouped by client."), field("Client name (not on the register)", client),
    field("Notes", notes, "Notes are not sealed: never write a password here."), field("Change every (days)", rotate, "0 = no reminder (recommended: change it when it may have leaked or someone leaves)."),
    manage && field("Looked after by", owner), manage && field("Who can see it", mode), manage && chosen,
  ].filter(Boolean), async () => {
    const body = { kind: kind.value, login_type: ltype.value, provider: provider.value, title: title.value, url: url.value, username: username.value, otp_note: otp.value, client_id: clientPick.value ? +clientPick.value : "", client_name: clientPick.value ? undefined : client.value, notes: notes.value, rotate_days: rotate.value === "" ? 0 : +rotate.value };
    if (secret.value) body.secret = secret.value;
    if (manage) Object.assign(body, { owner_id: owner.value ? +owner.value : "", shared_with: mode.value === "all" ? "all" : mode.value === "people" ? boxes.map((b) => b.firstChild).filter((c) => c.checked).map((c) => +c.value) : [] });
    if (isNew) await api("POST", "vault-items", { ...body, entity: entity ? entity.value : state.entity || undefined }); else await api("PATCH", `vault-items/${it.id}`, body);
    secret.value = "";
  }, { wide: true });
}

/** Add or change one sign-in step (a code by email, a security question, a PIN...). An empty secret box keeps what is stored. */
function editStep(item, f, keyReady, after, preset) {
  const kind = $("select", { disabled: !!f }, ...STEPS.map((k) => $("option", { value: k.value, textContent: k.label, selected: k.value === (f?.kind || preset || item.missing?.[0]?.kind) })));
  const detail = $("input", { type: "text", value: f?.detail || "" }), detailLabel = $("span", {}), detailBox = $("label", {}, detailLabel, detail);
  const holder = $("select", {}, $("option", { value: "", textContent: "Nobody in particular" }), ...state.people.filter((u) => u.active && u.role !== "agent").map((u) => $("option", { value: String(u.id), textContent: u.name, selected: u.id === f?.holder_id })));
  const holderBox = field("Whose inbox, phone or device", holder, "If this person leaves, the Desk reminds you to move it.");
  const secret = $("input", { type: "password", autocomplete: "new-password", placeholder: f?.has_secret ? "Leave empty to keep the stored one" : "" }), secretLabel = $("span", {});
  const secretBox = $("label", {}, secretLabel, secret, $("div", { className: "a" }, btn("Random answer", () => { secret.value = generate(16).replace(/[^A-Za-z0-9]/g, ""); secret.type = "text"; }, "ghost small"),
    btn("Show or hide", () => { secret.type = secret.type === "password" ? "text" : "password"; }, "ghost small")));
  const show = () => { const k = stepOf(kind.value); detailLabel.textContent = k.detail; holderBox.hidden = !k.holder; secretBox.hidden = !k.secret; secretLabel.textContent = k.secret || ""; };
  kind.onchange = show; show(); onClose(() => { secret.value = ""; });
  dialog(f ? `Change: ${stepOf(f.kind).label}` : `Add a way in: ${item.title}`, [field("Kind of step", kind), detailBox, holderBox, secretBox,
    !keyReady && note("The vault key is not set up yet, so a secret part cannot be saved.")], async () => {
    const body = { detail: detail.value, holder_id: holder.value ? +holder.value : "" };
    if (!secretBox.hidden && secret.value) body.secret = secret.value;
    if (f) await api("PATCH", `vault-factors/${f.id}`, body); else await api("POST", "vault-factors", { ...body, item_id: item.id, kind: kind.value });
    secret.value = ""; if (after) setTimeout(after, 300); // after this dialog has closed
  }, { wide: true });
}
/** The ways into an account, each with its own Show / Copy for a secret part. */
function stepsSection(item, keyReady, reopen) {
  const w = writer();
  const reveal = async (f, how, out) => { try { const { secret } = await api("POST", `vault-factors/${f.id}/reveal`, { how }); if (how === "copy") return copyText(secret, stepOf(f.kind).label); out.textContent = secret; setTimeout(() => { out.textContent = "Hidden"; }, HIDE_AFTER); } catch (e) { toast(e.message, "bad"); } };
  return section("How to sign in", [
    item.sign_in && $("p", { textContent: item.sign_in }),
    list(item.factors, (f) => { const out = $("code", { textContent: f.has_secret ? "Hidden" : "" });
      return row(stepOf(f.kind).label, [f.detail, f.holder_name && ` · ${f.holder_name}`, f.has_secret && " · ", f.has_secret && out].filter(Boolean),
        [f.has_secret && btn("Show", () => reveal(f, "shown", out), "small"), f.has_secret && btn("Copy", () => reveal(f, "copy"), "ghost small"),
          w && btn("Change", () => editStep(item, f, keyReady, reopen), "ghost small"),
          w && btn("Remove", async () => { if (!confirm(`Remove "${stepOf(f.kind).label}" from ${item.title}?`)) return; try { await api("DELETE", `vault-factors/${f.id}`); reopen(); } catch (e) { toast(e.message, "bad"); } }, "no small")]); },
      "Only the password is recorded. Add the other ways in: codes by email or SMS, an app, memorable words, questions, PINs."),
    item.missing?.length > 0 && $("div", {}, note("Usual for this type, not recorded yet:"), $("div", { className: "a" }, ...item.missing.map((m) => w ? btn(`+ ${m.label}`, () => editStep(item, null, keyReady, reopen, m.kind), "ghost small") : tag(m.label)))),
    w && $("div", { className: "a" }, btn("Add a way in", () => editStep(item, null, keyReady, reopen), "small")),
  ].filter(Boolean));
}

/** One login in a list: name, what it is, and the quick Copy buttons. */
function itemRow(it, keyReady, { flat } = {}) {
  return row($("a", { href: "#", textContent: it.title, onclick: (e) => { e.preventDefault(); openItem(it.id, keyReady); } }),
    [etag(it.entity), tag(it.kind_label), it.due && tag("change due", "late"), it.weak && tag("weak", "late"), !it.owner_id && tag("nobody looks after it", "gold"),
      [flat && (it.client_name || "Our own"), flat && it.provider, it.username, it.factors?.length && `${it.factors.length + (it.has_password ? 1 : 0)}-step sign-in`, it.shared_with === "all" ? "shared with the Vault team" : it.shared_with.length ? `shared with ${it.shared_with.length}` : "private",
        it.changed_at && `changed ${day(it.changed_at)}`].filter(Boolean).join(" · ")],
    [it.has_password && btn(it.kind === "note" ? "Copy text" : it.kind === "api_key" ? "Copy key" : "Copy password", () => copySecret(it), "small"), it.username && btn("Copy username", () => copyText(it.username, "Username"), "ghost small"),
      safeUrl(it.url) && $("a", { className: "b ghost small", href: safeUrl(it.url), target: "_blank", rel: "noopener noreferrer", textContent: "Open site" })]);
}
const groupBy = (items, keyOf, nameOf) => [...items.reduce((m, it) => { const k = keyOf(it); (m.get(k) || m.set(k, { key: k, name: nameOf(it), items: [] }).get(k)).items.push(it); return m; }, new Map()).values()];
/** One branch: opening it closes its open siblings, so one company (and one provider) is open at a time. */
function branch(group, title, count, kids, open) {
  const d = $("details", { className: "branch", open: !!open }, $("summary", {}, $("span", { className: "bn", textContent: title }), $("span", { className: "bc", textContent: String(count) })), ...[kids].flat());
  d.setAttribute("name", group); // browsers that know exclusive accordions close the others themselves
  d.addEventListener("toggle", () => { if (d.open) for (const o of d.parentElement?.querySelectorAll(`:scope > details[name="${group}"]`) || []) if (o !== d) o.open = false; });
  return d;
}
/** The vault as a tree: company > provider > logins (or, for one company, provider > logins). */
export function vaultTree(items, keyReady, { company = true, openOne = false } = {}) {
  const byProvider = (list, scope) => groupBy(list, (i) => i.provider || "", (i) => i.provider || "Other").sort((a, b) => (!a.key ? 1 : !b.key ? -1 : a.name.localeCompare(b.name)))
    .map((g, _, all) => branch(`vp-${scope}`, g.name, g.items.length, $("ul", { className: "rows" }, ...g.items.map((it) => itemRow(it, keyReady))), openOne && all.length === 1));
  if (!company) return $("div", { className: "tree" }, ...byProvider(items, "one"));
  const companies = groupBy(items, (i) => (i.client_id ? `c${i.client_id}` : i.client_name ? `n${i.client_name}` : "own"), (i) => i.client_name || "Our own logins")
    .sort((a, b) => (a.key === "own" ? 1 : b.key === "own" ? -1 : a.name.localeCompare(b.name)));
  return $("div", { className: "tree" }, ...companies.map((g) => branch("vc", g.name, g.items.length, byProvider(g.items, g.key), openOne && companies.length === 1)));
}

/** One item's sheet. The secret is fetched only when Show or Copy is pressed, and hidden again after 30 seconds. */
async function openItem(id, keyReady) {
  let item, history;
  try { ({ item, history } = await api("GET", `vault-items/${id}`)); } catch (e) { return toast(e.message, "bad"); }
  const shown = $("code", { textContent: "Hidden", style: "white-space:pre-wrap;word-break:break-all" }); let timer = null;
  const hide = () => { clearTimeout(timer); shown.textContent = "Hidden"; };
  const show = async () => { try { const { secret } = await api("POST", `vault-items/${item.id}/reveal`, {}); shown.textContent = secret; clearTimeout(timer); timer = setTimeout(hide, HIDE_AFTER); } catch (e) { toast(e.message, "bad"); } };
  onClose(hide);
  const link = safeUrl(item.url);
  dialog(item.title, [
    $("p", {}, etag(item.entity), " ", tag(item.kind_label), " ", item.due && tag("change due", "late"), " ", item.weak && tag("weak", "late"), ` #${item.id}`),
    facts([["Address", link ? $("a", { href: link, target: "_blank", rel: "noopener noreferrer", textContent: link }) : item.url], ["Username", item.username && $("span", {}, item.username, " ", btn("Copy", () => copyText(item.username, "Username"), "ghost small"))],
      [secretWord(item.kind), item.has_password ? $("span", {}, shown, " ", btn("Show for 30 seconds", show, "small"), " ", btn("Copy", () => copySecret(item), "ghost small")) : "Nothing stored yet"],
      ["Type of account", item.type_label], ["Notes on codes", item.otp_note], ["Client", item.client_name], ["Notes", item.notes], ["Looked after by", item.owner_name || "Nobody"], ["Who can see it", sharedText(item)],
      ["Last changed", item.changed_at && day(item.changed_at)], ["Change by", item.due_on && day(item.due_on)]]),
    item.kind !== "note" && item.kind !== "api_key" && stepsSection(item, keyReady, () => openItem(item.id, keyReady)),
    item.has_password && note("Every time the secret is shown or copied, the Desk writes down who did it and when."),
    $("div", { className: "a" }, writer() && btn("Change", () => { hide(); editItem(item, keyReady); }, "ghost"),
      item.can_manage && writer() && btn("Remove", async () => { if (!confirm(`Remove "${item.title}" from the vault? This cannot be undone.`)) return; try { await api("DELETE", `vault-items/${item.id}`); closeDialog(); await state.refresh(); } catch (e) { toast(e.message, "bad"); } }, "no")),
    history && section("History", list(history, (h) => row(`${ACTIONS[h.action] || h.action}${h.detail?.how ? ` (${h.detail.how})` : ""}${h.detail?.changed?.length ? `: ${h.detail.changed.map(label).join(", ").toLowerCase()}` : ""}`, [`${h.actor} · ${when(h.at)}`]), "Nothing yet.")),
  ].filter(Boolean), null, { wide: true });
}

function openDoc(f) {
  dialog(f.name, [facts([["What it is", f.kind && label(f.kind)], ["Summary", f.summary], ["Entity", ENTITY[f.entity]], ["Department", f.area !== "core" && label(f.area)], ["Linked to", linked(f)],
    ["Expires", f.expires && day(f.expires)], ["Kept at", !f.blob_id && f.location], ["Note", f.notes], ["Added", day(f.created_at)]]), f.blob_id && $("p", {}, fileLink(f, "Open the file"))].filter(Boolean), null, { wide: true });
}
const linked = (f) => (f.ref_type ? f.ref_name || `${label(f.ref_type)}${f.ref_id ? ` #${f.ref_id}` : ""}` : "");
const pickOf = (aria, value, options, onPick, all) => $("select", { ariaLabel: aria, onchange: (e) => onPick(e.target.value) }, $("option", { value: "", textContent: all }), ...options.map((o) => $("option", { value: o.value ?? o, textContent: o.label ?? label(o), selected: (o.value ?? o) === value })));

export default { id: "vault", label: "Vault", group: "Departments", area: "vault", tabs: {
  Passwords: async ({ params }) => {
    const q = params.q || "", kind = params.kind || "", due = params.due === "1", client = params.client || "";
    const { items, kinds, key_ready, login_types, factor_kinds, clients, providers } = await api("GET", scoped(`vault-items?${new URLSearchParams({ ...(q && { q }), ...(kind && { kind }), ...(due && { due: "1" }), ...(client && { client_id: client }) })}`));
    TYPES = login_types || []; STEPS = factor_kinds || []; CLIENTS = clients || []; PROVIDERS = providers || [];
    if (params.add && writer()) { history.replaceState(null, "", location.hash.replace(/&?add=1/, "")); setTimeout(() => editItem(null, key_ready)); }
    if (params.id) { const id = params.id; history.replaceState(null, "", location.hash.replace(/([?&])id=\d+&?/, "$1").replace(/[?&]$/, "")); setTimeout(() => openItem(id, key_ready)); }
    const search = $("input", { type: "search", placeholder: "Find by name, username, client or provider", value: q, onchange: (e) => setParams({ q: e.target.value }) });
    return [head("Passwords", $("span", { className: "inline" }, search), pickOf("Client", client, [{ value: "none", label: "Our own (no client)" }, ...CLIENTS.map((c) => ({ value: String(c.id), label: c.name }))], (v) => setParams({ client: v }), "Every client"),
        pickOf("Kind", kind, kinds, (v) => setParams({ kind: v }), "Every kind"),
        btn(due ? "Show all" : "Due for a change", () => setParams({ due: due ? "" : "1" }), "ghost"), writer() && btn("Add an item", () => editItem(null, key_ready))),
      !key_ready && note("The vault key is not set up yet. Items can be listed, but no secret can be saved or opened until an owner adds the VAULT_KEY secret to the Desk."),
      note("Secrets are sealed and stay hidden. Show or Copy fetches one secret, and each time is written to the item's history."),
      !items.length ? note(q || kind || due || client ? "Nothing matches." : "No items yet. Add the logins the team shares (portals, bank view-only access, API keys) and choose who may see each one.")
        : q || due ? $("ul", { className: "rows" }, ...items.map((it) => itemRow(it, key_ready, { flat: true }))) // a search shows the matching logins directly
        : vaultTree(items, key_ready, { openOne: !!client })];
  },
  Documents: async ({ params }) => {
    const p = { q: params.q || "", kind: params.kind || "", area: params.area || "", ref_type: params.link || "", expiring: params.expiring === "1" ? "1" : "" };
    const d = await api("GET", scoped(`vault-documents?${new URLSearchParams(Object.entries(p).filter(([, v]) => v))}`));
    const search = $("input", { type: "search", placeholder: "Find a document", value: p.q, onchange: (e) => setParams({ q: e.target.value }) });
    const exp = (f) => f.expires && $("span", {}, day(f.expires), " ", f.expires < d.today ? tag("expired", "late") : f.expires <= new Date(Date.parse(d.today) + d.soon_days * 864e5).toISOString().slice(0, 10) && tag("soon", "gold"));
    const request = () => ask("Request a document", [...entityField(), { key: "what", label: "Which document", required: true, placeholder: "e.g. renewed trade licence" }, { key: "from", label: "From whom (client or office)" },
      { key: "due", label: "Needed by", type: "date" }, { key: "owner_id", label: "Who will get it", options: peopleOptions("Me"), value: "" }, { key: "notes", label: "Notes", type: "textarea" }],
      async (v) => { await api("POST", "vault-documents", { ...v, owner_id: v.owner_id ? +v.owner_id : undefined }); toast("A task was added. It is on Home, Tasks."); }, { save: "Add the task" });
    return [head("Documents", $("span", { className: "inline" }, search), pickOf("Kind", p.kind, d.kinds, (v) => setParams({ kind: v }), "Every kind"),
        d.areas.length > 1 && pickOf("Department", p.area, d.areas.map((a) => ({ value: a, label: a === "core" ? "General" : label(a) })), (v) => setParams({ area: v }), "Every department"),
        d.links.length > 0 && pickOf("Linked to", p.ref_type, d.links, (v) => setParams({ link: v }), "Linked to anything"),
        btn(p.expiring ? "Show all" : `Expiring in ${d.soon_days} days`, () => setParams({ expiring: p.expiring ? "" : "1" }), "ghost"), writer() && btn("Request a document", request)),
      tiles([{ label: "Documents", value: d.counts.all, hint: "that you may see" }, { label: "Expiring", value: d.counts.expiring, hint: `in the next ${d.soon_days} days`, tone: d.counts.expiring ? "gold" : "" },
        { label: "Expired", value: d.counts.expired, hint: "past their date", tone: d.counts.expired ? "red" : "" }]),
      table([{ label: "Document", get: (f) => f.name }, { label: "Kind", get: (f) => f.kind && label(f.kind) }, { label: "Linked to", get: linked }, { label: "Department", get: (f) => (f.area === "core" ? "" : label(f.area)) },
        { label: "Entity", get: (f) => etag(f.entity) }, { label: "Expires", get: exp }, { label: "Added", get: (f) => day(f.created_at) }], d.files,
        { onRow: openDoc, empty: Object.values(p).some(Boolean) ? "Nothing matches." : "No documents yet. Everything dropped in the Inbox or sent through a client upload link lands here, named and sorted." })];
  },
  Access: async () => {
    if (!can("owner")) return [head("Access"), note("Only owners see who can open the vault. You see the items you look after and the ones shared with you; each time you show or copy a secret is written down.")];
    const a = await api("GET", "vault-access");
    const hand = (it) => ask(`Who looks after "${it.title}"?`, [{ key: "owner_id", label: "Person", options: peopleOptions("Nobody") }], (v) => api("PATCH", `vault-items/${it.id}`, { owner_id: v.owner_id ? +v.owner_id : "" }));
    const rekey = async () => { if (!confirm("Re-seal every secret with the current vault key? Do this after changing VAULT_KEY while the old key is still in VAULT_KEY_OLD.")) return;
      try { const r = await api("POST", "vault-items/rekey", {}); toast(`Re-sealed ${r.resealed}.${r.unreadable.length ? ` ${r.unreadable.length} could not be opened with any key: #${r.unreadable.join(", #")}.` : " Every secret now uses the current key."}`, r.unreadable.length ? "bad" : ""); }
      catch (e) { toast(e.message, "bad"); } };
    return [head("Access", a.key_ready && btn("Re-seal with the current key", rekey, "ghost")),
      note(a.key_ready ? "The vault key is set up: secrets are sealed with it before they are stored." : "The vault key is not set up. Add the VAULT_KEY secret (32 characters or more) to the Desk before saving any secret."),
      tiles([{ label: "People with access", value: a.people.length, hint: "have the Vault area" }, { label: "Items", value: a.items, hint: "in the vault" }, { label: "Shared with everyone", value: a.shared_all, hint: "open to the whole Vault team" },
        { label: "Nobody looks after", value: a.unowned.length, hint: "items without a person", tone: a.unowned.length ? "red" : "" }]),
      section("Who can open the vault", note("Give or take away the Vault area in Admin, Team. Owners always see every item."),
        table([{ label: "Person", get: (p) => p.name }, { label: "Role", get: (p) => (p.outside_agent ? "outside agent (can never see a secret)" : p.role) }, { label: "Works on", get: (p) => p.entities.map((e) => ENTITY[e] || e).join(", ") },
          { label: "How", get: (p) => p.why }, { label: "Items they can see", get: (p) => String(p.sees), num: true }], a.people)),
      a.unowned.length > 0 && section("Items nobody looks after", list(a.unowned, (it) => row(it.title, [etag(it.entity), `#${it.id}`], [btn("Hand over", () => hand(it), "small")]), "")),
      section("Recent looks at a secret", table([{ label: "When", get: (r) => when(r.at) }, { label: "Who", get: (r) => r.actor }, { label: "Item", get: (r) => `${r.item} (#${r.item_id})` }, { label: "Entity", get: (r) => etag(r.entity) }, { label: "How", get: (r) => r.how }],
        a.reveals, { empty: "Nobody has shown or copied a secret yet. Every time someone does, it appears here." }))];
  },
} };
