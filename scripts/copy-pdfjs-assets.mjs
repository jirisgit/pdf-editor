/* pdf.js needs two data folders to render CJK text and the 14 standard fonts.
   They are copied out of node_modules into public/ so the running app never
   fetches anything from a CDN — the whole point of this project. */
import { cp, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "pdfjs-dist");
const to = join(root, "public", "pdfjs");

await mkdir(to, { recursive: true });
for (const dir of ["cmaps", "standard_fonts"]) {
  await cp(join(from, dir), join(to, dir), { recursive: true });
}
console.log("pdf.js cmaps and standard fonts copied to public/pdfjs");
