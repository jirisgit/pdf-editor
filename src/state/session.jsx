/* The working document.

   A session holds one or more *sources* (the untouched bytes of every file the
   user opened) and one ordered list of *working pages* that point into them.
   Nothing is ever written back into a source, so every operation is reversible
   and the original file is still available for export at full fidelity. */
import React from "react";
import { openWithPdfjs, isPasswordError } from "../lib/pdfjs.js";
import { uid } from "../lib/util.js";

const SessionContext = React.createContext(null);

const EMPTY = {
  sources: {},
  pages: [],
  annots: {},
  selected: [],
  past: [],
  future: [],
};

function snapshot(state) {
  return { pages: state.pages, annots: state.annots, selected: state.selected };
}

function withHistory(state, next) {
  return Object.assign({}, state, next, {
    past: state.past.concat([snapshot(state)]).slice(-60),
    future: [],
  });
}

function reducer(state, action) {
  switch (action.type) {
    case "add-source": {
      const sources = Object.assign({}, state.sources);
      sources[action.source.id] = action.source;
      return withHistory(state, { sources: sources, pages: state.pages.concat(action.pages) });
    }
    case "set-pages":
      return withHistory(state, {
        pages: action.pages,
        selected: action.selected || state.selected.filter(function (id) {
          return action.pages.some(function (p) {
            return p.id === id;
          });
        }),
      });
    case "set-annots": {
      const annots = Object.assign({}, state.annots);
      if (action.list && action.list.length) annots[action.pageId] = action.list;
      else delete annots[action.pageId];
      return withHistory(state, { annots: annots });
    }
    case "flatten": {
      /* Each replaced page swaps to a fresh single-page source and loses the
         annotations that were just burnt into it. The page id is kept so
         selection and the rest of the working list are undisturbed. */
      const sources = Object.assign({}, state.sources);
      const annots = Object.assign({}, state.annots);
      for (const entry of action.entries) {
        sources[entry.source.id] = entry.source;
        delete annots[entry.pageId];
      }
      const byPage = new Map(
        action.entries.map(function (e) {
          return [e.pageId, e.source.id];
        })
      );
      const pages = state.pages.map(function (p) {
        const srcId = byPage.get(p.id);
        return srcId ? { id: p.id, srcId: srcId, index: 0, rotate: 0 } : p;
      });
      return withHistory(state, { sources: sources, pages: pages, annots: annots });
    }
    case "select":
      return Object.assign({}, state, { selected: action.ids });
    case "undo": {
      if (!state.past.length) return state;
      const prev = state.past[state.past.length - 1];
      return Object.assign({}, state, prev, {
        past: state.past.slice(0, -1),
        future: [snapshot(state)].concat(state.future).slice(0, 60),
      });
    }
    case "redo": {
      if (!state.future.length) return state;
      const next = state.future[0];
      return Object.assign({}, state, next, {
        past: state.past.concat([snapshot(state)]),
        future: state.future.slice(1),
      });
    }
    case "close":
      return Object.assign({}, EMPTY);
    default:
      return state;
  }
}

