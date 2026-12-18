// Email in: a person forwards or writes an email (with attachments) to the Desk's address, the assistant does the work
// as that person, and the Desk replies with what it did. Only Desk users, and only mail whose sender the receiving server
// verified (DMARC pass for the From domain), are acted on. Nothing outward is sent: the reply goes to the sender alone.
import PostalMime from "postal-mime";
import { XLSX_MIME } from "./xlsx.js";
import { createHash, randomBytes } from "node:crypto";

export const MAX_MAIL = 20 * 1024 * 1024;
const READABLE = (mime) => mime === "application/pdf" || mime === XLSX_MIME || /^image\/(png|jpe?g|webp)$/.test(mime);

/** Raw bytes -> the parts the Desk uses. */
export async function parseMail(raw) {
  const m = await PostalMime.parse(raw, { maxNestingDepth: 50, maxPartCount: 500 });
  const header = (k) => m.headers.filter((h) => h.key === k).map((h) => h.value);
  const text = (m.text || (m.html || "").replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ").replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n")).trim();
  const files = [], skipped = [];
  for (const a of m.attachments || []) {
    const bytes = new Uint8Array(a.content), mime = String(a.mimeType || "").toLowerCase(), name = a.filename || `attachment.${mime.split("/")[1] || "bin"}`;
    if (a.disposition === "inline" && mime.startsWith("image/") && bytes.length < 15000) continue; // signature logos and icons
    if (!READABLE(mime)) { skipped.push(name); continue; }
    if (bytes.length > 15 * 1024 * 1024) { skipped.push(`${name} (over 15 MB)`); continue; }
    files.push({ name, mime, bytes });
  }
  return { from: (m.from?.address || "").toLowerCase(), fromName: m.from?.name || "", subject: m.subject || "", messageId: m.messageId || "", references: m.references || "",
    text: text.slice(0, 20000), files: files.slice(0, 10), skipped: [...skipped, ...files.slice(10).map((f) => f.name)], auth: [...header("authentication-results"), ...header("arc-authentication-results")] };
}

/** Whether the receiving server verified the sender: the top-most Authentication-Results (or ARC copy) says dmarc=pass for the From domain. */
export function senderVerified(mail) {
  const domain = mail.from.split("@")[1];
  if (!domain) return { ok: false, why: "no sender address" };
  const first = mail.auth[0];
  if (!first) return { ok: false, why: "the receiving server added no sender check" };
  const dm = /\bdmarc=(\w+)(?:[^;]*?header\.from=([^\s;]+))?/i.exec(first);
  if (!dm) return { ok: false, why: "no DMARC result" };
  if (dm[1].toLowerCase() !== "pass") return { ok: false, why: `DMARC ${dm[1].toLowerCase()}` };
  if (dm[2] && dm[2].toLowerCase().replace(/^@/, "") !== domain) return { ok: false, why: "the DMARC result is for another domain" };
  return { ok: true };
}

const STATUS = { done: "done", waiting: "waiting for approval", check: "done, please check it", undone: "undone" };
/** The reply's plain text: the assistant's answer, then each step with a link. */
export function replyText({ name, reply, steps = [], skipped = [], base }) {
  const url = (go) => `${base}/${go}`;
  return [`Hello ${name || ""},`.replace(" ,", ","), "", reply || "Done.", "",
    ...(steps.length ? ["What the Desk did:", ...steps.flatMap((s) => [`- ${s.title}: ${STATUS[s.status] || s.status}`, ...(s.links || []).map((l) => `  ${l.label}: ${url(l.go)}`)]), "",
      `To undo any of these, open Automation > Requests: ${url("#/automation/Requests")}`, ""] : []),
    ...(skipped.length ? [`Not read (only PDFs and pictures can be read): ${skipped.join(", ")}`, ""] : []),
    "The Desk"].join("\n");
}

const encWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
/** A plain-text reply in MIME, threaded to the message it answers. */
export function replyMime({ from, to, subject, inReplyTo, references, text }) {
  const subj = String(subject || "").replace(/[\r\n]+/g, " ").slice(0, 200), domain = String(from).split("@")[1] || "desk.local";
  const head = [`From: The Desk <${from}>`, `To: <${to}>`, `Subject: ${encWord(/^re:/i.test(subj) ? subj : `Re: ${subj || "your request"}`)}`,
    `Message-ID: <${randomBytes(12).toString("hex")}@${domain}>`, `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0",
    ...(inReplyTo ? [`In-Reply-To: ${inReplyTo}`, `References: ${[references, inReplyTo].filter(Boolean).join(" ").slice(0, 900)}`] : []),
    "Auto-Submitted: auto-replied", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64"];
  return `${head.join("\r\n")}\r\n\r\n${Buffer.from(text, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n")}\r\n`;
}

export const mailKey = (mail, raw) => mail.messageId || `sha:${createHash("sha256").update(raw).digest("hex")}`;

/** A new plain-text message from the Desk (reminders). */
export function newMime({ from, to, subject, text, attachments = [] }) {
  const subj = String(subject || "Reminder").replace(/[\r\n]+/g, " ").slice(0, 200), domain = String(from).split("@")[1] || "desk.local";
  const b64 = (buf) => Buffer.from(buf).toString("base64").replace(/.{76}/g, "$&\r\n");
  const head = [`From: The Desk <${from}>`, `To: <${to}>`, `Subject: ${encWord(subj)}`, `Message-ID: <${randomBytes(12).toString("hex")}@${domain}>`, `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0", "Auto-Submitted: auto-generated"];
  const body = ["Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", b64(Buffer.from(text, "utf8"))].join("\r\n");
  if (!attachments.length) return `${head.join("\r\n")}\r\n${body}\r\n`;
  const cut = `desk-${randomBytes(12).toString("hex")}`, safe = (n) => String(n || "document").replace(/["\r\n\\]/g, "_").slice(0, 150);
  const parts = attachments.map((a) => [`Content-Type: ${a.mime || "application/octet-stream"}; name="${encWord(safe(a.name))}"`, "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename="${encWord(safe(a.name))}"`, "", b64(a.bytes)].join("\r\n"));
  return `${head.join("\r\n")}\r\nContent-Type: multipart/mixed; boundary="${cut}"\r\n\r\n${[body, ...parts].map((p) => `--${cut}\r\n${p}\r\n`).join("")}--${cut}--\r\n`;
}
