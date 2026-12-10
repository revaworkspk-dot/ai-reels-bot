// The Worker's front door (src/worker.js): what it accepts before anyone is signed in.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./stubs/hooks.mjs", import.meta.url); // cloudflare:workers and cloudflare:email

test("a Delete button's request (no body) is not refused as 'Send JSON'", async (t) => {
  let worker;
  try { worker = (await import("../src/worker.js")).default; } catch (e) { t.skip(`worker needs the Cloudflare runtime here (${e.code || e.message})`); return; }
  const env = { ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com", ACCESS_AUD: "aud" }, ctx = { waitUntil() {} };
  const del = await worker.fetch(new Request("https://desk.example/api/marketing-library/3", { method: "DELETE" }), env, ctx);
  assert.equal(del.status, 401, "reaches the sign-in check (was 415 Send JSON)");
  const post = await worker.fetch(new Request("https://desk.example/api/marketing-library", { method: "POST", body: "x" }), env, ctx);
  assert.equal(post.status, 415, "other writes still need JSON");
});
