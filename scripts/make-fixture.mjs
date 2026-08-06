/* Builds fixtures/sample.pdf — a document with the four things this app has to
   get right: live text, vector paths, a raster image, and a rotated page. */
import { writeFile, mkdir } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n += 1) {
    c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const byte of buf) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** A checkerboard PNG so downsampling is obvious by eye. */
function makePng(size) {
  const raw = [];
  for (let y = 0; y < size; y += 1) {
    raw.push(0);
    for (let x = 0; x < size; x += 1) {
      const on = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0;
      raw.push(on ? 220 : 40, on ? 80 : 120, on ? 60 : 200);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.from(raw))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const doc = await PDFDocument.create();
doc.setTitle("Folio sample");
doc.setAuthor("Folio fixtures");
doc.setSubject("Text, vectors, an image and a rotated page");
const helv = await doc.embedFont(StandardFonts.Helvetica);
const bold = await doc.embedFont(StandardFonts.HelveticaBold);

/* page 1 — text and vectors */
const p1 = doc.addPage([595.28, 841.89]);
p1.drawText("Folio sample document", { x: 56, y: 760, size: 24, font: bold, color: rgb(0.08, 0.09, 0.12) });
p1.drawText("Page one carries live text and vector artwork.", { x: 56, y: 730, size: 12, font: helv, color: rgb(0.3, 0.32, 0.38) });
const body =
  "This paragraph exists so that text extraction has something to reconstruct. It runs across several lines, which means the extractor has to bucket runs by baseline and put the spaces back in the right places.";
body.match(/.{1,78}(\s|$)/g).forEach(function (line, i) {
  p1.drawText(line.trim(), { x: 56, y: 690 - i * 16, size: 11, font: helv, color: rgb(0.1, 0.1, 0.14) });
});
p1.drawRectangle({ x: 56, y: 460, width: 200, height: 120, color: rgb(0.85, 0.92, 0.98), borderColor: rgb(0.2, 0.45, 0.7), borderWidth: 2 });
p1.drawEllipse({ x: 400, y: 520, xScale: 90, yScale: 60, color: rgb(0.98, 0.86, 0.6), borderColor: rgb(0.8, 0.5, 0.1), borderWidth: 3 });
p1.drawSvgPath("M 0 0 C 60 -80 140 -80 200 0 S 340 80 400 0", {
  x: 60,
  y: 380,
  borderColor: rgb(0.75, 0.2, 0.35),
  borderWidth: 4,
});
p1.drawLine({ start: { x: 56, y: 300 }, end: { x: 540, y: 300 }, thickness: 1, color: rgb(0.6, 0.62, 0.68) });

/* page 2 — a raster image, landscape */
const png = await doc.embedPng(makePng(256));
const p2 = doc.addPage([841.89, 595.28]);
p2.drawText("Page two: one embedded 256 px image", { x: 48, y: 540, size: 14, font: bold });
p2.drawImage(png, { x: 48, y: 120, width: 380, height: 380 });
p2.drawText("Placed at 380 pt wide, so it sits at roughly 48 DPI.", { x: 460, y: 300, size: 11, font: helv });

/* page 3 — rotated, to exercise the coordinate mapping */
const p3 = doc.addPage([595.28, 841.89]);
p3.setRotation(degrees(90));
p3.drawText("Page three is stored portrait and displayed rotated 90 degrees.", { x: 56, y: 700, size: 13, font: helv });
p3.drawRectangle({ x: 56, y: 100, width: 120, height: 60, color: rgb(0.2, 0.7, 0.5) });

/* page 4 — a genuinely embedded font, so the font extractor has something to
   hand back. Needs the network; skipped with a note when there is none, and the
   other three pages still exercise everything else. */
try {
  const url = "https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/roboto/" + encodeURIComponent("Roboto[wdth,wght].ttf");
  const ttf = new Uint8Array(await (await fetch(url)).arrayBuffer());
  const { default: fontkit } = await import("@pdf-lib/fontkit");
  doc.registerFontkit(fontkit);
  const roboto = await doc.embedFont(ttf, { subset: true });
  const p4 = doc.addPage([595.28, 841.89]);
  p4.drawText("Page four sets text in an embedded font.", { x: 56, y: 740, size: 16, font: roboto });
  p4.drawText("Roboto, subset — příliš žluťoučký kůň úpěl ďábelské ódy.", { x: 56, y: 700, size: 13, font: roboto });
  console.log("embedded Roboto on page 4");
} catch (err) {
  console.log("skipped the embedded-font page:", err.message);
}

await mkdir(join(root, "fixtures"), { recursive: true });
const bytes = await doc.save();
await writeFile(join(root, "fixtures", "sample.pdf"), bytes);
console.log("fixtures/sample.pdf written:", bytes.length, "bytes");

/* A second, obviously different file — for testing Open (replace) against
   Merge (append), and for merge order. */
const second = await PDFDocument.create();
second.setTitle("Folio second sample");
const helv2 = await second.embedFont(StandardFonts.Helvetica);
const bold2 = await second.embedFont(StandardFonts.HelveticaBold);
for (let i = 0; i < 2; i += 1) {
  const p = second.addPage([612, 792]);
  p.drawRectangle({ x: 0, y: 692, width: 612, height: 100, color: rgb(0.11, 0.13, 0.18) });
  p.drawText("Second document", { x: 48, y: 726, size: 22, font: bold2, color: rgb(1, 1, 1) });
  p.drawText("Sheet " + (i + 1) + " of 2. Letter size, so it is easy to tell apart.", { x: 48, y: 640, size: 12, font: helv2 });
}
const secondBytes = await second.save();
await writeFile(join(root, "fixtures", "second.pdf"), secondBytes);
console.log("fixtures/second.pdf written:", secondBytes.length, "bytes");
