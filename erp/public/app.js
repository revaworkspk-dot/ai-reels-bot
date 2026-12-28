// The Desk shell (Fiori layout with UI5 Web Components): shell bar with search, entity switch, assistant and profile;
// side navigation of departments; an icon tab bar of sections; the page below.
// Each department is a file in /views that exports { id, label, group, area?, tabs: { Name: async ({ params }) => nodes } }.
import { $, api, state, route, go, toast, ENTITY, has, etag, tag, upload, shrink } from "/ui.js";
import VIEWS from "/views/index.js";

const main = document.getElementById("main"), nav = document.getElementById("nav"), tabs = document.getElementById("tabs");
const mods = () => VIEWS.filter((v) => (!v.area || has(v.area)) && (!v.only || v.only(state.me)));
const ICON = { home: "home", inbox: "inbox", sales: "crm-sales", clients: "customer", marketing: "marketing-campaign", accounts: "money-bills", hr: "employee",
  vault: "locked", automation: "process", admin: "action-settings" };
const narrow = () => matchMedia("(max-width: 899px)").matches;
const setAttr = (el, attrs) => { for (const [k, v] of Object.entries(attrs)) if (v === true) el.setAttribute(k, ""); else if (v != null && v !== false) el.setAttribute(k, v); return el; };
let navKey = "";
/** The side navigation: one item per department, grouped; rebuilt only when the list changes. */
function drawNav(list, current) {
  const key = list.map((m) => m.id).join();
  if (key !== navKey) {
    navKey = key; nav.replaceChildren();
    let group = null, holder = nav;
    for (const m of list) {
      if (m.group !== group) { group = m.group; holder = group ? setAttr($("ui5-side-navigation-group"), { text: group, expanded: true }) : nav; if (group) nav.append(holder); }
      holder.append(setAttr($("ui5-side-navigation-item"), { text: m.label, icon: ICON[m.id] || "document", "data-id": m.id }));
    }
  }
  for (const it of nav.querySelectorAll("[ui5-side-navigation-item]")) it.selected = it.dataset.id === current;
}

async function show() {
  const r = route(), list = mods(), mod = list.find((m) => m.id === r.mod) || list[0], names = Object.keys(mod.tabs), tab = names.includes(r.tab) ? r.tab : names[0];
  drawNav(list, mod.id);
  // a module may show fewer tabs to some people (mod.visible); hidden tabs still open from a link, and then show while open
  const shown = mod.visible ? names.filter((n) => n === tab || mod.visible(n)) : names;
  tabs.replaceChildren(...shown.map((n) => setAttr($("ui5-tab"), { text: n, selected: n === tab, "data-tab": n })));
  tabs.dataset.mod = mod.id; tabs.hidden = shown.length < 2;
  document.title = `${mod.label} · Desk`;
  document.body.classList.remove("open");
  main.replaceChildren(setAttr($("ui5-busy-indicator", { className: "loading" }), { active: true, size: "M" }));
  try { ({ users: state.people } = await api("GET", "users")); main.replaceChildren(...(await mod.tabs[tab]({ params: r.params })).flat().filter(Boolean)); }
  catch (e) { main.replaceChildren($("p", { className: "err", textContent: e.message })); }
}
state.refresh = show;

const STEP = { done: ["done", "green"], waiting: ["waiting for approval", "gold"], check: ["please check", "gold"], undone: ["undone", ""] };
/** One thing the chat did: what, a tag, links to the records, and Undo. */
function stepCard(s) {
  const box = $("div", { className: "step " + s.status });
  const draw = (st) => box.replaceChildren(...[$("b", { textContent: st.title }), st.summary ? $("p", { textContent: st.summary }) : null,
    st.waiting?.length ? $("p", { textContent: `Waiting: ${st.waiting.join("; ")}` }) : null,
    $("div", { className: "a" }, tag(STEP[st.status][0], STEP[st.status][1]), ...st.links.map((l) => $("a", { href: l.go, textContent: l.label })),
      st.undo && setAttr($("ui5-button", { className: "b no small", textContent: "Undo", onclick: async (e) => {
        e.target.disabled = true;
        try { const r = await api("POST", `chat-steps/${st.id}/undo`, {}); box.className = "step undone"; draw(r.step); if (r.kept.length) toast(`Left as it was: ${r.kept.join("; ")}`); await show(); }
        catch (err) { e.target.disabled = false; toast(err.message, "bad"); } } }), { design: "Negative" }))].filter(Boolean));
  draw(s); return box;
}