export function SessionProvider({ children }) {
  const [state, dispatch] = React.useReducer(reducer, EMPTY);
  const pageCache = React.useRef(new Map());

  /* Sources are read through a ref so the lookups below can be stable for the
     lifetime of the app. Components put them in effect dependency arrays, and an
     identity that changed on every keystroke would re-render every page canvas. */
  const sourcesRef = React.useRef(state.sources);
  sourcesRef.current = state.sources;

  /* pdf.js page proxies, cached per source+index. */
  const getPdfPage = React.useCallback(function (srcId, index) {
    const key = srcId + ":" + index;
    const hit = pageCache.current.get(key);
    if (hit) return hit;
    const src = sourcesRef.current[srcId];
    if (!src) return Promise.reject(new Error("That page's file is no longer open."));
    const promise = src.pdf.getPage(index + 1);
    pageCache.current.set(key, promise);
    return promise;
  }, []);

  const metaFor = React.useCallback(function (page) {
    const src = sourcesRef.current[page.srcId];
    return src ? src.metas[page.index] : null;
  }, []);

  const sourceFor = React.useCallback(function (page) {
    return sourcesRef.current[page.srcId] || null;
  }, []);

  const value = React.useMemo(
    function () {
      const api = {
        state: state,
        dispatch: dispatch,
        getPdfPage: getPdfPage,
        metaFor: metaFor,
        sourceFor: sourceFor,

        annotsFor: function (pageId) {
          return state.annots[pageId] || [];
        },

        setPages: function (pages, selected) {
          dispatch({ type: "set-pages", pages: pages, selected: selected });
        },
        setAnnots: function (pageId, list) {
          dispatch({ type: "set-annots", pageId: pageId, list: list });
        },
        select: function (ids) {
          dispatch({ type: "select", ids: ids });
        },
        undo: function () {
          dispatch({ type: "undo" });
        },
        redo: function () {
          dispatch({ type: "redo" });
        },
        close: function () {
          pageCache.current.clear();
          dispatch({ type: "close" });
        },

        /** Swap pages for flattened single-page documents (see lib/flatten.js). */
        applyFlattened: async function (built) {
          const entries = [];
          for (const item of built) {
            /* eslint-disable no-await-in-loop */
            const pdf = await openWithPdfjs(item.bytes, null);
            const first = await pdf.getPage(1);
            const view = first.view;
            entries.push({
              pageId: item.pageId,
              source: {
                id: uid("src"),
                name: item.name,
                size: item.bytes.length,
                bytes: item.bytes,
                pdf: pdf,
                pageCount: 1,
                metas: [{ width: view[2] - view[0], height: view[3] - view[1], rotate: first.rotate | 0 }],
                password: null,
                flattened: true,
              },
            });
          }
          dispatch({ type: "flatten", entries: entries });
          return entries.length;
        },

        /** Read a File into a source and append its pages. */
        addFile: async function (file, password, onProgress) {
          const buf = new Uint8Array(await file.arrayBuffer());
          const pdf = await openWithPdfjs(buf, password);
          const metas = [];
          for (let i = 1; i <= pdf.numPages; i += 1) {
            const p = await pdf.getPage(i);
            const view = p.view;
            metas.push({
              width: view[2] - view[0],
              height: view[3] - view[1],
              rotate: p.rotate | 0,
            });
            if (onProgress && (i % 8 === 0 || i === pdf.numPages)) onProgress(i / pdf.numPages);
          }
          const source = {
            id: uid("src"),
            name: file.name,
            size: file.size,
            bytes: buf,
            pdf: pdf,
            pageCount: pdf.numPages,
            metas: metas,
            password: password || null,
          };
          const pages = metas.map(function (m, i) {
            return { id: uid("pg"), srcId: source.id, index: i, rotate: 0 };
          });
          dispatch({ type: "add-source", source: source, pages: pages });
          return { source: source, pages: pages };
        },
      };
      return api;
    },
    [state, getPdfPage, metaFor, sourceFor]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = React.useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider.");
  return ctx;
}

/** Has the working document diverged from the files it was built from? Drives the
 *  "you are about to throw work away" prompt, so it errs towards saying yes. */
export function isModified(state) {
  if (Object.keys(state.annots).length) return true;

  const sources = Object.values(state.sources);
  let expected = 0;
  for (const src of sources) expected += src.pageCount;
  if (state.pages.length !== expected) return true;

  let i = 0;
  for (const src of sources) {
    for (let k = 0; k < src.pageCount; k += 1) {
      const page = state.pages[i];
      i += 1;
      if (!page || page.blank || page.srcId !== src.id || page.index !== k || page.rotate) return true;
    }
  }
  return false;
}

export { isPasswordError };
