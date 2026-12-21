// The slow work: asking Claude, and sending things out. Runs outside the request, a few items at a time.
// `tx(fn)` runs fn(sql) inside one database transaction; the waiting on Claude or on the network happens between transactions.
import { REGISTRY, makeKit, houseUser, handle, getBlob, HttpError, chatCatalogue, chatAttach, chatStep, chatAct, chatFile, chatLinkAfterApi } from "./core.js";
import { SENDERS } from "./connectors.js";
import { parseMail, senderVerified, replyText, mailKey } from "./mail.js";
import { MODELS, EFFORTS, costOf, addUsage } from "./models.js";
import { XLSX_MIME, xlsxText } from "./xlsx.js";
import { userForEmail, setEmailHalt, isEmailKind } from "./core.js";

const now = () => new Date().toISOString();
const parse = (v, d) => { try { return v == null ? d : JSON.parse(v); } catch { return d; } };
const aiKit = (sql, opts) => makeKit(sql, houseUser(sql, "ai", "Desk AI"), { ...opts, system: true });
const b64 = (bytes) => Buffer.from(bytes).toString("base64");
/** Keeps what one AI request cost, at list prices (Automation > Queue shows the totals). */
function logUsage(sql, { user_id = null, via, model, usage = {} }) {
  sql.run("INSERT INTO ai_usage (at, user_id, via, model, input_tokens, output_tokens, cache_read, cache_write, cost) VALUES (?,?,?,?,?,?,?,?,?)", now(), user_id, via, model || null,
    usage.input_tokens || 0, usage.output_tokens || 0, usage.cache_read_input_tokens || 0, usage.cache_creation_input_tokens || 0, costOf(model, usage));
}

/** Turn { blob: id } entries into the picture / PDF / text blocks Claude reads. */
function blocks(sql, content) {
  return content.map((c) => {
    if (!c.blob) return c;
    const b = getBlob(sql, c.blob); if (!b) return { type: "text", text: "(a file that was attached is no longer stored)" };
    if (b.mime === "application/pdf") return { type: "document", source: { type: "base64", media_type: b.mime, data: b64(b.bytes) } };
    if (b.mime.startsWith("image/") && b.bytes.length > 5_000_000) return { type: "text", text: `(the picture "${b.name}" is too large to read: send a smaller photo)` };
    if (b.mime.startsWith("image/")) return { type: "image", source: { type: "base64", media_type: b.mime, data: b64(b.bytes) } };
    if (b.mime === XLSX_MIME) { try { return { type: "text", text: xlsxText(b.bytes, b.name).slice(0, 200000) }; } catch (e) { return { type: "text", text: `(the Excel file "${b.name}" could not be opened: ${e.message})` }; } }
    return { type: "text", text: `File "${b.name}":\n${new TextDecoder().decode(b.bytes).slice(0, 200000)}` };
  });
}

/** Each round: work a restart cut off half way is not left stuck for good (15 minutes on). AI jobs go back to the queue (up to 3 tries);
 *  a send that may or may not have gone out is marked failed with a note (never sent twice by itself); lead messages are read again. */
export const STUCK_MINUTES = 15;
export function sweepStuck(sql, at = Date.now()) {
  const old = new Date(at - STUCK_MINUTES * 6e4).toISOString(), t = new Date(at).toISOString(), note = "Interrupted (the Desk restarted while it ran)";
  sql.run("UPDATE ai_jobs SET status = CASE WHEN attempts < 3 THEN 'queued' ELSE 'failed' END, error = ? WHERE status = 'running' AND (started_at IS NULL OR started_at < ?)", note, old);
  sql.run("UPDATE files SET status = 'failed', notes = ? WHERE status = 'reading' AND id IN (SELECT ref_id FROM ai_jobs WHERE ref_type = 'file' AND status = 'failed' AND error = ?)", note, note);
  sql.run("UPDATE outbox SET status = 'failed', error = ?, sent_at = ? WHERE status = 'sending' AND (claimed_at IS NULL OR claimed_at < ?)", `${note}: check whether it went out before sending it again`, t, old);
  try {
    sql.run("UPDATE wa_lead_msgs SET status = CASE WHEN tries < 2 THEN 'queued' ELSE 'seen' END, error = CASE WHEN tries < 2 THEN error ELSE ? END WHERE status = 'working' AND dir = 'in' AND (claimed_at IS NULL OR claimed_at < ?)", note, old);
    sql.run("UPDATE wa_lead_msgs SET status = 'failed', error = ? WHERE status = 'sending' AND dir = 'out' AND (claimed_at IS NULL OR claimed_at < ?)", note, old);
  } catch { /* the WhatsApp module is not there */ }
}