function assistant() {
  const box = document.getElementById("assistant"), chat = document.getElementById("chat"), form = document.getElementById("askform"), history = [];
  let files = [];
  const say = (role, text, extra) => { const b = $("div", { className: "msg " + role, textContent: text }, extra); chat.append(b); chat.scrollTop = chat.scrollHeight; return b; };
  const input = $("input", { type: "file", multiple: true, accept: "application/pdf,image/*", hidden: true, style: "display:none", onchange: () => { add([...input.files]); input.value = ""; } });
  const chips = $("div", { className: "chips", ariaLive: "polite" });
  const drawChips = () => chips.replaceChildren(...files.map((f, i) => $("span", { className: "chip" }, $("span", { textContent: f.name }),
    $("button", { type: "button", ariaLabel: `Remove ${f.name}`, textContent: "×", onclick: () => { files.splice(i, 1); drawChips(); } }))));
  const add = (list) => {
    for (const f of list) { if (!(f.type === "application/pdf" || f.type.startsWith("image/"))) { toast(`${f.name}: send a photo, screenshot or PDF`, "bad"); continue; } if (f.size > 15 * 1024 * 1024) { toast(`${f.name} is over 15 MB`, "bad"); continue; } files.push(f); }
    if (files.length > 10) { files = files.slice(0, 10); toast("Up to 10 files at a time", "bad"); }
    drawChips(); form.elements.text.focus();
  };
  form.prepend(chips); form.elements.text.before(setAttr($("ui5-button", { className: "attach", onclick: () => input.click() }), { icon: "attachment", design: "Transparent", tooltip: "Attach photos, screenshots or PDFs", "accessible-name": "Attach files" }), input);
  form.elements.text.placeholder = "e.g. File these receipts. Make a client from this licence and raise their setup invoice. What is overdue this week?";
  box.ondragover = (e) => { e.preventDefault(); box.classList.add("over"); }; box.ondragleave = () => box.classList.remove("over");
  box.ondrop = (e) => { e.preventDefault(); box.classList.remove("over"); if (e.dataTransfer.files.length) add([...e.dataTransfer.files]); };
  form.elements.text.onpaste = (e) => { const pics = [...(e.clipboardData?.files || [])]; if (pics.length) { e.preventDefault(); add(pics.map((f, i) => f.name && f.name !== "image.png" ? f : new File([f], `Screenshot ${new Date().toISOString().slice(0, 16).replace("T", " ")}${pics.length > 1 ? ` ${i + 1}` : ""}.png`, { type: f.type }))); } };
  /** Buttons for the AI's question: one tap sends that answer; with several allowed, tap them and press Send. "Something else" opens the box. */
  const choiceCard = ({ options, multiple }) => {
    const picked = new Set(), card = $("div", { className: "choices" });
    const sendText = (t) => { card.querySelectorAll("ui5-button").forEach((b) => (b.disabled = true)); form.elements.text.value = t; form.requestSubmit(); };
    const go = setAttr($("ui5-button", { textContent: "Send", onclick: () => picked.size && sendText([...picked].join("; ")) }), { design: "Emphasized" });
    for (const o of options) {
      const b = setAttr($("ui5-button", { textContent: o, onclick: () => { if (!multiple) return sendText(o); picked.has(o) ? picked.delete(o) : picked.add(o); b.setAttribute("design", picked.has(o) ? "Emphasized" : "Default"); go.disabled = !picked.size; } }), { design: "Default" });
      card.append(b);
    }
    card.append(setAttr($("ui5-button", { textContent: "Something else", onclick: () => form.elements.text.focus() }), { design: "Transparent" }));
    if (multiple) { go.disabled = true; card.append(go); }
    return card;
  };
  const askQuestions = async () => { // the Desk's open questions show at the top of the chat when it opens
    try { const { questions } = await api("GET", "questions"); chat.querySelector(".qs")?.remove();
      if (questions.length) { const { questionCard } = await import("/views/home.js");
        chat.prepend($("div", { className: "qs" }, $("p", { className: "note", textContent: `The Desk has ${questions.length} question${questions.length > 1 ? "s" : ""} for you:` }), ...questions.slice(0, 5).map((q) => questionCard(q, () => show())))); } } catch { /* the chat works without them */ }
  };
  document.getElementById("askbtn").onclick = () => { box.hidden = !box.hidden; if (!box.hidden) askQuestions(); if (!box.hidden) { if (!chat.children.length) say("assistant", state.me.ai ? "Ask me anything, or tell me what to do. Attach photos, screenshots or PDFs (receipts, bills, payment proofs, licences) and say what you want done: I will file them and do the work, and anything a client would see waits for approval." : "The AI key is not connected yet. Once it is, you can ask or instruct me here in plain words and attach documents."); form.elements.text.focus(); } };
  document.getElementById("askclose").onclick = () => { box.hidden = true; };
  form.elements.text.required = false;
  form.elements.text.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } };
  form.onsubmit = async (ev) => {
    ev.preventDefault(); const text = form.elements.text.value.trim(), sending = files; if (!text && !sending.length) return;
    form.elements.text.value = ""; files = []; drawChips();
    say("user", text || "File these.", sending.length ? $("span", { className: "att", textContent: `Attached: ${sending.map((f) => f.name).join(", ")}` }) : null);
    const wait = say("assistant wait", sending.length ? `Uploading ${sending.length} file${sending.length > 1 ? "s" : ""}…` : "Working…");
    try {
      const ids = [];
      for (const f of sending) ids.push((await upload(await shrink(f))).id);
      if (sending.length) wait.textContent = "Reading and working…";
      const r = await api("POST", "assistant", { text, history, files: ids, entity: state.entity || undefined });
      wait.remove(); say("assistant", r.reply, r.usage?.cost != null ? $("span", { className: "cost", textContent: `About US$${r.usage.cost < 0.01 ? r.usage.cost.toFixed(4) : r.usage.cost.toFixed(2)} of AI use` }) : null);
      if (r.choices?.options?.length) chat.append(choiceCard(r.choices));
      for (const s of r.steps || []) chat.append(stepCard(s));
      chat.scrollTop = chat.scrollHeight;
      const sent = sending.length ? `${text || "File these."}\n(attached: ${(r.files || []).map((f) => `${f.name}, Desk file ${f.file_id}`).join("; ")})` : text;
      history.push({ role: "user", content: sent }, { role: "assistant", content: [r.reply, ...(r.steps || []).map((s) => `- ${s.title}: ${STEP[s.status][0]}`)].join("\n") });
      if (r.actions?.length || r.steps?.length) await show();
    } catch (e) { wait.remove(); say("assistant bad", e.message); files = sending; drawChips(); }
  };
}

