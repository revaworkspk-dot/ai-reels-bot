// Every image and video download (any site, plus Envato zips) goes to Downloads/Desk Library (owner, 10 Dec); when an image
// finishes, a small window offers to send it to the Desk (MP4, MOV and WebM videos up to 95 MB too, decision 165; other videos are only filed). Any other image: right-click > "Send this image to the Desk Library".
import { settings, fromWatched, offerFor, FOLDER } from "./common.js";

const open = (q) => chrome.windows.create({ url: `send.html?${new URLSearchParams(q)}`, type: "popup", width: 480, height: 760 });

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  settings().then((s) => {
    if (s.folder && fromWatched(item)) suggest({ filename: `${FOLDER}/${String(item.filename || "download").split(/[\\/]/).pop()}`, conflictAction: "uniquify" });
    else suggest();
  });
  return true; // the answer comes after reading the settings
});

chrome.downloads.onChanged.addListener(async (d) => {
  if (d.state?.current !== "complete") return;
  const [item] = await chrome.downloads.search({ id: d.id });
  const s = await settings();
  if (item && s.ask && offerFor(item)) open({ d: d.id });
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "desk-image", title: "Send this image to the Desk Library", contexts: ["image"] });
});
chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === "desk-image" && /^https:\/\//.test(info.srcUrl || "")) open({ src: info.srcUrl, page: info.pageUrl || "" });
});
