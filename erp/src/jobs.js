// The slow work: asking Claude, and sending things out. Runs outside the request, a few items at a time.
// `tx(fn)` runs fn(sql) inside one database transaction; the waiting on Claude or on the network happens between transactions.
import { REGISTRY, makeKit, houseUser, handle, getBlob, HttpError } from "./core.js";
import { SENDERS } from "./connectors.js";

const now = () => new Date().toISOString();
const parse = (v, d) => { try { return v == null ? d : JSON.parse(v); } catch { return d; } };
const aiKit = (sql, opts) => makeKit(sql, houseUser(sql, "ai", "Desk AI"), { ...opts, system: true });
const b64 = (bytes) => Buffer.from(bytes).toString("base64");

/** Turn { blob: id } entries into the picture / PDF / text blocks Claude reads. */
function blocks(sql, content) {
  return content.map((c) => {
    if (!c.blob) return c;
    const b = getBlob(sql, c.blob); if (!b) return { type: "text", text: "(a file that was attached is no longer stored)" };
    if (b.mime === "application/pdf") return { type: "document", source: { type: "base64", media_type: b.mime, data: b64(b.bytes) } };
    if (b.mime.startsWith("image/")) return { type: "image", source: { type: "base64", media_type: b.mime, data: b64(b.bytes) } };
    return { type: "text", text: `File "${b.name}":\n${new TextDecoder().decode(b.bytes).slice(0, 200000)}` };
  });
}

export async function runJobs({ tx, ai, opts = {}, limit = 6 }) {
  const done = [];
  if (!ai) return done; // no key yet: jobs wait in the queue
  for (let i = 0; i < limit; i++) {
    const job = tx((sql) => {
      const j = sql.all("SELECT * FROM ai_jobs WHERE status = 'queued' AND attempts < 3 ORDER BY id LIMIT 1")[0];
      if (!j) return null;
      sql.run("UPDATE ai_jobs SET status = 'running', attempts = attempts + 1 WHERE id = ?", j.id);
      const shaped = { ...j, input: parse(j.input, {}), blobs: parse(j.blobs, []) };
      try { const req = REGISTRY.AI[j.kind].build(aiKit(sql, opts), shaped); return { ...shaped, req: { ...req, content: blocks(sql, req.content) } }; }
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
      sql.run("UPDATE ai_jobs SET status = 'done', result = ?, error = NULL, tokens_in = ?, tokens_out = ?, done_at = ? WHERE id = ?", JSON.stringify(result ?? null),
        res.usage?.input_tokens ?? null, res.usage?.output_tokens ?? null, now(), job.id);
    });
    done.push(job.id);
  }
  return done;
}

export async function runOutbox({ tx, env, limit = 10 }) {
  for (let i = 0; i < limit; i++) {
    const item = tx((sql) => {
      const kinds = Object.entries(REGISTRY.CONNECTORS).filter(([k, c]) => SENDERS[k] && (c.needs || []).every((n) => env[n])).map(([k]) => k);
      if (!kinds.length) return null;
      const o = sql.all(`SELECT * FROM outbox WHERE status = 'queued' AND attempts < 3 AND kind IN (${kinds.map(() => "?").join(",")}) ORDER BY id LIMIT 1`, ...kinds)[0];
      if (o) sql.run("UPDATE outbox SET status = 'sending', attempts = attempts + 1 WHERE id = ?", o.id);
      return o && { ...o, payload: parse(o.payload, {}) };
    });
    if (!item) break;
    let result = null, error = null;
    try { result = await SENDERS[item.kind](env, item.payload); } catch (e) { error = String(e.message || e).slice(0, 500); }
    tx((sql) => sql.run("UPDATE outbox SET status = ?, result = ?, error = ?, sent_at = ? WHERE id = ?", error ? (item.attempts + 1 < 3 ? "queued" : "failed") : "sent", result && JSON.stringify(result), error, now(), item.id));
  }
}