function search() {
  const box = document.getElementById("q");
  box.addEventListener("change", async () => {
    const q = (box.value || "").trim(); if (q.length < 2) return;
    try { const { results } = await api("GET", "search?q=" + encodeURIComponent(q));
      tabs.hidden = true;
      for (const it of nav.querySelectorAll("[ui5-side-navigation-item]")) it.selected = false;
      main.replaceChildren($("div", { className: "bar" }, $("h2", { textContent: `Search: ${q}` })), results.length ? $("ul", { className: "rows" }, ...results.map((r) => $("li", {}, $("div", {}, $("a", { className: "t", href: r.go, textContent: r.title }),
        $("div", { className: "m" }, r.entity && etag(r.entity), [r.type, r.sub].filter(Boolean).join(" · ")))))) : $("p", { className: "note", textContent: "Nothing found." }));
    } catch (e) { toast(e.message, "bad"); }
  });
}

function shell() {
  const u = state.me.user, who = document.getElementById("who"), pop = document.getElementById("whopop");
  who.setAttribute("initials", u.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "D");
  document.getElementById("whoname").textContent = u.name; document.getElementById("whorole").textContent = u.role;
  document.getElementById("top").addEventListener("profile-click", (e) => { pop.opener = e.detail.targetRef; pop.open = !pop.open; });
  if (state.me.test) document.getElementById("page").prepend(setAttr($("ui5-message-strip", { className: "testbar", textContent: "Test mode: anyone with the test link can see and change this. Sample records only, no real client details." }), { design: "Critical", "hide-close-button": true }));
  const pick = document.getElementById("entity");
  if (state.me.entities.length > 1) {
    pick.append(...[["", state.me.entities.length > 2 ? "All entities" : "Both entities"], ...state.me.entities.map((e) => [e, ENTITY[e]])].map(([v, t]) => setAttr($("ui5-option", { textContent: t }), { value: v, selected: v === state.entity })));
    pick.addEventListener("change", (e) => { state.entity = localStorage.deskEntity = e.detail.selectedOption.value; show(); });
  } else { pick.remove(); state.entity = ""; }
  document.getElementById("menu").onclick = () => { if (narrow()) { document.body.classList.toggle("open"); nav.collapsed = false; } else nav.collapsed = !nav.collapsed; };
  document.getElementById("scrim").onclick = () => document.body.classList.remove("open");
  nav.addEventListener("selection-change", (e) => { const id = e.detail.item?.dataset.id; if (id) location.hash = `#/${id}`; });
  tabs.addEventListener("tab-select", (e) => { const n = e.detail.tab?.dataset.tab; if (n && tabs.dataset.mod) location.hash = `#/${tabs.dataset.mod}/${encodeURIComponent(n)}`; });
}

