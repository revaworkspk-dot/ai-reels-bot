// Reads an Excel workbook (.xlsx) without a library: the zip is opened with node:zlib (Workers run with nodejs_compat), then each
// sheet's cells are read from its XML. Values only (the numbers Excel last worked out for formulas); no styles. Old .xls is not read.
import { inflateRawSync } from "node:zlib";

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MAX_ROWS = 2000, MAX_COLS = 40;

function unzip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Map(), dec = new TextDecoder();
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("This is not an Excel (.xlsx) file, or it is damaged");
  let p = dv.getUint32(eocd + 16, true), total = 0;
  for (let n = dv.getUint16(eocd + 10, true); n > 0; n--) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("This Excel file is damaged");
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), full = dv.getUint32(p + 24, true), nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true), name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!/^xl\/(workbook\.xml|sharedStrings\.xml|worksheets\/sheet\d+\.xml|_rels\/workbook\.xml\.rels)$/.test(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true), data = b.subarray(start, start + size);
    if (full > 60_000_000) throw new Error("This Excel file is too large to read");
    // the size a zip says is not trusted: inflating stops at the limit, so a tiny file that unpacks to gigabytes is refused, not read
    let raw; try { raw = method === 8 ? inflateRawSync(data, { maxOutputLength: 60_000_000 }) : data; } catch (e) { if (/maxOutputLength|buffer/i.test(String(e?.message || e)) || e?.code === "ERR_BUFFER_TOO_LARGE") throw new Error("This Excel file is too large to read"); throw e; }
    if ((total += raw.length) > 120_000_000) throw new Error("This Excel file is too large to read");
    out.set(name, dec.decode(raw));
  }
  return out;
}
const unxml = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, "&");
const texts = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join("");
const col = (ref) => [...ref.replace(/\d+/g, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** { sheets: [{ name, rows: [[value, ...], ...] }] }: numbers stay numbers, empty rows are left out. */
export function readXlsx(bytes) {
  const files = unzip(bytes), shared = [...(files.get("xl/sharedStrings.xml") || "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const rels = new Map([...(files.get("xl/_rels/workbook.xml.rels") || "").matchAll(/<Relationship\b[^>]*>/g)].map((m) => [(/Id="([^"]+)"/.exec(m[0]) || [])[1], (/Target="([^"]+)"/.exec(m[0]) || [])[1]]));
  const sheets = [];
  [...(files.get("xl/workbook.xml") || "").matchAll(/<sheet\b[^>]*>/g)].forEach((m, i) => {
    const name = unxml((/name="([^"]*)"/.exec(m[0]) || [])[1] || `Sheet${i + 1}`), rid = (/r:id="([^"]+)"/.exec(m[0]) || [])[1];
    const target = String(rels.get(rid) || `worksheets/sheet${i + 1}.xml`).replace(/^\/?xl\//, "").replace(/^\//, ""), xml = files.get(`xl/${target}`);
    if (!xml) return;
    const rows = [];
    for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      if (rows.length >= MAX_ROWS) break;
      const row = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1], ref = (/r="([A-Z]+)\d+"/.exec(attrs) || [])[1], t = (/t="([^"]+)"/.exec(attrs) || [])[1], body = c[2] || "";
        const v = (/<v>([\s\S]*?)<\/v>/.exec(body) || [])[1];
        let val = t === "s" ? shared[+v] : t === "inlineStr" ? texts(body) : t === "str" || t === "e" ? (v != null ? unxml(v) : null) : t === "b" ? v === "1" : v != null && v !== "" ? Number(v) : null;
        if (typeof val === "number" && !Number.isFinite(val)) val = null;
        const at = ref ? col(ref) : row.length;
        if (at < MAX_COLS && val !== null && val !== "") row[at] = val;
      }
      if (row.some((x) => x !== undefined)) rows.push(Array.from(row, (x) => (x === undefined ? null : x)));
    }
    sheets.push({ name, rows });
  });
  if (!sheets.length) throw new Error("No sheets were found in this Excel file");
  return { sheets };
}

/** The workbook as plain text for the AI: one block per sheet, cells separated by " | ", long numbers kept to 2 decimals. */
export function xlsxText(bytes, name = "workbook") {
  const { sheets } = readXlsx(bytes), num = (v) => (typeof v === "number" && !Number.isInteger(v) ? v.toFixed(2) : v);
  return `Excel file "${name}" (${sheets.length} sheet${sheets.length === 1 ? "" : "s"}):\n` + sheets.map((s) => `\n=== Sheet: ${s.name} ===\n` +
    s.rows.map((r) => r.map((v) => (v == null ? "" : String(num(v)))).join(" | ").replace(/( \| )+$/, "")).join("\n")).join("\n");
}
