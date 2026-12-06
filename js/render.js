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
    if (opts.minLinePx > 0) {
      // Applied when stroking, not when lineWidth is set: pdf.js widens hairlines itself by
      // scaling the context up right before stroke(), which multiplied a minimum set earlier
      // (1.2 px came out about 7 px wide).
      const stroke = proto.stroke;
      ctx.stroke = function (...a) {
        const t = this.getTransform(), k = Math.sqrt(Math.abs(t.a * t.d - t.b * t.c)) || 1, w = this.lineWidth;
        if (w * k >= opts.minLinePx) return stroke.apply(this, a);
        this.lineWidth = opts.minLinePx / k;
        stroke.apply(this, a);
        this.lineWidth = w;
      };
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

  // Remember every stroked path, and leave out the ones the user removed.
  // pdf.js 3 builds paths with moveTo/lineTo/bezierCurveTo on this context, so the points are
  // caught here in page millimetres (device px / q). A path's key is its page, first and last
  // point and point count: the same at any zoom and with any layers hidden.
  // Kept cheap, since a big pattern has 100k+ of these calls: each subpath is one flat array of
  // numbers, x,y for a point and NaN,c1x,c1y,c2x,c2y,x,y for a curve; flattenPath() turns it into
  // points only when someone taps.
  const keyNum = (v) => Math.floor(v * 100 + 0.3141);    // 0.01 mm, boundary away from round values
  function trackPaths(ctx, q, pageNo, hide, out) {
    const P = CanvasRenderingContext2D.prototype;
    let A = 0, B = 0, C = 0, D = 0, E = 0, F = 0, fresh = false;    // current transform / q
    let path = [], cur = null, lx = 0, ly = 0, has = false, n = 0;
    const tf = () => { const m = ctx.getTransform(); A = m.a / q; B = m.b / q; C = m.c / q; D = m.d / q; E = m.e / q; F = m.f / q; fresh = true; };
    for (const k of ["setTransform", "resetTransform", "transform", "translate", "scale", "rotate", "save", "restore"]) {
      const f = P[k];
      ctx[k] = function (a, b, c, d, e, g) { fresh = false; return f.call(this, a, b, c, d, e, g); };
    }
    const push = (x, y) => { cur.push(A * x + C * y + E, B * x + D * y + F); };
    const open = () => { if (!fresh) tf(); if (!cur) { cur = []; path.push(cur); if (has) push(lx, ly); } };
    ctx.beginPath = function () { path = []; cur = null; has = false; n = 0; return P.beginPath.call(this); };
    ctx.moveTo = function (x, y) { if (!fresh) tf(); cur = []; path.push(cur); push(x, y); lx = x; ly = y; has = true; n++; return P.moveTo.call(this, x, y); };
    ctx.lineTo = function (x, y) { open(); push(x, y); lx = x; ly = y; has = true; n++; return P.lineTo.call(this, x, y); };
    ctx.bezierCurveTo = function (a, b, c, d, x, y) {
      open(); cur.push(NaN); push(a, b); push(c, d); push(x, y); lx = x; ly = y; has = true; n++;
      return P.bezierCurveTo.call(this, a, b, c, d, x, y);
    };
    ctx.quadraticCurveTo = function (a, b, x, y) {      // as a cubic
      open(); cur.push(NaN); push(lx + 2 / 3 * (a - lx), ly + 2 / 3 * (b - ly)); push(x + 2 / 3 * (a - x), y + 2 / 3 * (b - y)); push(x, y);
      lx = x; ly = y; has = true; n++;
      return P.quadraticCurveTo.call(this, a, b, x, y);
    };
    ctx.rect = function (x, y, w, h) {
      if (!fresh) tf();
      cur = []; path.push(cur); push(x, y); push(x + w, y); push(x + w, y + h); push(x, y + h); push(x, y);
      cur = null; lx = x; ly = y; has = true; n += 5;
      return P.rect.call(this, x, y, w, h);
    };
    ctx.closePath = function () { if (cur && cur.length > 1) cur.push(cur[0], cur[1]); return P.closePath.call(this); };
    const stroke = ctx.stroke;      // the line-weight minimum, if patchContext set one
    ctx.stroke = function (p2) {
      if (p2 !== undefined || !n) return p2 === undefined ? stroke.call(this) : stroke.call(this, p2);
      const f = path.find((c) => c.length), l = path[path.length - 1];
      const key = `${pageNo}:${keyNum(f[0])},${keyNum(f[1])}:${keyNum(l[l.length - 2])},${keyNum(l[l.length - 1])}:${n}`;
      if (hide && hide.has(key)) return;
      out.push({ key, path });
      return stroke.call(this);
    };
  }
  // A tracked subpath as points [[x, y], ...], curves cut into 8 pieces
  function flattenPath(c) {
    const pts = [];
    for (let i = 0; i < c.length;) {
      if (c[i] !== c[i]) {            // NaN: a curve from the last point
        const [x0, y0] = pts[pts.length - 1] || [c[i + 5], c[i + 6]];
        const [a, b, cc, d, x, y] = c.slice(i + 1, i + 7);
        for (let k = 1; k <= 8; k++) {
          const t = k / 8, u = 1 - t;
          pts.push([u * u * u * x0 + 3 * u * u * t * a + 3 * u * t * t * cc + t * t * t * x,
                    u * u * u * y0 + 3 * u * u * t * b + 3 * u * t * t * d + t * t * t * y]);
        }
        i += 7;
      } else { pts.push([c[i], c[i + 1]]); i += 2; }
    }
    return pts;
  }

  // Render one PDF page to a canvas whose CSS size is in millimetres.
  // pxPerMM: how many canvas pixels to use per millimetre (match the projector).
  // turn: extra clockwise rotation in degrees, for pages printed sideways
  const rotOf = (page, turn = 0) => ((page.rotate || 0) + turn) % 360;
  const pageMM = (page, turn = 0) => { const v = page.getViewport({ scale: 1, rotation: rotOf(page, turn) }); return { w: v.width * PT_MM, h: v.height * PT_MM }; };
  const densityFor = (wMM, hMM, pxPerMM) => Math.min(Math.sqrt(MAX_CANVAS_PX / (wMM * hMM)), Math.max(1, pxPerMM));

  // Draw one page into a fresh canvas at q canvas-px per mm.
  function drawPage(page, q, { pxPerMM, occ, minLineDevicePx = 0, color = null, turn = 0, hide = null }) {
    const viewport = page.getViewport({ scale: q * PT_MM, rotation: rotOf(page, turn) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext("2d");
    // minLineDevicePx is in projector pixels; one projector pixel is (q / pxPerMM) canvas px
    patchContext(ctx, { minLinePx: minLineDevicePx * q / pxPerMM, color, paper: "#000000" });
    const strokes = [];
    trackPaths(ctx, q, page.pageNumber, hide, strokes);
    const task = page.render({
      canvasContext: ctx, viewport, background: color ? CLEAR : "#ffffff",
      optionalContentConfigPromise: Promise.resolve(occ),
    });
    return { canvas, task, strokes };
  }

  // color: null keeps the PDF's colours on white; a colour draws every line in it on black.
  // Returns { canvas, wMM, hMM, task: {cancel}, done } where the canvas CSS size is in mm.
  async function renderPage(page, opts) {
    const { w: wMM, h: hMM } = pageMM(page);
    const q = densityFor(wMM, hMM, opts.pxPerMM);
    const { canvas, task, strokes } = drawPage(page, q, opts);
    canvas.style.width = wMM + "px"; canvas.style.height = hMM + "px";
    strokes.dx = strokes.dy = 0;
    return { canvas, wMM, hMM, task, strokes: [strokes], done: task.promise.then(() => canvas) };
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
    const strokes = [];      // per tile: the page's paths, its offset on the sheet and the part shown
    const done = (async () => {
      for (let i = 0; i < pages.length; i++) {
        if (!pages[i]) continue;
        if (cancelled) throw Object.assign(new Error("cancelled"), { name: "RenderingCancelledException" });
        const page = await pdf.getPage(pages[i]);
        const p = drawPage(page, q, { ...opts, turn: L.turn || 0 });
        inner = p.task;
        await p.task.promise;
        drawTile(ctx, q, lay, i, p.canvas, q, opts.color);
        const [tx, ty] = lay.pos(i);
        Object.assign(p.strokes, { dx: tx - lay.trim.l, dy: ty - lay.trim.t, clip: [tx, ty, lay.cw, lay.ch] });
        strokes.push(p.strokes);
      }
      return canvas;
    })();
    return { canvas, wMM, hMM, task, strokes, done };
  }

  return { renderPage, renderStitched, tileGrid, sheetLayout, drawTile, drawPage, flattenPath, pageMM, PT_MM };
})();
