// PDF rendering with vector line settings.
//
// Other apps thicken or recolour lines by processing pixels after rendering, which turns
// colours muddy and breaks dashed lines (Pattern Projector #418, #402, #202, #195, #325).
// Here the settings are applied while pdf.js draws: the 2D context's lineWidth and
// colour setters are wrapped, so every stroke is still a vector stroke.
"use strict";
window.PP = window.PP || {};

PP.render = (() => {
  const PT_MM = 25.4 / 72;
  const MAX_CANVAS_PX = 16e6;   // under Safari's canvas area limit (PP #192, #410)

  function parseColor(s) {
    if (typeof s !== "string") return null;
    let m = s.match(/^#([0-9a-f]{6})$/i);
    if (m) { const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
    m = s.match(/^#([0-9a-f]{3})$/i);
    if (m) return [...m[1]].map((c) => parseInt(c + c, 16));
    m = s.match(/rgba?\(([^)]+)\)/);
    if (m) return m[1].split(",").slice(0, 3).map((v) => parseFloat(v));
    return null;
  }
  // near-white paint is the paper, not a line
  const isPaper = (rgb) => rgb && Math.min(...rgb) > 225;
  const CLEAR = "rgba(0,0,0,0)";   // page background in one-colour mode; the stage behind is black

  // opts: { minLinePx: canvas px, color: null | "#rrggbb", paper: colour for white fills }
  function patchContext(ctx, opts) {
    const proto = CanvasRenderingContext2D.prototype;
    const desc = (k) => Object.getOwnPropertyDescriptor(proto, k);
    const lw = desc("lineWidth");
    if (opts.minLinePx > 0) {
      Object.defineProperty(ctx, "lineWidth", {
        configurable: true,
        get() { return lw.get.call(this); },
        set(v) {
          const t = this.getTransform();
          const scale = Math.sqrt(Math.abs(t.a * t.d - t.b * t.c)) || 1;
          lw.set.call(this, Math.max(v, opts.minLinePx / scale));
        },
      });
    }
    if (opts.color) {
      for (const k of ["strokeStyle", "fillStyle"]) {
        const d = desc(k);
        Object.defineProperty(ctx, k, {
          configurable: true,
          get() { return d.get.call(this); },
          set(v) {
            // pdf.js paints the page background with the (transparent) colour we passed: keep it
            if (v === CLEAR) { d.set.call(this, v); return; }
            const rgb = parseColor(v);
            d.set.call(this, rgb ? (isPaper(rgb) ? opts.paper : opts.color) : v);
          },
        });
      }
    }
  }

  // Render one PDF page to a canvas whose CSS size is in millimetres.
  // pxPerMM: how many canvas pixels to use per millimetre (match the projector).
  const pageMM = (page) => { const v = page.getViewport({ scale: 1 }); return { w: v.width * PT_MM, h: v.height * PT_MM }; };
  const densityFor = (wMM, hMM, pxPerMM) => Math.min(Math.sqrt(MAX_CANVAS_PX / (wMM * hMM)), Math.max(1, pxPerMM));

  // Draw one page into a fresh canvas at q canvas-px per mm.
  function drawPage(page, q, { pxPerMM, occ, minLineDevicePx = 0, color = null }) {
    const viewport = page.getViewport({ scale: q * PT_MM });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext("2d");
    // minLineDevicePx is in projector pixels; one projector pixel is (q / pxPerMM) canvas px
    patchContext(ctx, { minLinePx: minLineDevicePx * q / pxPerMM, color, paper: "#000000" });
    const task = page.render({
      canvasContext: ctx, viewport, background: color ? CLEAR : "#ffffff",
      optionalContentConfigPromise: Promise.resolve(occ),
    });
    return { canvas, task };
  }

  // color: null keeps the PDF's colours on white; a colour draws every line in it on black.
  // Returns { canvas, wMM, hMM, task: {cancel}, done } where the canvas CSS size is in mm.
  async function renderPage(page, opts) {
    const { w: wMM, h: hMM } = pageMM(page);
    const q = densityFor(wMM, hMM, opts.pxPerMM);
    const { canvas, task } = drawPage(page, q, opts);
    canvas.style.width = wMM + "px"; canvas.style.height = hMM + "px";
    return { canvas, wMM, hMM, task, done: task.promise.then(() => canvas) };
  }

  // Tile home-print pages into one sheet. pages: page numbers, 0 = blank tile.
  // trim: mm cut from each page edge {t, r, b, l}. Every tile gets the size of the
  // first page's trimmed area, so pages with different margins still line up (PP #142).
  // overlap: mm each tile overlaps the one before it, for patterns printed with an
  // "overlap here" margin instead of a cut line (PP #179). Later pages are drawn on top.
  // Where tile i goes. Pages fill row by row, or column by column (byCol: 1 2 3 go down
  // the first column). In column order the count still sets the columns; empty ones are dropped.
  function tileGrid(n, cols, byCol) {
    cols = Math.max(1, Math.min(cols, n));
    const rows = Math.ceil(n / cols);
    if (byCol) cols = Math.ceil(n / rows);
    const at = (i) => (byCol ? [Math.floor(i / rows), i % rows] : [i % cols, Math.floor(i / cols)]);
    return { cols, rows, at };
  }

  async function renderStitched(pdf, pages, cols, trim, opts, overlap = 0, byCol = false) {
    const first = await pdf.getPage(pages.find((n) => n > 0) || 1);
    const size = pageMM(first);
    const cw = Math.max(1, size.w - trim.l - trim.r), ch = Math.max(1, size.h - trim.t - trim.b);
    const grid = tileGrid(pages.length, cols, byCol), rows = grid.rows;
    cols = grid.cols;
    const ov = Math.min(overlap, cw - 1, ch - 1);
    const sx = cw - ov, sy = ch - ov;                  // step between tiles
    const wMM = sx * (cols - 1) + cw, hMM = sy * (rows - 1) + ch;
    const q = densityFor(wMM, hMM, opts.pxPerMM);
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(wMM * q); canvas.height = Math.floor(hMM * q);
    canvas.style.width = wMM + "px"; canvas.style.height = hMM + "px";
    const ctx = canvas.getContext("2d");
    if (!opts.color) { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    let cancelled = false, inner = null;
    const task = { cancel() { cancelled = true; if (inner) inner.cancel(); } };
    const done = (async () => {
      for (let i = 0; i < pages.length; i++) {
        if (!pages[i]) continue;
        if (cancelled) throw Object.assign(new Error("cancelled"), { name: "RenderingCancelledException" });
        const page = await pdf.getPage(pages[i]);
        const p = drawPage(page, q, opts);
        inner = p.task;
        await p.task.promise;
        const [col, row] = grid.at(i);
        // On paper colours, multiply: a later page's blank margin must not paint over lines in the overlap
        ctx.globalCompositeOperation = opts.color ? "source-over" : "multiply";
        ctx.drawImage(p.canvas, trim.l * q, trim.t * q, cw * q, ch * q, col * sx * q, row * sy * q, cw * q, ch * q);
      }
      return canvas;
    })();
    return { canvas, wMM, hMM, task, done };
  }

  return { renderPage, renderStitched, tileGrid, pageMM, PT_MM };
})();
