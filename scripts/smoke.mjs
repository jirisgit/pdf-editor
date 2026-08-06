/* End-to-end smoke run: drives the real app in a real browser against
   fixtures/sample.pdf and writes screenshots to scratch/.

   Usage: node scripts/smoke.mjs [url]
   Requires the dev server to be running. */
import { chromium } from "playwright-core";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const url = process.argv[2] || "http://localhost:5173/";
const shots = join(root, "scratch");
await mkdir(shots, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

const errors = [];
page.on("console", function (msg) {
  if (msg.type() === "error") errors.push(msg.text());
});
page.on("pageerror", function (err) {
  errors.push("pageerror: " + err.message);
});
page.on("response", function (res) {
  if (res.status() >= 400) errors.push("HTTP " + res.status() + " " + res.url());
});

const downloads = [];
page.on("download", async function (d) {
  const target = join(shots, d.suggestedFilename());
  await d.saveAs(target);
  downloads.push(target);
});

async function shot(name) {
  await page.screenshot({ path: join(shots, name + ".png"), fullPage: false });
  console.log("  shot:", name);
}

function step(name) {
  console.log("\n== " + name);
}

await page.goto(url, { waitUntil: "domcontentloaded" });
await page.waitForSelector("text=Drop a PDF here", { timeout: 30000 });

step("open the fixture");
await page.setInputFiles('input[type="file"]', join(root, "fixtures", "sample.pdf"));
await page.waitForSelector(".page-shell canvas", { timeout: 30000 });
await page.waitForTimeout(1500);
await shot("01-viewer");

step("text layer and search");
const spans = await page.locator(".textLayer span").count();
console.log("  text spans on screen:", spans);
await page.getByPlaceholder("Find in document").fill("reconstruct");
await page.waitForTimeout(2500);
const badge = await page.locator(".bp-badge").first().textContent();
console.log("  find badge:", badge);
await shot("02-search");
await page.getByPlaceholder("Find in document").fill("");

step("pages view: rotate and reorder");
await page.getByRole("button", { name: "Pages", exact: true }).click();
await page.waitForSelector(".thumb", { timeout: 20000 });
await page.waitForTimeout(2000);
await page.locator(".thumb .asset__pick .bp-cb-box").first().click();
await page.getByRole("button", { name: "Rotate right" }).click();
await page.waitForTimeout(1200);
console.log("  selection badge:", await page.locator(".bp-badge").first().innerText());
await shot("03-pages");

/* delete the last page with the tile control, then put it back */
const before = await page.locator(".thumb").count();
await page.locator(".thumb").last().hover();
await page.locator(".thumb__delete").last().click();
await page.waitForTimeout(900);
console.log("  pages after tile delete:", await page.locator(".thumb").count(), "of", before);
await page.getByRole("button", { name: "Undo" }).click();
await page.waitForTimeout(900);
console.log("  pages after undo:", await page.locator(".thumb").count());

step("edit view: draw a box and type");
await page.getByRole("button", { name: "Edit", exact: true }).click();
await page.waitForSelector(".edit-layer", { timeout: 20000 });
await page.waitForTimeout(1500);
await page.getByRole("button", { name: "Box", exact: true }).click();
const layer = page.locator(".edit-layer");
const box = await layer.boundingBox();
await page.mouse.move(box.x + 80, box.y + 120);
await page.mouse.down();
await page.mouse.move(box.x + 260, box.y + 220, { steps: 12 });
await page.mouse.up();
await page.getByRole("button", { name: "Highlight", exact: true }).click();
await page.mouse.move(box.x + 300, box.y + 60);
await page.mouse.down();
await page.mouse.move(box.x + 470, box.y + 96, { steps: 10 });
await page.mouse.up();

await page.getByRole("button", { name: "Pen", exact: true }).click();
await page.mouse.move(box.x + 120, box.y + 380);
await page.mouse.down();
for (let i = 0; i < 24; i += 1) {
  await page.mouse.move(box.x + 120 + i * 8, box.y + 380 + Math.sin(i / 2) * 26);
}
await page.mouse.up();

await page.getByRole("button", { name: "Text", exact: true }).click();
await page.mouse.click(box.x + 90, box.y + 300);
await page.waitForSelector(".edit-text", { timeout: 10000 });
await page.keyboard.type("Drawn by the smoke test");
await page.mouse.click(box.x + 420, box.y + 40);
await page.waitForTimeout(800);
console.log("  annotations on page:", await page.locator(".bp-badge", { hasText: "on this page" }).innerText());
await shot("04-edit");

step("redact and burn it in");
await page.getByRole("button", { name: "Redact", exact: true }).click();
await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.62);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.7, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(400);
await page.getByRole("button", { name: /Apply redactions/ }).click();
await page.waitForSelector(".bp-dialog");
await page.getByRole("button", { name: "Apply and flatten" }).click();
await page.waitForTimeout(6000);
console.log("  page flattened, annotations left:", await page.locator(".bp-badge", { hasText: "on this page" }).innerText());
await shot("04b-redacted");

