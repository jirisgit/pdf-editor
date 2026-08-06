/* Text extraction and line reconstruction.

   pdf.js gives back positioned runs, not lines: a PDF has no idea what a
   paragraph is. Runs are bucketed by baseline and joined left to right, inserting
   a space wherever the horizontal gap is wider than a quarter of the type size. */

export function reconstructLines(items) {
  const runs = [];
  for (const item of items) {
    if (!item.str) continue;
    const t = item.transform;
    const size = Math.abs(t[3]) || Math.hypot(t[2], t[3]) || 10;
    runs.push({
      str: item.str,
      x: t[4],
      y: t[5],
      width: item.width || 0,
      size: size,
      eol: Boolean(item.hasEOL),
      font: item.fontName || "",
    });
  }

  runs.sort(function (a, b) {
    if (Math.abs(a.y - b.y) > Math.max(1, Math.min(a.size, b.size) * 0.4)) return b.y - a.y;
    return a.x - b.x;
  });

  const lines = [];
  let current = null;
  for (const run of runs) {
    if (!current || Math.abs(run.y - current.y) > Math.max(1, current.size * 0.4)) {
      current = { y: run.y, size: run.size, x: run.x, runs: [run] };
      lines.push(current);
    } else {
      current.runs.push(run);
      current.size = Math.max(current.size, run.size);
    }
  }

  return lines.map(function (line) {
    let text = "";
    let prev = null;
    for (const run of line.runs) {
      if (prev) {
        const gap = run.x - (prev.x + prev.width);
        const needsSpace = gap > prev.size * 0.25 && !/\s$/.test(text) && !/^\s/.test(run.str);
        if (needsSpace) text += " ";
      }
      text += run.str;
      prev = run;
    }
    return { y: line.y, x: line.x, size: line.size, text: text.replace(/\s+$/, "") };
  });
}

export async function pageText(pdfPage) {
  const content = await pdfPage.getTextContent();
  const lines = reconstructLines(content.items);
  return {
    lines: lines,
    text: lines
      .map(function (l) {
        return l.text;
      })
      .join("\n"),
    items: content.items,
    styles: content.styles || {},
  };
}

/** Text for a run of working pages, one entry per page. */
export async function extractText(session, pages, onProgress) {
  const out = [];
  for (let i = 0; i < pages.length; i += 1) {
    const wp = pages[i];
    if (wp.blank) {
      out.push({ pageNumber: i + 1, text: "", lines: [], items: [], styles: {} });
    } else {
      const pdfPage = await session.getPdfPage(wp.srcId, wp.index);
      const result = await pageText(pdfPage);
      out.push(Object.assign({ pageNumber: i + 1 }, result));
    }
    if (onProgress) onProgress((i + 1) / pages.length);
  }
  return out;
}

export function asPlainText(perPage, withMarkers) {
  return perPage
    .map(function (p) {
      const body = p.text || "";
      return withMarkers ? "--- page " + p.pageNumber + " ---\n" + body : body;
    })
    .join("\n\n");
}

export function asJson(perPage) {
  return JSON.stringify(
    {
      producedBy: "Folio",
      pages: perPage.map(function (p) {
        return {
          page: p.pageNumber,
          lines: p.lines.map(function (l) {
            return { text: l.text, x: round(l.x), y: round(l.y), size: round(l.size) };
          }),
          runs: p.items
            .filter(function (it) {
              return it.str;
            })
            .map(function (it) {
              return {
                text: it.str,
                x: round(it.transform[4]),
                y: round(it.transform[5]),
                width: round(it.width),
                height: round(it.height),
                font: it.fontName,
              };
            }),
        };
      }),
    },
    null,
    2
  );
}

function round(n) {
  return Math.round((n || 0) * 100) / 100;
}
