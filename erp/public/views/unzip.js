// Opens a zip file in the browser (stored or deflated entries; no library): returns its PDFs and pictures as File objects.
const TYPES = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic" };
export const MAX_ZIP_FILES = 300;

export async function unzip(file) {
  const buf = new Uint8Array(await file.arrayBuffer()), dv = new DataView(buf.buffer);
  let eocd = -1; // end of central directory record, searched from the end (a comment can follow it)
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("This is not a zip file, or it is damaged");
  const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw new Error("This zip is too large to open here (ZIP64): zip fewer files at a time");
  const files = [], skipped = [], dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("This zip file is damaged");
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true), path = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    const name = path.split("/").pop(), ext = (name.split(".").pop() || "").toLowerCase();
    if (!name || path.endsWith("/") || path.startsWith("__MACOSX/") || name.startsWith(".")) continue;
    if (!TYPES[ext] || (method !== 0 && method !== 8) || files.length >= MAX_ZIP_FILES) { skipped.push(path); continue; }
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true), raw = buf.subarray(start, start + size);
    const bytes = method === 0 ? raw : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    files.push(new File([bytes], name, { type: TYPES[ext] }));
  }
  return { files, skipped };
}
