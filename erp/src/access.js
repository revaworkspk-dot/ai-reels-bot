// Cloudflare Access sign-in check, kept apart from the Worker so it can be tested.
const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
let keyCache = { at: 0, keys: [] };

/** Verify the Cloudflare Access sign-in token (RS256, audience, issuer, expiry). Returns the email or null. */
export async function accessEmail(request, env, fetcher = fetch) {
  const team = env.ACCESS_TEAM_DOMAIN, aud = env.ACCESS_AUD, token = request.headers.get("cf-access-jwt-assertion");
  if (!team || !aud || !token) return null;
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) return null;
  let header, claims;
  try { header = JSON.parse(new TextDecoder().decode(b64url(h))); claims = JSON.parse(new TextDecoder().decode(b64url(p))); } catch { return null; }
  if (header.alg !== "RS256") return null;
  if (Date.now() - keyCache.at > 3600e3 || !keyCache.keys.some((k) => k.kid === header.kid)) {
    const r = await fetcher(`https://${team}/cdn-cgi/access/certs`);
    if (!r.ok) return null;
    keyCache = { at: Date.now(), keys: (await r.json()).keys || [] };
  }
  const jwk = keyCache.keys.find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(s), new TextEncoder().encode(`${h}.${p}`)))) return null;
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!auds.includes(aud) || claims.iss !== `https://${team}` || !(claims.exp > Date.now() / 1000)) return null;
  return claims.email || null;
}
export const _resetKeys = () => { keyCache = { at: 0, keys: [] }; };