/** A new Desk version (decision 231): the Desk is one page, so a tab left open kept the old screens after a deploy (owner,
 *  16 Dec: still "Upload my photo"). The deploy writes /build.txt; an open tab checks it every few minutes and reloads itself
 *  at a safe moment - when you move to another page or come back to the tab - never with a dialog open or an upload going. */
const build = async () => { try { const r = await fetch("/build.txt", { cache: "no-store" }); const t = r.ok ? (await r.text()).trim() : ""; return /^[0-9a-f]{7,40}$/.test(t) ? t : ""; } catch { return ""; } };
let built = await build(), stale = false;
const newer = async () => { if (!stale) { const now = await build(); if (!built) built = now; else if (now && now !== built) stale = true; } return stale; };
const reloadIfNewer = async () => { if (await newer() && !state.busy && !state.dirty && !document.querySelector("dialog[open]")) location.reload(); };
/** Unsaved work on a screen (Sales > Leads: the outcome, a WhatsApp reply): state.dirty holds the question to ask before leaving it. */
addEventListener("beforeunload", (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ""; } });
setInterval(newer, 5 * 60 * 1000);
addEventListener("hashchange", reloadIfNewer);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reloadIfNewer(); });

try {
  state.me = await api("GET", "me");
  shell(); assistant(); search();
  let shown = location.hash;
  addEventListener("hashchange", () => { // leaving a screen with unsaved work asks first; staying puts the address back
    if (state.dirty && location.hash !== shown && !confirm(state.dirty)) { history.replaceState(null, "", shown); return; }
    state.dirty = false; shown = location.hash; show(); });
  await show();
} catch (e) { main.replaceChildren($("p", { className: "err", textContent: e.message })); for (const id of ["q", "entity", "askbtn", "who"]) document.getElementById(id)?.remove(); }
