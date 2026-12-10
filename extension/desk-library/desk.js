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
/** A video goes straight to the Desk's video store (decision 165); its key is then added like a photo. */
export async function uploadVideo(desk, file) {
  const d = await call(desk, "library-video", { method: "POST", headers: { "content-type": file.type, "x-file-name": encodeURIComponent(file.name) }, body: file });
  return d.video_key;
}
export const addPhoto = (desk, body) => call(desk, "marketing-library", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Ready for the Desk: JPG, PNG or WebP under 15 MB. GIF, SVG, AVIF and others become PNG; big photos are shrunk to
 *  3,000 pixels (JPEG), like the Desk's own upload. Needs a page (the send window), not the background worker. */
export async function prepare(file, max = 3000) {
  const ok = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
  if (ok && file.size < 900_000) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("This image could not be opened")); i.src = url; });
    let w = img.naturalWidth || 2000, h = img.naturalHeight || 2000;
    if (file.type === "image/svg+xml" && Math.max(w, h) < 2000) { const k = 2000 / Math.max(w, h); w *= k; h *= k; } // a drawing (logo) is drawn large
    const k = Math.min(1, max / Math.max(w, h));
    if (ok && k === 1 && file.size < 14_000_000) return file;
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(w * k), height: Math.round(h * k) });
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const png = !ok || file.type === "image/png"; // keep see-through backgrounds (logos)
    const blob = await new Promise((res) => c.toBlob(res, png ? "image/png" : "image/jpeg", 0.88));
    return new File([blob], file.name.replace(/\.\w+$/, "") + (png ? ".png" : ".jpg"), { type: png ? "image/png" : "image/jpeg" });
  } finally { URL.revokeObjectURL(url); }
}
