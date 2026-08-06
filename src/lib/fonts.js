/* Typefaces for the text tool.

   Two families of family. The base-14 faces are built into every PDF reader and
   need nothing from the network — they are the default and the fallback. The
   Google faces are fetched on demand: the CSS from fonts.googleapis.com so the
   picker can render each name in its own face, and the TTF from the google/fonts
   mirror on jsDelivr so the glyphs can be embedded (subset) in the saved file.

   This is the only part of Folio that talks to the network, it only does so once
   you choose one of those faces, and the UI says so. Every file path below was
   checked against the mirror rather than guessed. */

export const STANDARD = [
  { id: "helvetica", name: "Helvetica", css: '"Helvetica Neue", Helvetica, Arial, sans-serif', category: "standard" },
  { id: "times", name: "Times", css: '"Times New Roman", Times, serif', category: "standard" },
  { id: "courier", name: "Courier", css: '"Courier New", Courier, monospace', category: "standard" },
];

/* name, category, path within github.com/google/fonts */
const GOOGLE_RAW = [
  ["Roboto", "sans", "ofl/roboto/Roboto[wdth,wght].ttf"],
  ["Open Sans", "sans", "ofl/opensans/OpenSans[wdth,wght].ttf"],
  ["Lato", "sans", "ofl/lato/Lato-Regular.ttf"],
  ["Montserrat", "sans", "ofl/montserrat/Montserrat[wght].ttf"],
  ["Poppins", "sans", "ofl/poppins/Poppins-Regular.ttf"],
  ["Inter", "sans", "ofl/inter/Inter[opsz,wght].ttf"],
  ["Raleway", "sans", "ofl/raleway/Raleway[wght].ttf"],
  ["Nunito", "sans", "ofl/nunito/Nunito[wght].ttf"],
  ["Work Sans", "sans", "ofl/worksans/WorkSans[wght].ttf"],
  ["Rubik", "sans", "ofl/rubik/Rubik[wght].ttf"],
  ["Oswald", "sans", "ofl/oswald/Oswald[wght].ttf"],
  ["Barlow", "sans", "ofl/barlow/Barlow-Regular.ttf"],
  ["Manrope", "sans", "ofl/manrope/Manrope[wght].ttf"],
  ["DM Sans", "sans", "ofl/dmsans/DMSans[opsz,wght].ttf"],
  ["Figtree", "sans", "ofl/figtree/Figtree[wght].ttf"],
  ["Karla", "sans", "ofl/karla/Karla[wght].ttf"],
  ["Source Sans 3", "sans", "ofl/sourcesans3/SourceSans3[wght].ttf"],
  ["Noto Sans", "sans", "ofl/notosans/NotoSans[wdth,wght].ttf"],
  ["Quicksand", "sans", "ofl/quicksand/Quicksand[wght].ttf"],
  ["Josefin Sans", "sans", "ofl/josefinsans/JosefinSans[wght].ttf"],

  ["Merriweather", "serif", "ofl/merriweather/Merriweather[opsz,wdth,wght].ttf"],
  ["Playfair Display", "serif", "ofl/playfairdisplay/PlayfairDisplay[wght].ttf"],
  ["Lora", "serif", "ofl/lora/Lora[wght].ttf"],
  ["Libre Baskerville", "serif", "ofl/librebaskerville/LibreBaskerville[wght].ttf"],
  ["Bitter", "serif", "ofl/bitter/Bitter[wght].ttf"],
  ["EB Garamond", "serif", "ofl/ebgaramond/EBGaramond[wght].ttf"],
  ["Cormorant Garamond", "serif", "ofl/cormorantgaramond/CormorantGaramond[wght].ttf"],
  ["Crimson Text", "serif", "ofl/crimsontext/CrimsonText-Regular.ttf"],
  ["Noto Serif", "serif", "ofl/notoserif/NotoSerif[wdth,wght].ttf"],

  ["Roboto Mono", "mono", "ofl/robotomono/RobotoMono[wght].ttf"],
  ["JetBrains Mono", "mono", "ofl/jetbrainsmono/JetBrainsMono[wght].ttf"],
  ["Fira Code", "mono", "ofl/firacode/FiraCode[wght].ttf"],
  ["IBM Plex Mono", "mono", "ofl/ibmplexmono/IBMPlexMono-Regular.ttf"],
  ["Space Mono", "mono", "ofl/spacemono/SpaceMono-Regular.ttf"],
  ["Source Code Pro", "mono", "ofl/sourcecodepro/SourceCodePro[wght].ttf"],

  ["Bebas Neue", "display", "ofl/bebasneue/BebasNeue-Regular.ttf"],
  ["Anton", "display", "ofl/anton/Anton-Regular.ttf"],
  ["Archivo Black", "display", "ofl/archivoblack/ArchivoBlack-Regular.ttf"],
  ["Lobster", "display", "ofl/lobster/Lobster-Regular.ttf"],
  ["Righteous", "display", "ofl/righteous/Righteous-Regular.ttf"],
  ["Caveat", "hand", "ofl/caveat/Caveat[wght].ttf"],
  ["Pacifico", "hand", "ofl/pacifico/Pacifico-Regular.ttf"],
  ["Dancing Script", "hand", "ofl/dancingscript/DancingScript[wght].ttf"],
];

