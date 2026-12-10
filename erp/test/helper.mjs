// Shared test world: an in-memory database, an owner, and helpers. No data, no network.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { migrate, handle, handlePublic, userForEmail, runAgents, makeKit, houseUser, HttpError, REGISTRY } from "../src/core.js";
import { runJobs } from "../src/jobs.js";

export function world(opts = {}) {
  const db = new DatabaseSync(":memory:"); let depth = 0;
  const sql = { all: (q, ...p) => db.prepare(q).all(...p), run: (q, ...p) => { db.prepare(q).run(...p); },
    atomic: (fn) => { const name = `sp${++depth}`; db.exec(`SAVEPOINT ${name}`); try { const r = fn(); db.exec(`RELEASE ${name}`); return r; } catch (e) { db.exec(`ROLLBACK TO ${name}`); db.exec(`RELEASE ${name}`); throw e; } finally { depth--; } } };
  migrate(sql); migrate(sql);
  const o = { test: true, vaultKey: "k".repeat(40), aiOn: true, ...opts };
  const owner = userForEmail(sql, "owner@example.com", ["owner@example.com"]);
  const raw = (user, method, path, body, query, extra) => handle(sql, user, { method, path: "/api/" + path, body, query, ...extra }, o);
  const call = (...a) => raw(...a).data;
  const refuses = (status, fn) => assert.throws(fn, (e) => e instanceof HttpError && e.status === status, `expected a ${status} refusal`);
  /** Add a person and return their user row. */
  const person = (name, extra = {}) => { call(owner, "POST", "users", { name, email: `${name.toLowerCase()}@example.com`, role: "staff", ...extra }); return userForEmail(sql, `${name.toLowerCase()}@example.com`); };
  /** Run queued AI jobs with a stand-in for Claude: answer(req, job) returns the JSON the model would give. */
  const ai = (answer) => runJobs({ tx: (fn) => fn(sql), opts: o, ai: { complete: async (req) => ({ output: await answer(req), usage: { input_tokens: 1, output_tokens: 1 } }) } });
  const agents = (only) => runAgents(sql, { only, test: true });
  const pub = (token, method, body, extra) => handlePublic(sql, token, { method, body, ...extra }, o);
  const sys = () => makeKit(sql, houseUser(sql, "ai", "Desk AI"), { ...o, system: true });
  return { sql, owner, call, raw, refuses, person, ai, agents, pub, sys, REGISTRY, opts: o };
}
export const days = (n) => new Date(Date.now() + 4 * 36e5 + n * 864e5).toISOString().slice(0, 10); // Dubai dates, like the Desk
