// Envato downloads go to Downloads/Desk Library, and when one finishes a small window offers to send it to the Desk.
import { settings, fromEnvato, FOLDER } from "./common.js";

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  settings().then((s) => {
    if (s.folder && fromEnvato(item)) {
      const name = String(item.filename || "download").split(/[\\/]/).pop();
      suggest({ filename: `${FOLDER}/${name}`, conflictAction: "uniquify" });
    } else suggest();
  });
  return true; // the answer comes after reading the settings
});

chrome.downloads.onChanged.addListener(async (d) => {
  if (d.state?.current !== "complete") return;
  const [item] = await chrome.downloads.search({ id: d.id });
  const s = await settings();
  if (!item || !s.ask || !fromEnvato(item)) return;
  chrome.windows.create({ url: `send.html?d=${d.id}`, type: "popup", width: 480, height: 720 });
});
