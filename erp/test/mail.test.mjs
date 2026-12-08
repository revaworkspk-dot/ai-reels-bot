// Email in: only verified Desk users are acted on, attachments are read, the reply says what was done, repeats are ignored.
import test from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";
import { runEmail } from "../src/jobs.js";
import { parseMail, senderVerified, replyMime, replyText } from "../src/mail.js";

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, ...Array.from({ length: 20000 }, (_, i) => i % 251)]);
let seq = 0;
/** A raw email. auth: the Authentication-Results line the receiving server would add (null for none). */
function mail({ from = "owner@example.com", subject = "Receipts", text = "Please file this receipt.", auth = `mx.cloudflare.net; dkim=pass header.d=example.com; spf=pass; dmarc=pass header.from=example.com`,
  files = [{ name: "taxi.png", type: "image/png", bytes: PNG }], id = `<m${++seq}@example.com>` } = {}) {
  const b = "XXBOUNDARYXX";
  return Buffer.from([...(auth ? [`Authentication-Results: ${auth}`] : []), `From: Sample Sender <${from}>`, "To: ask@desk.example.com", `Subject: ${subject}`, `Message-ID: ${id}`, "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${b}"`, "", `--${b}`, "Content-Type: text/plain; charset=utf-8", "", text,
    ...files.flatMap((f) => [`--${b}`, `Content-Type: ${f.type}; name="${f.name}"`, `Content-Disposition: attachment; filename="${f.name}"`, "Content-Transfer-Encoding: base64", "", f.bytes.toString("base64").replace(/.{76}/g, "$&\r\n")]),
    `--${b}--`, ""].join("\r\n"));
}
const use = (name, input) => ({ type: "tool_use", id: `t${++seq}`, name, input });
const receipt = (vendor) => use("file_document", { attachment: 1, doc_type: "receipt", entity: "shortlist", title: `Receipt - ${vendor}`, summary: "A receipt.", confidence: 0.95,
  fields: JSON.stringify({ vendor, amount: 52.5, vat: 0, date: days(-1), currency: "AED", category: "Travel" }) });
/** A stand-in for Claude that plays the given turns. */
const claude = (turns, seen = []) => { let i = 0; return { turn: async (req) => { seen.push(req); const t = turns[i++]; return t ? { stop_reason: "tool_use", content: t } : { stop_reason: "end_turn", content: [{ type: "text", text: "Filed the receipt." }] }; } }; };
const send = (w, raw, ai, extra = {}) => runEmail({ tx: (fn) => fn(w.sql), ai, raw, opts: w.opts, base: "https://desk.example.com", ...extra });

test("a verified Desk user emails a receipt: it is filed, the reply lists it with links, a repeat is ignored", async () => {
  const w = world(), { sql, call, owner } = w, seen = [];
  const raw = mail();
  const out = await send(w, raw, claude([[receipt("Sample Taxi")]], seen));
  assert.equal(out.to, "owner@example.com"); assert.match(out.inReplyTo, /^<m\d+@example.com>$/);
  assert.match(out.text, /Filed the receipt\./);
  assert.match(out.text, /Receipt - Sample Taxi: done/);
  assert.match(out.text, /https:\/\/desk\.example\.com\/#\/accounts\/Expenses/);
  assert.match(out.text, /#\/automation\/Requests/);
  // Claude saw the picture and the email's words, marked as an email request
  const first = seen[0].messages[0].content; // the first message (the list grows as the turns go on)
  assert.equal(first.filter((c) => c.type === "image").length, 1);
  assert.match(first.at(-1).text, /came by email[\s\S]*Please file this receipt/);
  assert.equal(call(owner, "GET", "expenses").expenses[0].vendor, "Sample Taxi");
  assert.equal(sql.all("SELECT via FROM chat_steps")[0].via, "email");
  const log = call(owner, "GET", "mail-in").mail[0];
  assert.equal(log.status, "done"); assert.equal(log.files, 1); assert.equal(log.steps, 1);
  assert.equal(call(owner, "GET", "chat-steps").steps[0].via, "email");
  // the same message delivered twice does nothing the second time
  assert.equal(await send(w, raw, claude([[receipt("Sample Taxi")]])), null);
  assert.equal(call(owner, "GET", "expenses").expenses.length, 1);
});

test("untrusted mail is never acted on or answered", async () => {
  const w = world(), { sql, person } = w;
  person("Sam");
  const never = { turn: async () => { throw new Error("must not be called"); } };
  assert.equal(await send(w, mail({ from: "stranger@example.org", auth: "mx.cloudflare.net; dmarc=pass header.from=example.org" }), never), null);
  assert.equal(await send(w, mail({ auth: "mx.cloudflare.net; spf=fail; dmarc=fail header.from=example.com" }), never), null);
  assert.equal(await send(w, mail({ auth: null }), never), null);
  assert.equal(await send(w, mail({ from: "sam@example.com", auth: "mx.cloudflare.net; dmarc=pass header.from=evil.example" }), never), null);
  assert.deepEqual(sql.all("SELECT status FROM mail_in ORDER BY id").map((r) => r.status), ["unknown-sender", "unverified", "unverified", "unverified"]);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM blobs")[0].n, 0); // nothing of theirs is kept
  // read-only people get a polite answer and nothing is done
  person("Rita", { role: "readonly" });
  const r = await send(w, mail({ from: "rita@example.com" }), never);
  assert.match(r.text, /can read but not change/);
});

test("email requests follow the owners' rules, and can be made to ask first", async () => {
  const w = world(), { call, owner, sql } = w;
  call(owner, "PUT", "settings", { entity: "*", key: "auto.email", value: "ask" });
  assert.equal(call(owner, "GET", "me").email_mode, "ask");
  const out = await send(w, mail(), claude([[receipt("Sample Fuel")]]));
  assert.match(out.text, /Receipt - Sample Fuel: waiting for approval/);
  assert.match(out.text, /#\/automation\/Approvals/);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM expenses")[0].n, 0);
  // the chat is not affected by the email switch
  assert.equal(call(owner, "GET", "me").actions.find((a) => a.kind === "expense.create").chat, "auto");
});

test("without the AI key the sender is told, and files that cannot be read are listed", async () => {
  const w = world();
  const out = await send(w, mail({ files: [{ name: "notes.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", bytes: Buffer.from("x") }] }), null);
  assert.match(out.text, /AI key is not connected/); assert.match(out.text, /Not read .*notes\.docx/);
});

test("mail parts: parsing, the sender check and the reply format", async () => {
  const m = await parseMail(mail({ subject: "Re: Ünïcode", files: [{ name: "logo.png", type: "image/png", bytes: PNG.subarray(0, 100) }, { name: "bill.pdf", type: "application/pdf", bytes: Buffer.from("%PDF-1.4 sample") }] }));
  assert.equal(m.from, "owner@example.com"); assert.deepEqual(m.files.map((f) => f.name), ["logo.png", "bill.pdf"]); // small images are kept unless shown inline
  assert.deepEqual(senderVerified(m), { ok: true });
  assert.equal(senderVerified({ from: "a@x.com", auth: ["mx; dmarc=none"] }).ok, false);
  const mime = replyMime({ from: "ask@desk.example.com", to: "owner@example.com", subject: "Re: Ünïcode", inReplyTo: "<a@b>", references: "<z@b>", text: "Hello\nThé Desk" });
  assert.match(mime, /^From: The Desk <ask@desk\.example\.com>\r\n/); assert.match(mime, /\r\nSubject: =\?UTF-8\?B\?/); assert.match(mime, /\r\nIn-Reply-To: <a@b>\r\nReferences: <z@b> <a@b>\r\n/);
  assert.match(mime, /Auto-Submitted: auto-replied/);
  assert.equal(Buffer.from(mime.split("\r\n\r\n")[1].replace(/\r\n/g, ""), "base64").toString("utf8"), "Hello\nThé Desk");
  assert.match(replyText({ name: "Sam", reply: "Ok", steps: [], base: "https://d" }), /^Hello Sam,\n\nOk\n\nThe Desk$/);
});
