/* pdf.js wiring. The worker and the cmap/standard-font data are all served from
   this origin — nothing here ever touches the network beyond the app's own files. */
import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export const OPS = pdfjsLib.OPS;
export const PasswordResponses = pdfjsLib.PasswordResponses;
export { pdfjsLib };

const ASSETS = import.meta.env.BASE_URL + "pdfjs/";

/** Open bytes with pdf.js. The buffer is copied first: pdf.js transfers the one
 *  it is handed to the worker, which would detach the copy we keep for editing. */
export function openWithPdfjs(bytes, password) {
  const task = pdfjsLib.getDocument({
    data: bytes.slice(),
    password: password || undefined,
    cMapUrl: ASSETS + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: ASSETS + "standard_fonts/",
    isEvalSupported: false,
    /* keeps font.data alive after the face is bound, which is the only way to
       hand the embedded font programs back to the user (Decompose → Fonts) */
    fontExtraProperties: true,
  });
  return task.promise;
}

export function isPasswordError(err) {
  return Boolean(err && (err.name === "PasswordException" || err.code === PasswordResponses.NEED_PASSWORD || err.code === PasswordResponses.INCORRECT_PASSWORD));
}
