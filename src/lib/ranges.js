/* Page-range parsing and the split plans built on top of it. Everything the user
   types is 1-based; everything returned is a 0-based index into the working list. */

export function parseRanges(text, pageCount) {
  const raw = String(text || "").trim();
  if (!raw) return { indices: [], error: "Enter at least one page or range." };

  const indices = [];
  const seen = new Set();

  for (const part of raw.split(/[,\n]/)) {
    const token = part.trim();
    if (!token) continue;

    const match = /^(\d*)\s*-\s*(\d*)$/.exec(token);
    if (match) {
      const from = match[1] ? parseInt(match[1], 10) : 1;
      const to = match[2] ? parseInt(match[2], 10) : pageCount;
      if (!from || from > pageCount || to > pageCount || to < from) {
        return { indices: [], error: '"' + token + '" is outside 1-' + pageCount + "." };
      }
      for (let p = from; p <= to; p += 1) {
        if (!seen.has(p)) {
          seen.add(p);
          indices.push(p - 1);
        }
      }
      continue;
    }

    if (!/^\d+$/.test(token)) return { indices: [], error: '"' + token + '" is not a page number or range.' };
    const single = parseInt(token, 10);
    if (single < 1 || single > pageCount) return { indices: [], error: "Page " + single + " is outside 1-" + pageCount + "." };
    if (!seen.has(single)) {
      seen.add(single);
      indices.push(single - 1);
    }
  }

  if (!indices.length) return { indices: [], error: "Enter at least one page or range." };
  return { indices: indices, error: null };
}

export function describeIndices(indices) {
  if (!indices.length) return "none";
  const sorted = indices.slice().sort(function (a, b) {
    return a - b;
  });
  const parts = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i <= sorted.length; i += 1) {
    const n = sorted[i];
    if (n !== prev + 1) {
      parts.push(start === prev ? String(start + 1) : start + 1 + "-" + (prev + 1));
      start = n;
    }
    prev = n;
  }
  return parts.join(", ");
}

/** Build the list of output documents for a split. */
export function planSplit(mode, pages, params) {
  const total = pages.length;
  const p = params || {};

  if (mode === "every") {
    const size = Math.max(1, Math.min(total, p.size || 1));
    const out = [];
    for (let i = 0; i < total; i += size) {
      const indices = [];
      for (let k = i; k < Math.min(i + size, total); k += 1) indices.push(k);
      out.push({ indices: indices });
    }
    return { parts: out, error: null };
  }

  if (mode === "single") {
    return {
      parts: pages.map(function (_, i) {
        return { indices: [i] };
      }),
      error: null,
    };
  }

  if (mode === "at") {
    const marks = String(p.at || "")
      .split(/[,\s]+/)
      .filter(Boolean)
      .map(function (n) {
        return parseInt(n, 10);
      });
    for (const m of marks) {
      if (!m || m < 2 || m > total) return { parts: [], error: "Split points must be between 2 and " + total + "." };
    }
    const cuts = Array.from(new Set(marks)).sort(function (a, b) {
      return a - b;
    });
    const out = [];
    let start = 0;
    for (const cut of cuts.concat([total + 1])) {
      const end = Math.min(cut - 1, total);
      const indices = [];
      for (let i = start; i < end; i += 1) indices.push(i);
      if (indices.length) out.push({ indices: indices });
      start = end;
    }
    return { parts: out, error: out.length ? null : "Those split points produce no pages." };
  }

  if (mode === "ranges") {
    const groups = String(p.ranges || "")
      .split(/[\n;]/)
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
    if (!groups.length) return { parts: [], error: "Enter one range per line." };
    const out = [];
    for (const group of groups) {
      const parsed = parseRanges(group, total);
      if (parsed.error) return { parts: [], error: parsed.error };
      out.push({ indices: parsed.indices, label: group });
    }
    return { parts: out, error: null };
  }

  return { parts: [], error: "Unknown split mode." };
}