/** "Ask the Desk": Claude works through the same API as the screen, as the signed-in person, so it can do nothing they cannot. */
export async function runAssistant({ tx, ai, userOf, history = [], text, opts = {} }) {
  if (!ai) return { reply: "The AI key is not connected yet, so I cannot answer. Everything else in the Desk works.", actions: [] };
  const catalogue = tx((sql) => {
    const u = userOf(sql); if (!u) throw new HttpError(403, "You are not on the list of people who may use this system.");
    const kit = makeKit(sql, u, opts);
    const res = Object.entries(REGISTRY.RESOURCES).filter(([, d]) => kit.has(d.area)).map(([n, d]) => `${n}: ${d.fields.join(", ")}${d.required ? ` (needs ${d.required.join(", ")})` : ""}`).join("\n");
    const pipes = Object.entries(REGISTRY.MODULES.length ? kit.PIPELINES : kit.PIPELINES).filter(([, p]) => kit.has(p.area) && kit.mine.includes(p.entity)).map(([k, p]) => `${k} (${p.entity}): ${p.stages.join(" > ")}; closed: ${p.closed.join(", ")}`).join("\n");
    return { res, pipes, routes: Object.entries(REGISTRY.ROUTES).filter(([, r]) => kit.has(r.area)).map(([n]) => n).join(", "), who: `${u.name} (${u.role})`, today: kit.today, entities: kit.mine.join(", ") };
  });
  const system = `You are the assistant inside "the Desk", the internal system of Shortlist (UAE company setup, structuring, compliance) and Africa Trade Connect (ATC, a trade-introduction desk; ATC is an introducer only: never write "financing", "loans" or "capital" in anything a client could read).\n` +
    `You act for ${catalogue.who}. Today is ${catalogue.today}. Their entities: ${catalogue.entities}.\n` +
    `Use the desk_api tool to read and change records; it is the same API the screen uses and enforces the person's permissions. Look things up before answering; never invent a record. ` +
    `Do what is asked without asking for confirmation when the request is clear; ask only when a needed fact is missing. Deleting is not available to you. Answer in a few plain sentences; say exactly what you changed.\n\n` +
    `Addresses: GET /api/<resource>?q=&entity=&<filter>= lists; GET /api/<resource>/<id>; POST /api/<resource> creates; PATCH /api/<resource>/<id> changes.\nResources and their fields:\n${catalogue.res}\n\n` +
    `Pipelines (GET /api/deals?pipeline=&open=1, POST /api/deals {pipeline,title,...,data:{}}, POST /api/deals/<id>/move {stage,lost_reason}, POST /api/deals/<id>/activities {kind,text}):\n${catalogue.pipes}\n\n` +
    `Also: GET /api/due?days=30, GET /api/dashboard, GET /api/search?q=, GET /api/proposals?status=pending, POST /api/proposals/<id>/approve. Other areas: ${catalogue.routes}.`;
  const tools = [{ name: "desk_api", description: "Call the Desk's own API as the signed-in person. Returns the JSON answer (long lists are cut).", strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["method", "path", "body"], properties: { method: { type: "string", enum: ["GET", "POST", "PATCH"] },
      path: { type: "string", description: "Starts with /api/ and may carry a query string" }, body: { type: "string", description: "JSON text for POST and PATCH; empty string for GET" } } } }];
  const messages = [...history.filter((h) => ["user", "assistant"].includes(h.role) && typeof h.content === "string").slice(-12).map((h) => ({ role: h.role, content: h.content.slice(0, 6000) })), { role: "user", content: String(text).slice(0, 6000) }];
  const actions = [];
  for (let turn = 0; turn < 14; turn++) {
    let res;
    try { res = await ai.turn({ system, messages, tools }); } catch (e) { return { reply: ai.explain ? ai.explain(e) : "Something went wrong talking to Claude.", actions }; }
    if (res.stop_reason === "refusal") return { reply: "I can't help with that request.", actions };
    const calls = res.content.filter((b) => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || !calls.length) return { reply: res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim() || "Done.", actions };
    messages.push({ role: "assistant", content: res.content });
    const results = calls.map((c) => {
      let out, bad = false;
      try {
        const { method, path, body } = c.input, url = new URL(path, "https://desk.local");
        if (!url.pathname.startsWith("/api/") || !["GET", "POST", "PATCH"].includes(method)) throw new HttpError(400, "Only GET, POST and PATCH on /api/ are available");
        if (/^\/api\/(export|seed|reset|upload|blobs|assistant|vault)/.test(url.pathname)) throw new HttpError(403, "That part is not available to the assistant");
        const r = tx((sql) => handle(sql, userOf(sql), { method, path: url.pathname.replace(/\/$/, ""), query: Object.fromEntries(url.searchParams), body: body ? JSON.parse(body) : {} }, opts));
        out = JSON.stringify(r.data).slice(0, 12000);
        if (method !== "GET") actions.push({ method, path: url.pathname });
      } catch (e) { bad = true; out = e instanceof HttpError ? `Refused (${e.status}): ${e.message}` : `Error: ${String(e.message || e).slice(0, 300)}`; }
      return { type: "tool_result", tool_use_id: c.id, content: out, ...(bad ? { is_error: true } : {}) };
    });
    messages.push({ role: "user", content: results });
  }
  return { reply: "That took more steps than I am allowed in one go. Here is where I got to: ask me to continue.", actions };
}