export async function runJobs({ tx, ai, opts = {}, limit = 6 }) {
  const done = [];
  tx((sql) => sweepStuck(sql));
  if (!ai) return done; // no key yet: jobs wait in the queue
  for (let i = 0; i < limit; i++) {
    const job = tx((sql) => {
      const j = sql.all("SELECT * FROM ai_jobs WHERE status = 'queued' AND attempts < 3 ORDER BY id LIMIT 1")[0];
      if (!j) return null;
      sql.run("UPDATE ai_jobs SET status = 'running', attempts = attempts + 1, started_at = ? WHERE id = ?", now(), j.id);
      const shaped = { ...j, input: parse(j.input, {}), blobs: parse(j.blobs, []) };
      try { const k = aiKit(sql, opts), req = REGISTRY.AI[j.kind].build(k, shaped), m = k.setting("*", "ai.model", null);
        return { ...shaped, req: { ...req, ...(MODELS[m] ? { model: m } : {}), content: blocks(sql, req.content) } }; }
      catch (e) { sql.run("UPDATE ai_jobs SET status = 'failed', error = ?, done_at = ? WHERE id = ?", String(e.message || e).slice(0, 500), now(), j.id); return { failed: true }; }
    });
    if (!job) break;
    if (job.failed) continue;
    let res = null, error = null;
    try { res = await ai.complete(job.req); } catch (e) { error = ai.explain ? ai.explain(e) : String(e.message || e); }
    tx((sql) => {
      if (error) {
        const again = job.attempts + 1 < 3 && /rate-limited|error \(5|error \(429|timed out/i.test(error);
        sql.run("UPDATE ai_jobs SET status = ?, error = ?, done_at = ? WHERE id = ?", again ? "queued" : "failed", error.slice(0, 500), now(), job.id);
        if (!again && job.ref_type === "file") sql.run("UPDATE files SET status = 'failed', notes = ? WHERE id = ? AND status = 'reading'", error.slice(0, 500), job.ref_id);
        return;
      }
      let result;
      try { result = REGISTRY.AI[job.kind].apply(aiKit(sql, opts), job, res.output); }
      catch (e) { if (!(e instanceof HttpError)) throw e; result = { error: e.message }; }
      logUsage(sql, { user_id: job.created_by, via: `job:${job.kind}`, model: job.req.model || ai.model, usage: res.usage });
      sql.run("UPDATE ai_jobs SET status = 'done', result = ?, error = NULL, tokens_in = ?, tokens_out = ?, done_at = ? WHERE id = ?", JSON.stringify(result ?? null),
        res.usage?.input_tokens ?? null, res.usage?.output_tokens ?? null, now(), job.id);
    });
    done.push(job.id);
  }
  return done;
}

export async function runOutbox({ tx, env, limit = 10 }) {
  const halt = setEmailHalt(env);
  tx((sql) => sweepStuck(sql));
  tx((sql) => { // email kill switch: queued email waits as "halted"; when the switch is off it goes back to the queue
    const em = Object.keys(REGISTRY.CONNECTORS).filter(isEmailKind);
    if (em.length) sql.run(`UPDATE outbox SET status = ? WHERE status = ? AND kind IN (${em.map(() => "?").join(",")})`, ...(halt ? ["halted", "queued"] : ["queued", "halted"]), ...em);
  });
  for (let i = 0; i < limit; i++) {
    const item = tx((sql) => {
      const kinds = Object.entries(REGISTRY.CONNECTORS).filter(([k, c]) => SENDERS[k] && (c.needs || []).every((n) => env[n]) && !(halt && isEmailKind(k))).map(([k]) => k);
      if (!kinds.length) return null;
      const o = sql.all(`SELECT * FROM outbox WHERE status = 'queued' AND attempts < 3 AND kind IN (${kinds.map(() => "?").join(",")}) ORDER BY id LIMIT 1`, ...kinds)[0];
      if (o) sql.run("UPDATE outbox SET status = 'sending', attempts = attempts + 1, claimed_at = ? WHERE id = ?", now(), o.id);
      return o && { ...o, payload: parse(o.payload, {}) };
    });
    if (!item) break;
    let result = null, error = null;
    try { result = await SENDERS[item.kind](env, item.payload); } catch (e) { error = String(e.message || e).slice(0, 500); }
    tx((sql) => sql.run("UPDATE outbox SET status = ?, result = ?, error = ?, sent_at = ? WHERE id = ?", error ? (item.attempts + 1 < 3 ? "queued" : "failed") : "sent", result && JSON.stringify(result), error, now(), item.id));
  }
}

/** "Ask the Desk": Claude works for the signed-in person and can do nothing they cannot. It reads attached photos, PDFs and screenshots,
 *  files them (file_document), does the work through the owners' automation rules (desk_act) and looks things up (desk_api).
 *  Every change is kept as a step with links and an Undo, returned in `steps`. */
/** confirm = { confirmed } (WhatsApp, owners' request 9 Dec): until the person confirmed a summary, nothing may change; look-ups and sending files to the person asking are fine. */
export const CONFIRM_FIRST = "Plan first, act after Yes: every step that changes something is held and listed for the person (it answers \"planned\" with a ref such as new-1; use that ref wherever a later step needs the new record's id). Look things up first so you plan the right records and do not make duplicates. Plan ALL the steps the request needs (e.g. a person with WhatsApp access to a company: add them, then client.whatsapp with that company's client_id and their role, which puts them on it), not just the first. Do not list the steps yourself: the Desk lists the held steps under \"What I will do\". Then write, as text: \"Still missing:\" with the details the Desk usually keeps for these records that were not given (for a person on a company: role, share %, nationality, passport, Emirates ID, email; for WhatsApp access: whether they agreed; for a company: licence number, authority, expiry, shareholders). Do not ask anything in the text. Finally call offer_choices with the single most important question as its question, ending \"Shall I go ahead?\" (e.g. \"Did they agree to WhatsApp access? Shall I go ahead?\"), and the options \"Yes, go ahead\", \"Change something\", \"Cancel\": Yes runs the plan with what is known, and missing details are filled in as they come.";
export async function runAssistant({ tx, ai, userOf, history = [], text, files = [], entity, via, confirm = null, opts: baseOpts = {} }) {
  const opts = via ? { ...baseOpts, via } : baseOpts;
  if (!ai) return { reply: "The AI key is not connected yet, so I cannot answer. Everything else in the Desk works.", actions: [], steps: [] };
  const cat = tx((sql) => {
    const u = userOf(sql); if (!u) throw new HttpError(403, "You are not on the list of people who may use this system.");
    const kit = makeKit(sql, u, opts), c = chatCatalogue(sql, u, opts);
    const res = Object.entries(REGISTRY.RESOURCES).filter(([, d]) => kit.has(d.area)).map(([n, d]) => `${n}: ${d.fields.map((f) => (d.enums?.[f] ? `${f} (one of: ${d.enums[f].join("|")})` : f)).join(", ")}${d.required ? ` (needs ${d.required.join(", ")})` : ""}`).join("\n");
    const pipes = Object.entries(kit.PIPELINES).filter(([, p]) => kit.has(p.area) && kit.mine.includes(p.entity)).map(([k, p]) => `${k} (${p.entity}): ${p.stages.join(" > ")}; closed: ${p.closed.join(", ")}`).join("\n");
    const attached = chatAttach(sql, u, files, { entity, note: text }, opts);
    const model = kit.setting("*", "ai.model", null), effort = kit.setting("*", "ai.effort", "low");
    return { ...c, attached, res, pipes, model: MODELS[model] ? model : null, effort: EFFORTS.includes(effort) ? effort : "low", routes: Object.entries(REGISTRY.ROUTES).filter(([, r]) => kit.has(r.area)).map(([n]) => n).join(", "), who: `${u.name} (${u.role})`, readonly: u.role === "readonly",
      today: kit.today, entities: kit.mine.join(", "), content: blocks(sql, attached.flatMap((a) => [{ type: "text", text: `Attachment ${a.n}: "${a.name}" (Desk file ${a.file_id})` }, { blob: a.blob_id }])) };
  });
  const acts = cat.actions.map((a) => `- ${a.kind}: ${a.label}${a.area !== "core" ? ` [${a.area}]` : ""}. ${a.mode === "auto" ? "Runs at once." : "Waits for an owner or manager to approve."}${a.payload ? ` Payload: ${a.payload}` : ""}`).join("\n");
  const docs = cat.docs.map((d) => `- ${d.id}: ${d.label}. ${d.hint || ""} Fields: ${d.fields.join(", ")}`).join("\n");
  const system = `You are the assistant inside "the Desk", the internal system of Shortlist (UAE company setup, structuring, compliance) and Africa Trade Connect (ATC, a trade-introduction desk; ATC is an introducer only: never write "financing", "loans" or "capital" in anything a client could read).\n` +
    `You act for ${cat.who}. Today is ${cat.today}. Their entities: ${cat.entities}.${cat.readonly ? " They may only read, so do not try to change anything." : ""}\n` +
    `People send you requests in plain words, often with photos, PDFs or screenshots attached (receipts, supplier bills, bank transfer proofs, trade licences, passports, screenshots of other systems). Read each attachment carefully and do the work with little back-and-forth: ` +
    `look things up first so you never make duplicates, then act. Names are often typed loosely ("Riverstone" for "River Stone FZ-LLC"): if a search finds nothing, try a shorter part of the name or list the register before saying it is not there, and when one record clearly matches, use it. Never invent a value you cannot see; leave it out. Where a step has defaults, use them and say which (the person can change them later) instead of asking. Ask only when a fact you need is missing and cannot be found. Deleting is not available to you.\n\n` +
    `How to act:\n1. file_document: ALWAYS use it first for every attached document of a known type (passport, visa, Emirates ID, licence, receipt, bill, payment proof...), even when the person asks for something else with it: it keeps the copy on the right person or company with everything read from it. Then do the rest. This does the standard filing (records the expense or bill, matches a payment to its invoice, opens or updates the client from a licence, tracks expiry dates) and links the document. Use it once per document.\n` +
    `2. desk_act: every other change (raise an invoice, add a client, a contact, a task, send an invoice). It goes through the owners' automation rules: some steps run at once, others wait for approval. Anything a client or the public would see always waits for approval; say so plainly. Set confidence to how sure you are of the values (1 when the person told you exactly).\n` +
    `3. desk_api: read anything, and make small changes the person asks for to existing records (PATCH, or POST to an action such as /api/invoices/<id>/send). New records go through desk_act, not desk_api.\n` +
    `Vault (logins, portal accounts, API keys, secure notes): GET /api/vault-items?q=, GET /api/vault-items/<id>, POST /api/vault-items {entity, kind: login|portal|api_key|note, login_type: bank|government|email|business_app|social|device|other, provider (the authority, bank or service, e.g. "FTA (EmaraTax)"; filled from url when left out), title, url, username, secret (the main password), notes, client_id, client_name, shared_with: "all" or [user ids]}, PATCH /api/vault-items/<id>.\n` +
    `Each further way into an account is a sign-in step: POST /api/vault-factors {item_id, kind, detail, holder_id, secret}, PATCH /api/vault-factors/<id>. Kinds: otp_email (detail = the address the code goes to), otp_sms (detail = the phone number), authenticator (detail = which app, whose phone), push (approve on a phone app such as UAE Pass or the bank's app), passkey (which device or key), security_question (detail = the question, secret = the answer), memorable (detail = what the site calls it, secret = the word or phrase), pin (detail = what it is for, secret = the PIN), recovery_codes (secret = the codes), account_id (detail = what the site calls it, secret = the number), recovery_contact (detail = the address or number), other. holder_id is the Desk user whose inbox, phone or device it is (look people up with GET /api/users).\n` +
    `For a well-known authority, free zone or bank (FTA, MOHRE, ICP, GDRFA, UAE Pass, DMCC, IFZA, Emirates NBD...) set provider and leave url out: the Desk fills the official site. For anything else, ask for the address if it was not given.\n` +
    `When adding a login: check it is not already there, save what the person said (main password as secret, each other way in as a step), set login_type, and look at "missing" in the answer: if anything usual for that type is not recorded and the person did not say it does not apply, end by asking one short question listing those items (e.g. "Does it also use a memorable word, security questions or a PIN?"). Do not guess or make up any value. Every password, answer, PIN, phrase, code or customer number goes only in "secret": never in notes or detail, and never repeat one in your answer. You can never see a stored secret.\n` +
    `When something you need is missing or unclear and there are likely answers (who, when, which client, which of several matches), call offer_choices with 2 to 6 short options instead of asking in prose; ask one thing at a time.\n` +
    `Times: the person's messages start with the current UAE time; reminders use Asia/Dubai unless the person says otherwise (Asia/Karachi for Pakistan time). "In 10 minutes" means from that time.\n` +
    `A person's own list: "remind me", "add to my list", "what is on my list" are about the person asking (GET /api/me gives their id and email). Their to-do list is tasks with owner_id = their id (task.create; list with GET /api/tasks?owner_id=<id>&status=open; done or dropped with PATCH /api/tasks/<id> {status}). An email at a time is a reminder to their own email; when they ask to be reminded about a to-do, add the task with its due date too. Words for times: morning 09:00, noon 12:00, afternoon 14:00, evening 18:00, end of day 17:00, tomorrow = the next day in UAE time.\n` +
    `Their reminders: GET /api/reminders?status=active (q= to search). Stop one with PATCH /api/reminders/<id> {status: "cancelled"} (pause: "paused", resume: "active"; change the time with {at}). If several match what they want stopped, call offer_choices listing them (title and time) with multiple: true; never cancel ones they did not mean. Daily ones: repeat daily (weekdays for working days).\n` +
    `Clients and people: create entries with whatever the person gives you, straight away (a client with only a name, a person with only a name and a role), and file every document sent; then list what is still missing in one short message and ask for it, one thing at a time with offer_choices when there are likely answers, and fill each detail in as it comes (PATCH the record). Never hold an entry back because details are missing. ` +
    `A person on a company: POST via desk_act record.create resource client-people {client_id, name, roles: [shareholder|manager|director|signatory|employee|dependant|other], share_pct, start_date}. A role that ended: PATCH /api/client-people/<id> {end_date: YYYY-MM-DD} (today if they say "has left"); find it with GET /api/client-people?client_id=<id>. ` +
    `A client contact's WhatsApp access to their own companies: client.whatsapp {individual_id (GET /api/individuals?q=name), phone with country code, access: documents | status | full | off, consent: true when the person asking says the client agreed, client_id and roles of the company it is for} (owners and managers only; if consent is not mentioned, ask). Access only covers companies the person is on: for "access to <company>" always give that company's client_id (and their role if known), which puts them on it in the same step.\n` +
    `Reminders by email: reminder.create (Desk people; runs at once) or reminder.external (anyone else; waits for an owner). You need what, when and who: never guess them.\n` +
    `Finish with a short answer in plain text (no markdown, no asterisks or headings): what you did, what waits for approval, and anything the person should check. The screen shows links and Undo for each step, so do not paste addresses.\n\n` +
    `Steps for desk_act (kind: what it does):\n${acts}\nFor record.create, "resource" is one of: ${cat.registers.join(", ")}.\n\n` +
    (docs ? `Document types for file_document:\n${docs}\n\n` : "") +
    `Addresses for desk_api: GET /api/<resource>?q=&entity=&<filter>= lists; GET /api/<resource>/<id>; PATCH /api/<resource>/<id> changes.\nResources and their fields:\n${cat.res}\n\n` +
    `Pipelines (GET /api/deals?pipeline=&open=1, POST /api/deals/<id>/move {stage,lost_reason}, POST /api/deals/<id>/activities {kind,text}):\n${cat.pipes}\n\n` +
    `Also: GET /api/due?days=30, GET /api/dashboard, GET /api/search?q=, GET /api/proposals?status=pending, POST /api/proposals/<id>/approve. Other areas: ${cat.routes}.`;
  const entities = ["shortlist", "atc"];
  const tools = [{ name: "desk_api", description: "Call the Desk's own API as the signed-in person. Returns the JSON answer (long lists are cut).", strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["method", "path", "body"], properties: { method: { type: "string", enum: ["GET", "POST", "PATCH"] },
      path: { type: "string", description: "Starts with /api/ and may carry a query string" }, body: { type: "string", description: "JSON text for POST and PATCH; empty string for GET" } } } },
  { name: "desk_act", description: "Do one step through the owners' automation rules. Returns whether it ran at once or waits for approval.", strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["entity", "kind", "title", "body", "payload", "confidence", "attachment"], properties: {
      entity: { type: "string", enum: entities }, kind: { type: "string", enum: cat.actions.map((a) => a.kind) }, title: { type: "string", description: "One line a person would recognise, e.g. 'Setup invoice for Sample Trading FZ-LLC'" },
      body: { type: "string", description: "Anything the approver should know; empty if nothing" }, payload: { type: "string", description: "JSON object text with the step's details" },
      confidence: { type: "number", description: "0 to 1" }, attachment: { type: "integer", description: "The attachment this step comes from, or 0" } } } }];
  tools.push({ name: "offer_choices", description: "Ask the person one question with buttons to tap (the screen shows them under your message; they can also type something else). Use it instead of asking in prose whenever likely answers exist: who should get a reminder, when, which client or record, which of several matches. Your turn ends after it.", strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["question", "options", "multiple"], properties: {
      question: { type: "string", description: "One short question" }, options: { type: "array", items: { type: "string" }, description: "2 to 6 short answers the person can tap, each complete on its own (e.g. 'Me (sam@...)', 'Tomorrow 9:00 Dubai time')" },
      multiple: { type: "boolean", description: "true when several may be picked together (e.g. several people to remind)" } } } });
  if (cat.docs.length) tools.push( // always offered (when the person has document types), so the tool list, and its cache, stays the same between messages
{ name: "file_document", description: "File one attached document of a known type, with the values read from it.", strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["attachment", "doc_type", "entity", "title", "summary", "confidence", "fields"], properties: {
      attachment: { type: "integer" }, doc_type: { type: "string", enum: cat.docs.map((d) => d.id) }, entity: { type: "string", enum: entities },
      title: { type: "string", description: "A short file name, e.g. 'Receipt - Sample Taxi - 2026-12-01'" }, summary: { type: "string", description: "One plain sentence on what it is" },
      confidence: { type: "number", description: "0 to 1: how sure you are of the type and the values" }, fields: { type: "string", description: "JSON object text with the type's fields, copied exactly as printed; null for anything not visible. Dates YYYY-MM-DD, amounts as plain numbers." } } } });
  // The time of day goes with the new message, not in the instructions, so the cached instructions stay the same between messages.
  const uae = new Date(Date.now() + 4 * 36e5), clock = `[Now: ${uae.toISOString().slice(0, 10)} ${uae.toISOString().slice(11, 16)} UAE time (Asia/Dubai, UTC+4); ${uae.toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })}]`;
  const ask = `${clock}\n${String(text || "").trim() || (cat.attached.length ? "Read the attached files and file them." : "")}`;
  const first = cat.attached.length ? [...cat.content, { type: "text", text: ask.slice(0, 6000) }] : ask.slice(0, 6000);
  const messages = [...history.filter((h) => ["user", "assistant"].includes(h.role) && typeof h.content === "string").slice(-12).map((h) => ({ role: h.role, content: h.content.slice(0, 6000) })), { role: "user", content: first }];
  const actions = [], steps = [], usage = {}, model = cat.model || ai.model;
  const finish = (reply, choices) => {
    if (Object.keys(usage).length) tx((sql) => logUsage(sql, { user_id: userOf(sql)?.id, via: via || "chat", model, usage }));
    return { reply, ...(choices?.options?.length ? { choices } : {}), ...(blocked.length ? { planned: [...blocked] } : {}), actions, steps, files: cat.attached.map((a) => ({ n: a.n, file_id: a.file_id, name: a.name })), usage: { ...usage, model, cost: Math.round(costOf(model, usage) * 10000) / 10000 } };
  };
  const written = [], blocked = []; let nudged = false; // what the AI wrote along the way, and the steps held back for a Yes: the summary is built from them (9 Dec)
  /** One held-back step in plain words, from the call itself (not from the AI's prose), so the person sees exactly what Yes will do. */
  const describe = (c) => {
    const i = c.input || {}, p = (() => { try { return typeof i.payload === "string" ? JSON.parse(i.payload || "{}") : i.payload || {}; } catch { return {}; } })();
    const vals = (o) => Object.entries(o || {}).filter(([k, v]) => !k.startsWith("_") && !["resource", "entity", "confidence"].includes(k) && v != null && v !== "" && typeof v !== "object" && !/secret|password|pin/i.test(k)).slice(0, 8).map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v).slice(0, 80)}`).join(", ");
    if (c.name === "desk_act") return `${i.title || i.kind}${vals(p) ? ` (${vals(p)})` : ""}`;
    if (c.name === "file_document") return `File ${i.title || i.doc_type}${i.summary ? `: ${i.summary}` : ""}`;
    const b = (() => { try { return JSON.parse(i.body || "{}"); } catch { return {}; } })(), what = String(i.path || "").split("?")[0].split("/").filter(Boolean).slice(1).join(" ").replace(/-/g, " ");
    return `${i.method === "PATCH" ? "Change" : "Update"} ${what}${vals(b) ? ` (${vals(b)})` : ""}`;
  };
  for (let turn = 0; turn < 40; turn++) { // decision 128: room for long jobs (many documents, many records) in one request
    let res;
    try { res = await ai.turn({ system, messages, tools, model: cat.model || undefined, effort: cat.effort }); addUsage(usage, res.usage); } catch (e) { return finish(ai.explain ? ai.explain(e) : "Something went wrong talking to Claude."); }
    if (res.stop_reason === "refusal") return finish("I can't help with that request.");
    written.push(...res.content.filter((b) => b.type === "text").map((b) => b.text.trim()).filter(Boolean));
    const choice = res.content.find((b) => b.type === "tool_use" && b.name === "offer_choices");
    const calls = res.content.filter((b) => b.type === "tool_use" && b.name !== "offer_choices");
    if (choice) { // run any other steps in the same answer, then show the question with its buttons and wait for the person
      for (const c of calls) { try { tool(c); } catch { /* reported by the next turn if it matters */ } }
      const i = choice.input || {}, asking = confirm && !confirm.confirmed && (Array.isArray(i.options) ? i.options : []).some((o) => /^yes/i.test(String(o)));
      if (asking && !blocked.length && !nudged) { // "Go ahead?" with no step held (only prose, 9 Dec screenshot): back to the AI once
        nudged = true;
        messages.push({ role: "assistant", content: res.content });
        messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: choice.id, is_error: true, content: "Nothing to confirm yet: no step is held. Call the tools for every step now (they are held back until Yes and listed for the person), then ask again." },
          ...calls.map((c) => ({ type: "tool_result", tool_use_id: c.id, content: "Not run." }))] });
        continue;
      }
      const plan = asking && blocked.length ? `What I will do:\n${blocked.map((b, n) => `${n + 1}. ${b}`).join("\n")}` : "";
      const said = [...(confirm && !confirm.confirmed ? written : res.content.filter((b) => b.type === "text").map((b) => b.text.trim())), plan].filter(Boolean).join("\n\n").trim();
      return finish([said, String(i.question || "Which one?")].filter(Boolean).join("\n\n"), { options: (Array.isArray(i.options) ? i.options : []).map((o) => String(o).slice(0, 160)).filter(Boolean).slice(0, 8), multiple: !!i.multiple });
    }
    if (res.stop_reason !== "tool_use" || !calls.length) return finish(res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim() || "Done.");
    messages.push({ role: "assistant", content: res.content });
    const results = calls.map((c) => {
      let out, bad = false;
      try { out = JSON.stringify(tool(c)).slice(0, 12000); }
      catch (e) { bad = true; out = e instanceof HttpError ? `Refused (${e.status}): ${e.message}` : `Error: ${String(e.message || e).slice(0, 300)}`; }
      return { type: "tool_result", tool_use_id: c.id, content: out, ...(bad ? { is_error: true } : {}) };
    });
    messages.push({ role: "user", content: results });
  }
  return finish("That took more steps than I am allowed in one go. Here is where I got to: ask me to continue.");

  /** Whether a tool call changes anything. Sending a reminder or file now to the person asking alone is not a change. */
  function changes(c) {
    const i = c.input || {};
    if (c.name === "desk_api") return i.method !== "GET";
    if (c.name === "desk_act" && /^reminder\./.test(i.kind)) { const p = (() => { try { return JSON.parse(i.payload || "{}"); } catch { return {}; } })(), me = tx((sql) => userOf(sql)?.email || "").toLowerCase();
      const to = (Array.isArray(p.recipients) ? p.recipients : String(p.recipients || "").split(/[,;\s]+/)).map((e) => String(e).toLowerCase()).filter(Boolean);
      return !(p.send_now && to.length && to.every((e) => e === me)); }
    return c.name === "desk_act" || c.name === "file_document";
  }
  function tool(c) {
    const i = c.input || {};
    if (confirm && !confirm.confirmed && changes(c)) { // held for the Yes: the AI gets a placeholder so it can plan the steps that depend on this one
      const d = describe(c); if (!blocked.includes(d)) blocked.push(d);
      return { planned: true, ref: `new-${blocked.indexOf(d) + 1}`, note: "Held until the person says Yes. Use the ref where a later step needs this record's id; plan the remaining steps, then the summary with Still missing, then offer_choices." };
    }
    if (c.name === "desk_act") return tx((sql) => { const u = userOf(sql);
      const { out: p, step } = chatStep(sql, u, { title: String(i.title || i.kind).slice(0, 200), entity: i.entity, via }, () => chatAct(sql, u, i, cat.attached, opts));
      if (step) steps.push(step);
      return { proposal: p.id, status: p.status === "auto" ? "done" : p.status === "pending" ? "waiting for approval" : p.status, result: p.result, flags: p.flags }; });
    if (c.name === "file_document") return tx((sql) => { const u = userOf(sql);
      const { out, step } = chatStep(sql, u, { title: String(i.title || i.doc_type).slice(0, 200), entity: i.entity, via }, () => { const r = chatFile(sql, u, i, cat.attached, opts); return { ...r, review: r.status !== "filed" }; });
      if (step) { step.summary ??= out.summary; steps.push(step); }
      return { status: out.status === "filed" ? "filed" : "filed, but a person should check it", summary: out.summary }; });
    if (c.name !== "desk_api") throw new HttpError(400, "Unknown tool");
    const { method, path, body } = i, url = new URL(path, "https://desk.local"), name = url.pathname.split("/")[2] || "";
    if (!url.pathname.startsWith("/api/") || !["GET", "POST", "PATCH"].includes(method)) throw new HttpError(400, "Only GET, POST and PATCH on /api/ are available");
    // The vault is open to the chat for listing, adding and changing entries (its own fences apply); never for showing a secret,
    // re-sealing or the access report, so no stored password ever reaches the AI.
    const vaultOk = /^\/api\/vault-(items|factors)(\/\d+)?\/?$/.test(url.pathname) || (method === "GET" && /^\/api\/vault-documents(\/\d+)?\/?$/.test(url.pathname));
    if (!vaultOk && (/^\/api\/(export|seed|reset|upload|blobs|assistant|vault|chat-steps|settings|users)/.test(url.pathname) && method !== "GET" || /^\/api\/(export|blobs|vault|data-import)/.test(url.pathname))) throw new HttpError(403, "That part is not available to the assistant");
    if (method === "POST" && /^\/api\/[\w-]+$/.test(url.pathname.replace(/\/$/, "")) && (REGISTRY.RESOURCES[name] || name === "deals")) throw new HttpError(400, "New records go through desk_act (record.create, or the matching step), so the owners' automation rules apply");
    const req = { method, path: url.pathname.replace(/\/$/, ""), query: Object.fromEntries(url.searchParams), body: body ? JSON.parse(body) : {} };
    if (method === "GET") return tx((sql) => handle(sql, userOf(sql), req, opts)).data;
    return tx((sql) => { const u = userOf(sql);
      const [r, rid, sub] = url.pathname.split("/").slice(2), what = { "vault-items": "vault login", "vault-factors": "sign-in step", "client-people": "person on a company" }[r] || r.replace(/-/g, " ").replace(/s$/, "");
      const named = (o) => { const d = o?.data || {}, x = d.item || d.record || d.factor || {}; return x.title || x.name || x.kind_label || x.number || x.ref || ""; };
      const { out, step } = chatStep(sql, u, { via, title: (o) => `${sub ? sub.replace(/-/g, " ") : method === "POST" ? "Added" : "Changed"} ${what}${named(o) ? `: ${named(o)}` : rid ? ` #${rid}` : ""}` }, () => handle(sql, u, req, opts));
      if (step) steps.push(step); actions.push({ method, path: url.pathname });
      if (cat.attached.length === 1 && method === "PATCH") chatLinkAfterApi(sql, u, cat.attached[0], url.pathname, out.data, opts); // the one attachment goes with the record it changed
      return out.data; });
  }
}

/** An email to the Desk: check the sender, keep the attachments, let the assistant do the work as that person, and return the reply
 *  to send back ({ to, subject, text, inReplyTo, references }) or null when nothing should be sent (unknown or unverified sender, a repeat). */
export async function runEmail({ tx, ai, raw, envelopeFrom, owners = [], base = "https://desk.shortlist.ae", opts = {} }) {
  const mail = await parseMail(raw), key = mailKey(mail, raw), t = () => new Date().toISOString();
  const start = tx((sql) => {
    if (sql.all("SELECT 1 FROM mail_in WHERE message_key = ?", key).length) return { repeat: true };
    const u = userForEmail(sql, mail.from, owners), check = senderVerified(mail);
    const status = !u || !u.active || u.role === "agent" ? "unknown-sender" : !check.ok ? "unverified" : u.role === "readonly" ? "refused" : "working";
    const note = status === "unverified" ? check.why : status === "refused" ? "Read-only people cannot ask the Desk to change things by email." : status === "unknown-sender" ? "The sender is not a Desk user." : null;
    sql.run("INSERT INTO mail_in (message_key, from_addr, subject, user_id, status, note, files, created_at) VALUES (?,?,?,?,?,?,?,?)", key, mail.from.slice(0, 200), mail.subject.slice(0, 300),
      u?.id ?? null, status, note, mail.files.length, t());
    const id = sql.all("SELECT last_insert_rowid() AS id")[0].id;
    if (status !== "working") return { id, status, user: u };
    const kit = makeKit(sql, u, opts), blobs = mail.files.map((f) => kit.blob.put(f.bytes, { mime: f.mime, name: f.name }).id);
    return { id, status, user: u, blobs };
  });
  if (start.repeat || start.status === "unknown-sender" || start.status === "unverified") return null; // never answer mail we cannot trust
  const reply = (text) => ({ to: mail.from, subject: mail.subject, inReplyTo: mail.messageId, references: mail.references, text });
  if (start.status === "refused") return reply(replyText({ name: start.user.name, reply: "Your Desk role can read but not change things, so nothing was done.", base }));
  const text = [`(This request came by email${envelopeFrom && envelopeFrom.toLowerCase() !== mail.from ? `, sent through ${envelopeFrom}` : ""}. Subject: ${mail.subject || "none"})`,
    mail.text || "(no text: do what the attachments call for)", mail.skipped.length ? `(Also attached but not readable here: ${mail.skipped.join(", ")})` : ""].filter(Boolean).join("\n\n");
  let out;
  try { out = await runAssistant({ tx, ai, via: "email", userOf: (sql) => sql.all("SELECT * FROM users WHERE id = ? AND active = 1", start.user.id)[0], text, files: start.blobs, opts }); }
  catch (e) { out = { reply: e instanceof HttpError ? `Nothing was done: ${e.message}` : "Something went wrong, so nothing more was done. Try again or use Ask the Desk.", steps: [], failed: true }; if (!(e instanceof HttpError)) console.error(e); }
  const body = replyText({ name: start.user.name, reply: out.reply, steps: out.steps, skipped: mail.skipped, base });
  tx((sql) => sql.run("UPDATE mail_in SET status = ?, reply = ?, steps = ?, done_at = ? WHERE id = ?", out.failed ? "failed" : "done", body.slice(0, 20000), out.steps.length, t(), start.id));
  return reply(body);
}