step("save the edited document");
await page.getByRole("button", { name: "Save PDF" }).click();
await page.waitForSelector(".bp-dialog", { timeout: 10000 });
await page.locator(".bp-dialog").getByRole("button", { name: "Save" }).click();
await page.waitForTimeout(3000);
await shot("05-saved");

step("round trip: reopen what was just written");
await page.getByRole("button", { name: "Close document" }).click();
await page.waitForSelector("text=Drop a PDF here", { timeout: 10000 });
await page.setInputFiles('input[type="file"]', join(shots, "sample-edited.pdf"));
await page.waitForSelector(".page-shell canvas", { timeout: 30000 });
await page.waitForTimeout(2500);
await shot("05b-roundtrip");

step("decompose: text, images, vectors");
await page.getByRole("button", { name: "Decompose", exact: true }).click();
await page.waitForTimeout(600);
await page.getByRole("button", { name: "Extract text" }).click();
await page.waitForTimeout(2500);
await shot("06-text");
const extracted = await page.locator("pre.pre").first().textContent();
console.log("  extracted text starts:", JSON.stringify((extracted || "").slice(0, 90)));

await page.getByRole("tab", { name: "Images" }).click();
await page.getByRole("button", { name: "Extract images" }).click();
await page.waitForTimeout(3000);
const imageCards = await page.locator(".asset").count();
console.log("  images found:", imageCards);
await page.locator(".asset").first().click();
await page.waitForTimeout(300);
console.log("  after picking one:", await page.locator(".bp-badge", { hasText: "selected" }).innerText());
await page.getByRole("button", { name: "Download selected" }).click();
await page.waitForTimeout(1500);
await shot("07-images");

await page.getByRole("tab", { name: "Vectors" }).click();
await page.getByLabel("Pages").fill("1-3");
await page.getByRole("button", { name: "Extract SVG" }).click();
await page.waitForTimeout(4000);
const svgCards = await page.locator(".asset svg").count();
console.log("  svg pages rendered:", svgCards);
await page.getByRole("button", { name: "Select all" }).click();
await page.waitForTimeout(300);
console.log("  vector selection:", await page.locator(".bp-badge", { hasText: "selected" }).innerText());
await page.getByRole("button", { name: /Download \d+ as zip/ }).click();
await page.waitForTimeout(1500);
await shot("08-vectors");

await page.getByRole("tab", { name: "Fonts and metadata" }).click();
await page.waitForTimeout(600);
await page.getByRole("button", { name: "Scan" }).click();
await page.waitForTimeout(6000);
const faces = await page.locator(".bp-table tbody tr").count();
const embedded = await page.getByRole("button", { name: /^\.(ttf|otf|woff2?|ttc|pfb)$/ }).count();
console.log("  faces listed:", faces, "with a downloadable file:", embedded);
if (embedded) {
  await page.getByRole("button", { name: "Select all embedded" }).click();
  await page.getByRole("button", { name: /Download/ }).first().click();
  await page.waitForTimeout(1500);
}
await shot("09-info");

step("split");
await page.getByRole("button", { name: "Split", exact: true }).click();
await page.waitForTimeout(600);
await page.getByRole("button", { name: /Create \d+ files/ }).click();
await page.waitForTimeout(4000);
await shot("10-split");

step("compress");
await page.getByRole("button", { name: "Compress", exact: true }).click();
await page.waitForTimeout(600);
await page.getByRole("button", { name: "Analyse" }).click();
await page.waitForTimeout(4000);
await shot("11-analysis");
await page.getByRole("button", { name: "Compress", exact: true }).last().click();
await page.waitForTimeout(8000);
await shot("12-compressed");
const resultText = await page.locator(".bp-card", { hasText: "Result" }).first().innerText();
console.log("  result card:\n   " + resultText.replace(/\n/g, "\n   "));

step("the rasterised file still finds its text");
await page.locator(".bp-card", { hasText: "Result" }).getByRole("button", { name: "Download" }).click();
await page.waitForTimeout(2500);
await page.getByRole("button", { name: "Close document" }).click();
await page.waitForSelector("text=Drop a PDF here", { timeout: 10000 });
await page.setInputFiles('input[type="file"]', join(shots, "sample-edited-compressed.pdf"));
await page.waitForSelector(".page-shell canvas", { timeout: 30000 });
await page.waitForTimeout(2000);
/* page 1 was flattened by the redaction step, so search for text on page 2 */
await page.getByPlaceholder("Find in document").fill("Placed at");
await page.waitForTimeout(3000);
const rasterBadge = await page.locator(".bp-badge").first().textContent();
console.log("  matches in the rasterised file:", rasterBadge);
await shot("12b-raster-search");

step("dark theme");
await page.getByRole("button", { name: /Switch to (dark|light) theme/ }).click();
await page.waitForTimeout(500);
await page.getByRole("button", { name: "View", exact: true }).click();
await page.waitForTimeout(2000);
await shot("13-dark");

await writeFile(join(shots, "console.log"), errors.join("\n") || "(no console errors)");
console.log("\n== console errors: " + (errors.length || "none"));
for (const e of errors.slice(0, 20)) console.log("   " + e);
console.log("== downloads: " + (downloads.length ? downloads.join(", ") : "none"));

await browser.close();
