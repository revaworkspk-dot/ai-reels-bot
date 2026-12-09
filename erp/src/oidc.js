// GitHub Actions identity tokens (OIDC), used by the reels bot to report to the Desk (/hooks/reels) without a shared secret.
// A token is accepted only when GitHub signed it (RS256, key from GitHub's published key set), it is unexpired, it was issued
// for this Desk's own host name (audience) and to the one repository the Desk trusts (env GITHUB_REPO).
const ISSUER = "https://token.actions.githubusercontent.com";
const JWKS_URL = ISSUER + "/.well-known/jwks";
let cache = { at: 0, keys: [] };

const b64 = (s) => { const t = s.replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(t + "=".repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0)); };
const part = (s) => JSON.parse(new TextDecoder().decode(b64(s)));

async function keys(fetchJwks, kid) {
  if (!cache.keys.some((k) => k.kid === kid) || Date.now() - cache.at > 3600e3) {
    const r = await fetchJwks(JWKS_URL);
    if (!r.ok) throw new Error("GitHub's key set could not be read");
    cache = { at: Date.now(), keys: (await r.json()).keys || [] };
  }
  return cache.keys;
}

/** Returns the token's claims, or throws. opts: { audience, repository, fetchJwks?, now? (seconds) } */
export async function verifyGithubToken(token, { audience, repository, fetchJwks = (u) => fetch(u), now = Math.floor(Date.now() / 1000) }) {
  const bits = String(token || "").split(".");
  if (bits.length !== 3) throw new Error("not a token");
  const head = part(bits[0]), claims = part(bits[1]);
  if (head.alg !== "RS256") throw new Error("wrong algorithm");
  const jwk = (await keys(fetchJwks, head.kid)).find((k) => k.kid === head.kid);
  if (!jwk) throw new Error("unknown signing key");
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64(bits[2]), new TextEncoder().encode(bits[0] + "." + bits[1]));
  if (!ok) throw new Error("bad signature");
  if (claims.iss !== ISSUER) throw new Error("wrong issuer");
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience || !aud.includes(audience)) throw new Error("wrong audience");
  if (!repository || claims.repository !== repository) throw new Error("wrong repository");
  if (!(claims.exp > now - 60) || (claims.nbf && claims.nbf > now + 60)) throw new Error("expired");
  return claims;
}
export const _resetKeys = () => { cache = { at: 0, keys: [] }; }; // tests