const MIRROR = "https://cdn.jsdelivr.net/gh/google/fonts@main/";

export const GOOGLE = GOOGLE_RAW.map(function (row) {
  const fallback = row[1] === "serif" ? "serif" : row[1] === "mono" ? "monospace" : row[1] === "hand" ? "cursive" : "sans-serif";
  return {
    id: "google:" + row[0].toLowerCase().replace(/\s+/g, "-"),
    name: row[0],
    category: row[1],
    file: row[2],
    css: '"' + row[0] + '", ' + fallback,
    url:
      MIRROR +
      row[2]
        .split("/")
        .map(encodeURIComponent)
        .join("/"),
  };
});

export const CATEGORY_LABELS = {
  standard: "Built into every reader",
  sans: "Sans serif",
  serif: "Serif",
  mono: "Monospace",
  display: "Display",
  hand: "Handwriting",
};

const BY_ID = new Map();
for (const f of STANDARD) BY_ID.set(f.id, f);
for (const f of GOOGLE) BY_ID.set(f.id, f);

export function fontById(id) {
  return BY_ID.get(id) || STANDARD[0];
}

export function isGoogle(id) {
  return typeof id === "string" && id.indexOf("google:") === 0;
}

export function familyCss(id) {
  return fontById(id).css;
}

export function fontName(id) {
  return fontById(id).name;
}

/* ── preview stylesheets ─────────────────────────────────────────────── */

const previewed = new Set();

/** Inject the Google Fonts stylesheet for one family, once. Called as rows come
 *  into view in the picker, so opening it does not pull forty stylesheets. */
export function loadPreview(id) {
  if (!isGoogle(id) || previewed.has(id)) return;
  previewed.add(id);
  const font = fontById(id);
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(font.name).replace(/%20/g, "+") + ":wght@400&display=swap";
  link.dataset.folioFont = id;
  document.head.appendChild(link);
}

export function previewLoaded(id) {
  return previewed.has(id);
}

/* ── the actual font bytes, for embedding ────────────────────────────── */

const bytesCache = new Map();

/** Fetch (and remember) the TTF for a Google family. Rejects when offline. */
export function fontBytes(id) {
  if (!isGoogle(id)) return Promise.reject(new Error("That is a built-in face; it does not need embedding."));
  const hit = bytesCache.get(id);
  if (hit) return hit;

  const font = fontById(id);
  const promise = fetch(font.url)
    .then(function (res) {
      if (!res.ok) throw new Error(font.name + " could not be downloaded (" + res.status + ").");
      return res.arrayBuffer();
    })
    .then(function (buf) {
      return new Uint8Array(buf);
    })
    .catch(function (err) {
      bytesCache.delete(id);
      throw err;
    });

  bytesCache.set(id, promise);
  return promise;
}

export function isFontReady(id) {
  return !isGoogle(id) || bytesCache.has(id);
}
