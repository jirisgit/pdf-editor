/* Zip packing for bulk downloads. PDFs and JPEGs are already compressed, so they
   go in stored; text, JSON and SVG deflate well and are worth the cycles. */
import { zipSync, strToU8 } from "fflate";

function levelFor(name) {
  return /\.(pdf|jpg|jpeg|png|zip)$/i.test(name) ? 0 : 6;
}

/**
 * @param {Array<{name: string, data: Uint8Array|string}>} entries
 * @returns {Blob}
 */
export function makeZip(entries) {
  const files = {};
  const used = new Set();

  for (const entry of entries) {
    let name = entry.name;
    let n = 2;
    while (used.has(name)) {
      name = entry.name.replace(/(\.[^.]+)?$/, "-" + n + "$1");
      n += 1;
    }
    used.add(name);
    const data = typeof entry.data === "string" ? strToU8(entry.data) : entry.data;
    files[name] = [data, { level: levelFor(name) }];
  }

  const packed = zipSync(files, { level: 6 });
  return new Blob([packed], { type: "application/zip" });
}

export function safeName(name) {
  return String(name)
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}
