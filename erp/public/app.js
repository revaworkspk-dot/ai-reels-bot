// The Desk shell: side menu of departments, sections across the top, search, entity switch and the assistant.
// Each department is a file in /views that exports { id, label, group, area?, tabs: { Name: async ({ params }) => nodes } }.
import { $, api, state, route, go, toast, ENTITY, has, etag, tag, upload, shrink } from "/ui.js";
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

const STEP = { done: ["done", "green"], waiting: ["waiting for approval", "gold"], check: ["please check", "gold"], undone: ["undone", ""] };
/** One thing the chat did: what, a tag, links to the records, and Undo. */
function stepCard(s) {
  const box = $("div", { className: "step " + s.status });
  const draw = (st) => box.replaceChildren(...[$("b", { textContent: st.title }), st.summary ? $("p", { textContent: st.summary }) : null,
    st.waiting?.length ? $("p", { textContent: `Waiting: ${st.waiting.join("; ")}` }) : null,
    $("div", { className: "a" }, tag(STEP[st.status][0], STEP[st.status][1]), ...st.links.map((l) => $("a", { href: l.go, textContent: l.label })),
      st.undo && $("button", { type: "button", className: "b no small", textContent: "Undo", onclick: async (e) => {
        e.target.disabled = true;
        try { const r = await api("POST", `chat-steps/${st.id}/undo`, {}); box.className = "step undone"; draw(r.step); if (r.kept.length) toast(`Left as it was: ${r.kept.join("; ")}`); await show(); }
        catch (err) { e.target.disabled = false; toast(err.message, "bad"); } } }))].filter(Boolean));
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
  form.prepend(chips); form.elements.text.before($("button", { type: "button", className: "b ghost attach", title: "Attach photos, screenshots or PDFs", ariaLabel: "Attach files", textContent: "Attach", onclick: () => input.click() }), input);
  form.elements.text.placeholder = "e.g. File these receipts. Make a client from this licence and raise their setup invoice. What is overdue this week?";
  box.ondragover = (e) => { e.preventDefault(); box.classList.add("over"); }; box.ondragleave = () => box.classList.remove("over");
  box.ondrop = (e) => { e.preventDefault(); box.classList.remove("over"); if (e.dataTransfer.files.length) add([...e.dataTransfer.files]); };
  form.elements.text.onpaste = (e) => { const pics = [...(e.clipboardData?.files || [])]; if (pics.length) { e.preventDefault(); add(pics.map((f, i) => f.name && f.name !== "image.png" ? f : new File([f], `Screenshot ${new Date().toISOString().slice(0, 16).replace("T", " ")}${pics.length > 1 ? ` ${i + 1}` : ""}.png`, { type: f.type }))); } };
  document.getElementById("askbtn").onclick = () => { box.hidden = !box.hidden; if (!box.hidden) { if (!chat.children.length) say("assistant", state.me.ai ? "Ask me anything, or tell me what to do. Attach photos, screenshots or PDFs (receipts, bills, payment proofs, licences) and say what you want done: I will file them and do the work, and anything a client would see waits for approval." : "The AI key is not connected yet. Once it is, you can ask or instruct me here in plain words and attach documents."); form.elements.text.focus(); } };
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
      wait.remove(); say("assistant", r.reply);
      for (const s of r.steps || []) chat.append(stepCard(s));
      chat.scrollTop = chat.scrollHeight;
      const sent = sending.length ? `${text || "File these."}\n(attached: ${(r.files || []).map((f) => `${f.name}, Desk file ${f.file_id}`).join("; ")})` : text;
      history.push({ role: "user", content: sent }, { role: "assistant", content: [r.reply, ...(r.steps || []).map((s) => `- ${s.title}: ${STEP[s.status][0]}`)].join("\n") });
      if (r.actions?.length || r.steps?.length) await show();
    } catch (e) { wait.remove(); say("assistant bad", e.message); files = sending; drawChips(); }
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
