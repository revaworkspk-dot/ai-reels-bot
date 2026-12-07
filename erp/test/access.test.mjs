import { test } from "node:test";
import assert from "node:assert/strict";
import { accessEmail, _resetKeys } from "../src/access.js";

const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
async function setup() {
  _resetKeys();
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" };
  const env = { ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud-1" };
  const fetcher = async () => ({ ok: true, json: async () => ({ keys: [jwk] }) });
  const token = async (claims, key = pair.privateKey, header = { alg: "RS256", kid: "k1" }) => {
    const head = `${enc(header)}.${enc(claims)}`;
    return `${head}.${Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(head))).toString("base64url")}`;
  };
  const check = async (t, e = env) => accessEmail({ headers: new Headers(t ? { "cf-access-jwt-assertion": t } : {}) }, e, fetcher);
  const good = { email: "a@example.com", aud: ["aud-1"], iss: "https://team.example", exp: Math.floor(Date.now() / 1000) + 600 };
  return { pair, token, check, good };
}

test("a valid sign-in token gives the email", async () => {
  const { token, check, good } = await setup();
  assert.equal(await check(await token(good)), "a@example.com");
});

test("wrong audience, issuer, expiry, signature, algorithm or no settings are refused", async () => {
  const { token, check, good } = await setup();
  assert.equal(await check(null), null);
  assert.equal(await check("not.a.token"), null);
  assert.equal(await check(await token({ ...good, aud: ["other"] })), null);
  assert.equal(await check(await token({ ...good, iss: "https://evil.example" })), null);
  assert.equal(await check(await token({ ...good, exp: 1 })), null);
  const other = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  assert.equal(await check(await token(good, other.privateKey)), null);
  assert.equal(await check(`${enc({ alg: "none", kid: "k1" })}.${enc(good)}.x`), null);
  assert.equal(await check(await token(good), {}), null);
});
