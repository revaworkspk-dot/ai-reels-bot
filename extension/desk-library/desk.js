// Talks to the Desk with the person's own Desk sign-in (Cloudflare Access cookie in this Chrome). Never stores a password or key.
export class NotSignedIn extends Error {}

async function call(desk, path, init = {}) {
  let r;
  try { r = await fetch(desk + "/api/" + path, { credentials: "include", redirect: "manual", ...init }); }
  catch { throw new NotSignedIn("Could not reach the Desk. Open it and sign in, then try again."); }
  if (r.type === "opaqueredirect" || r.status === 401 || r.status === 403 && !(r.headers.get("content-type") || "").includes("json")) throw new NotSignedIn("Open the Desk and sign in, then try again.");
  const d = await r.json().catch(() => ({ error: "The Desk sent something unreadable." }));
  if (!r.ok) throw new Error(d.error || `The Desk answered ${r.status}`);
  return d;
}
export const me = (desk) => call(desk, "me");
export async function uploadFile(desk, file) {
  const d = await call(desk, "upload", { method: "POST", headers: { "content-type": file.type || "application/octet-stream", "x-file-name": encodeURIComponent(file.name) }, body: file });
  return d.blob;
}
export const addPhoto = (desk, body) => call(desk, "marketing-library", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Same as the Desk's own upload: big photos are shrunk to 3,000 pixels (JPEG) before sending; files stay under the 15 MB limit. */
export async function shrink(file, max = 3000) {
  if (!file.type.startsWith("image/") || file.size < 900_000) return file;
  try {
    const img = await createImageBitmap(file), k = Math.min(1, max / Math.max(img.width, img.height));
    if (k === 1 && file.size < 14_000_000) return file;
    const c = new OffscreenCanvas(Math.round(img.width * k), Math.round(img.height * k));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.88 });
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch { return file; }
}
