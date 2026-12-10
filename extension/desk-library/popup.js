import { settings, DEFAULT_DESK } from "./common.js";
import { me, NotSignedIn } from "./desk.js";

const $ = (id) => document.getElementById(id);
const s = await settings();
$("folder").checked = s.folder; $("ask").checked = s.ask; $("desk").value = s.desk;
$("folder").onchange = () => chrome.storage.local.set({ folder: $("folder").checked });
$("ask").onchange = () => chrome.storage.local.set({ ask: $("ask").checked });
$("desk").onchange = () => { const v = $("desk").value.trim().replace(/\/+$/, ""); chrome.storage.local.set({ desk: /^https:\/\//.test(v) ? v : DEFAULT_DESK }); };
$("manual").onclick = () => chrome.windows.create({ url: "send.html", type: "popup", width: 480, height: 720 });
if (s.sent.length) $("sent").replaceChildren(...s.sent.map((x) => { const li = document.createElement("li");
  li.textContent = `${new Date(x.at).toLocaleDateString()} · ${x.title}${x.n > 1 ? ` (${x.n})` : ""}`; return li; }));
try { const who = await me(s.desk); $("who").textContent = `Signed in to the Desk as ${who.name || who.email}.`; }
catch (e) { $("who").replaceChildren(e instanceof NotSignedIn ? "Not signed in to the Desk. " : e.message + " ", Object.assign(document.createElement("a"), { href: s.desk, target: "_blank", textContent: "Open the Desk" })); }
