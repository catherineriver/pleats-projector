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
  // turn: extra clockwise rotation in degrees, for pages printed sideways
  const rotOf = (page, turn = 0) => ((page.rotate || 0) + turn) % 360;
  const pageMM = (page, turn = 0) => { const v = page.getViewport({ scale: 1, rotation: rotOf(page, turn) }); return { w: v.width * PT_MM, h: v.height * PT_MM }; };
  const densityFor = (wMM, hMM, pxPerMM) => Math.min(Math.sqrt(MAX_CANVAS_PX / (wMM * hMM)), Math.max(1, pxPerMM));

  // Draw one page into a fresh canvas at q canvas-px per mm.
  function drawPage(page, q, { pxPerMM, occ, minLineDevicePx = 0, color = null, turn = 0 }) {
    const viewport = page.getViewport({ scale: q * PT_MM, rotation: rotOf(page, turn) });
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

  // Where tile i goes. Pages fill row by row, or column by column (byCol: 1 2 3 go down
  // the first column). In column order the count still sets the columns; empty ones are dropped.
  // revCols / revRows mirror the grid, for patterns numbered from the right or from the bottom.
  function tileGrid(n, cols, byCol, revCols = false, revRows = false) {
    cols = Math.max(1, Math.min(cols, n));
    const rows = Math.ceil(n / cols);
    if (byCol) cols = Math.ceil(n / rows);
    const at = (i) => {
      let [c, r] = byCol ? [Math.floor(i / rows), i % rows] : [i % cols, Math.floor(i / cols)];
      if (revCols) c = cols - 1 - c;
      if (revRows) r = rows - 1 - r;
      return [c, r];
    };
    return { cols, rows, at };
  }

  // The joined sheet, in mm. size: one page as shown (after turn). L: { cols, byCol, revCols,
  // revRows, trim {t, r, b, l}, gapX, gapY }. trim: mm cut from each page edge; every tile gets
  // the first page's trimmed size, so pages with different margins still line up (PP #142).
  // gapX / gapY: mm between tiles side to side / up and down; negative = they overlap, for
  // patterns with an "overlap here" margin (PP #179). Later pages are drawn on top.
  function sheetLayout(n, size, L) {
    const g = tileGrid(Math.max(1, n), Math.max(1, L.cols | 0), !!L.byCol, !!L.revCols, !!L.revRows);
    const trim = L.trim || { t: 0, r: 0, b: 0, l: 0 };
    const cw = Math.max(1, size.w - trim.l - trim.r), ch = Math.max(1, size.h - trim.t - trim.b);
    const sx = Math.max(1, cw + (L.gapX || 0)), sy = Math.max(1, ch + (L.gapY || 0));     // step between tiles
    return { ...g, trim, cw, ch, sx, sy, wMM: sx * (g.cols - 1) + cw, hMM: sy * (g.rows - 1) + ch,
      pos: (i) => { const [c, r] = g.at(i); return [c * sx, r * sy]; } };
  }
  // Paint one page's trimmed area into its tile. On paper colours multiply, so a later page's
  // blank margin can't paint over lines in the overlap.
  function drawTile(ctx, q, lay, i, src, srcQ, color) {
    const [x, y] = lay.pos(i), k = srcQ;
    ctx.globalCompositeOperation = color ? "source-over" : "multiply";
    ctx.drawImage(src, lay.trim.l * k, lay.trim.t * k, lay.cw * k, lay.ch * k, x * q, y * q, lay.cw * q, lay.ch * q);
  }

  // Tile home-print pages into one sheet. pages: page numbers, 0 = blank tile. L: see sheetLayout, plus turn.
  async function renderStitched(pdf, pages, L, opts) {
    const first = await pdf.getPage(pages.find((n) => n > 0) || 1);
    const lay = sheetLayout(pages.length, pageMM(first, L.turn), L), { wMM, hMM } = lay;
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
        const p = drawPage(page, q, { ...opts, turn: L.turn || 0 });
        inner = p.task;
        await p.task.promise;
        drawTile(ctx, q, lay, i, p.canvas, q, opts.color);
      }
      return canvas;
    })();
    return { canvas, wMM, hMM, task, done };
  }

  return { renderPage, renderStitched, tileGrid, sheetLayout, drawTile, drawPage, pageMM, PT_MM };
})();
