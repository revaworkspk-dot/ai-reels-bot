// The Desk shell: side menu of departments, sections across the top, search, entity switch and the assistant.
// Each department is a file in /views that exports { id, label, group, area?, tabs: { Name: async ({ params }) => nodes } }.
import { $, api, state, route, go, toast, ENTITY, has, etag } from "/ui.js";
import VIEWS from "/views/index.js";

const main = document.getElementById("main"), nav = document.getElementById("nav"), tabs = document.getElementById("tabs");
const mods = () => VIEWS.filter((v) => (!v.area || has(v.area)) && (!v.only || v.only(state.me)));

async function show() {
  const r = route(), list = mods(), mod = list.find((m) => m.id === r.mod) || list[0], names = Object.keys(mod.tabs), tab = names.includes(r.tab) ? r.tab : names[0];
  let group = null; nav.replaceChildren();
  for (const m of list) {
    if (m.group !== group) { group = m.group; if (group) nav.append($("span", { className: "g", textContent: group })); }
    const a = $("a", { href: `#/${m.id}`, textContent: m.label }); if (m.id === mod.id) a.setAttribute("aria-current", "page"); nav.append(a);
  }
  tabs.replaceChildren(...names.map((n) => { const a = $("a", { href: `#/${mod.id}/${encodeURIComponent(n)}`, textContent: n }); if (n === tab) a.setAttribute("aria-current", "page"); return a; }));
  tabs.hidden = names.length < 2;
  document.title = `${mod.label} · Desk`;
  document.body.classList.remove("open");
  try { ({ users: state.people } = await api("GET", "users")); main.replaceChildren(...(await mod.tabs[tab]({ params: r.params })).flat().filter(Boolean)); }
  catch (e) { main.replaceChildren($("p", { className: "err", textContent: e.message })); }
}
state.refresh = show;

function assistant() {
  const box = document.getElementById("assistant"), chat = document.getElementById("chat"), form = document.getElementById("askform"), history = [];
  const say = (role, text) => { const b = $("div", { className: "msg " + role, textContent: text }); chat.append(b); chat.scrollTop = chat.scrollHeight; return b; };
  document.getElementById("askbtn").onclick = () => { box.hidden = !box.hidden; if (!box.hidden) { if (!chat.children.length) say("assistant", state.me.ai ? "Ask me anything about the Desk, or tell me what to do: add a task, move a deal, find a document, summarise what is due." : "The AI key is not connected yet. Once it is, you can ask or instruct me here in plain words."); form.elements.text.focus(); } };
  document.getElementById("askclose").onclick = () => { box.hidden = true; };
  form.elements.text.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } };
  form.onsubmit = async (ev) => {
    ev.preventDefault(); const text = form.elements.text.value.trim(); if (!text) return;
    form.elements.text.value = ""; say("user", text); const wait = say("assistant wait", "Working…");
    try { const r = await api("POST", "assistant", { text, history }); wait.remove(); say("assistant", r.reply); history.push({ role: "user", content: text }, { role: "assistant", content: r.reply }); if (r.actions?.length) await show(); }
    catch (e) { wait.remove(); say("assistant bad", e.message); }
  };
}

function search() {
  const form = document.getElementById("search");
  form.onsubmit = async (ev) => {
    ev.preventDefault(); const q = form.elements.q.value.trim(); if (q.length < 2) return;
    try { const { results } = await api("GET", "search?q=" + encodeURIComponent(q));
      tabs.hidden = true;
      main.replaceChildren($("div", { className: "bar" }, $("h2", { textContent: `Search: ${q}` })), results.length ? $("ul", { className: "rows" }, ...results.map((r) => $("li", {}, $("div", {}, $("a", { className: "t", href: r.go, textContent: r.title }),
        $("div", { className: "m" }, r.entity && etag(r.entity), [r.type, r.sub].filter(Boolean).join(" · ")))))) : $("p", { className: "note", textContent: "Nothing found." }));
    } catch (e) { toast(e.message, "bad"); }
  };
}

try {
  state.me = await api("GET", "me");
  document.getElementById("who").replaceChildren($("b", { textContent: state.me.user.name }), $("span", { textContent: state.me.user.role }));
  if (state.me.test) document.body.prepend($("div", { className: "testbar", textContent: "Test mode: anyone with the test link can see and change this. Sample records only, no real client details." }));
  const pick = document.getElementById("entity");
  if (state.me.entities.length > 1) { pick.append($("option", { value: "", textContent: "Both entities" }), ...state.me.entities.map((e) => $("option", { value: e, textContent: ENTITY[e] }))); pick.value = state.entity; pick.onchange = () => { state.entity = localStorage.deskEntity = pick.value; show(); }; }
  else { pick.hidden = true; state.entity = ""; }
  document.getElementById("menu").onclick = () => document.body.classList.toggle("open");
  assistant(); search();
  addEventListener("hashchange", show);
  await show();
} catch (e) { main.replaceChildren($("p", { className: "err", textContent: e.message })); document.getElementById("top").hidden = true; }
