/* Small shared helpers. No PDF knowledge lives here. */

let seq = 0;
export function uid(prefix) {
  seq += 1;
  return (prefix || "id") + "-" + seq.toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}

export function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

export function formatBytes(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  if (n < 1024) return n + " B";
  const units = ["kB", "MB", "GB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return (v >= 100 ? Math.round(v) : v.toFixed(1)) + " " + units[i];
}

export function baseName(name) {
  return String(name || "document").replace(/\.pdf$/i, "");
}

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () {
    URL.revokeObjectURL(url);
  }, 4000);
}

/** Hand the main thread back to the browser so progress bars actually paint. */
export function yieldToUi() {
  return new Promise(function (resolve) {
    setTimeout(resolve, 0);
  });
}

export function canvasToBlob(canvas, type, quality) {
  return new Promise(function (resolve, reject) {
    canvas.toBlob(
      function (blob) {
        if (blob) resolve(blob);
        else reject(new Error("The canvas could not be encoded."));
      },
      type,
      quality
    );
  });
}

/** "3 pages" / "1 page" — the design system wants digits, always. */
export function plural(n, one, many) {
  return n + " " + (n === 1 ? one : many);
}
