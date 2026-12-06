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
  // Lines that stop short of a seam between two pages are carried across it. Works on the drawn
  // pixels, so it doesn't matter how the PDF clips its tiles: in a band either side of each seam,
  // every bit of line is found with its ends that face the seam and its direction there; an end
  // on one side is joined to an end on the other at the same place along the seam, pointing back
  // at it, up to maxMM either side. Returns how many lines were joined.
  function joinLines(ctx, q, lay, pages, { color = null, maxMM = 15 } = {}) {
    const at = new Map();
    pages.forEach((n, i) => { if (n) at.set(lay.at(i).join(","), i); });
    let joined = 0;
    for (const [key, i] of at) {
      const [c, r] = key.split(",").map(Number);
      for (const [dc, dr] of [[1, 0], [0, 1]]) {
        const j = at.get(`${c + dc},${r + dr}`);
        if (j !== undefined) joined += joinSeam(ctx, q, lay, i, j, !!dc, color, maxMM);
      }
    }
    return joined;
  }
  function joinSeam(ctx, q, lay, i, j, vertical, color, maxMM) {
    const [ax, ay] = lay.pos(i), [bx, by] = lay.pos(j);
    const aEnd = vertical ? ax + lay.cw : ay + lay.ch, bStart = vertical ? bx : by;
    if (aEnd > bStart + 0.01) return 0;          // the pages overlap there: lines already meet
    // The band, u across the seam and v along it, looked at with at least 4 px per mm: a table
    // render can be under 2 px/mm, where a hairline is a faint pixel and a line's end has no shape.
    const W = ctx.canvas.width, H = ctx.canvas.height, k = Math.max(q, 4), f = k / q;
    const cu0 = Math.max(0, Math.floor((aEnd - maxMM) * q)), cu1 = Math.min(vertical ? W : H, Math.ceil((bStart + maxMM) * q));
    const along = vertical ? [ay, ay + lay.ch] : [ax, ax + lay.cw];
    const cv0 = Math.max(0, Math.floor(along[0] * q)), cv1 = Math.min(vertical ? H : W, Math.ceil(along[1] * q));
    const cnu = cu1 - cu0, cnv = cv1 - cv0;
    if (cnu < 3 || cnv < 3) return 0;
    const nu = Math.round(cnu * f), nv = Math.round(cnv * f);
    let img;
    if (f === 1) img = vertical ? ctx.getImageData(cu0, cv0, nu, nv) : ctx.getImageData(cv0, cu0, nv, nu);
    else {
      const t = document.createElement("canvas"), g = (t.width = vertical ? nu : nv, t.height = vertical ? nv : nu, t.getContext("2d"));
      g.imageSmoothingQuality = "high";
      if (vertical) g.drawImage(ctx.canvas, cu0, cv0, cnu, cnv, 0, 0, nu, nv); else g.drawImage(ctx.canvas, cv0, cu0, cnv, cnu, 0, 0, nv, nu);
      img = g.getImageData(0, 0, t.width, t.height);
    }
    const d = img.data, at = (u, v) => 4 * (vertical ? v * nu + u : u * nv + v);
    const ink = new Uint8Array(nu * nv);         // indexed u + v * nu
    for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) {
      const o = at(u, v);
      if (d[o + 3] > 40 && (color || Math.min(d[o], d[o + 1], d[o + 2]) < 210)) ink[u + v * nu] = 1;
    }
    const uA = Math.round(aEnd * k - cu0 * f), uB = Math.round(bStart * k - cu0 * f);     // A is u < uA, B is u >= uB
    const ends = (side) => {
      // radii for the direction: a 2 px line from a coarse render is 2f wide here, so they grow with f
      const Rin = Math.max(2 * k, 6 * f), R = Math.max(4 * k, 2 * Rin);
      const seen = new Uint8Array(nu * nv), out = [];
      const inSide = (u) => (side ? u >= uB : u < uA);
      for (let s = 0; s < nu * nv; s++) {
        if (!ink[s] || seen[s] || !inSide(s % nu)) continue;
        const px = [], st = [s]; seen[s] = 1;
        while (st.length) {
          const t = st.pop(), u = t % nu, v = (t - u) / nu; px.push(t);
          for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) {
            const uu = u + du, vv = v + dv, tt = uu + vv * nu;
            if (uu < 0 || vv < 0 || uu >= nu || vv >= nv || !inSide(uu) || seen[tt] || !ink[tt]) continue;
            seen[tt] = 1; st.push(tt);
          }
        }
        // Its ends facing the seam: edge pixels with nothing of the line nearer the seam within
        // 3 mm. Two lines crossing near the seam are one blob of ink but still have two ends.
        const toward = side ? -1 : 1, edge = [];
        for (const t of px) {
          const u = t % nu, n = u + toward;
          if (n < 0 || n >= nu || !inSide(n) || !ink[t + toward]) edge.push(t);
        }
        // nearest the seam first; a tip is an edge pixel with no pixel of the line before it within 3 mm
        const isEdge = new Uint8Array(nu * nv); for (const t of edge) isEdge[t] = 1;
        px.sort((x, y) => toward * ((y % nu) - (x % nu)));
        const done = new Uint8Array(nu * nv), r3 = Math.max(2, Math.round(3 * k)), tips = [];
        for (const t of px) {
          const u = t % nu, v = (t - u) / nu;
          if (isEdge[t] && (side ? u - uB : uA - 1 - u) <= maxMM * k) {
            let top = true;
            for (let dv = -r3; dv <= r3 && top; dv++) for (let du = -r3; du <= r3; du++) {
              const uu = u + du, vv = v + dv;
              if (uu < 0 || vv < 0 || uu >= nu || vv >= nv || du * du + dv * dv > r3 * r3) continue;
              if (done[uu + vv * nu]) { top = false; break; }
            }
            if (top) tips.push([u, v]);
          }
          done[t] = 1;
        }
        for (const [eu, ev] of tips) {
          // its direction: the main axis of the line near the end, pointing at the seam. First from
          // what's close (2 mm), then again from what's further (4 mm) along that axis, so a line
          // crossing close by doesn't tip it.
          const axis = (pts) => {
            let mu = 0, mv = 0; for (const [u, v] of pts) { mu += u; mv += v; } mu /= pts.length; mv /= pts.length;
            let suu = 0, svv = 0, suv = 0;
            for (const [u, v] of pts) { suu += (u - mu) ** 2; svv += (v - mv) ** 2; suv += (u - mu) * (v - mv); }
            const th = 0.5 * Math.atan2(2 * suv, suu - svv);
            let du = Math.cos(th), dv = Math.sin(th);
            if ((eu - mu) * du + (ev - mv) * dv < 0) { du = -du; dv = -dv; }
            return { mu, mv, du, dv };
          };
          const disc = [];
          for (const t of px) { const u = t % nu, v = (t - u) / nu; if (Math.hypot(u - eu, v - ev) <= R) disc.push([u, v]); }
          const inner = disc.filter(([u, v]) => Math.hypot(u - eu, v - ev) <= Rin);
          if (inner.length < 2) continue;
          const a0 = axis(inner), band = Math.max(1, 0.6 * k, 1.2 * f);
          const near = disc.filter(([u, v]) => Math.abs((u - eu) * a0.dv - (v - ev) * a0.du) <= band);
          if (near.length < 2) continue;
          const { mu, mv, du, dv } = axis(near), n = near.length;
          let darkest = 255 * 3, ink0 = at(eu, ev);
          for (const [u, v] of near) { const o = at(u, v), sum = d[o] + d[o + 1] + d[o + 2]; if (sum < darkest) { darkest = sum; ink0 = o; } }
          let lo = Infinity, hi = -Infinity;
          for (const [u, v] of near) { const t = (u - mu) * du + (v - mv) * dv; lo = Math.min(lo, t); hi = Math.max(hi, t); }
          const len = hi - lo, width = n / Math.max(1, len);
          // a dot, a blob or a letter's stroke, not a line: lines are at least 3.5 mm long here
          if (len < 3.5 * k || width > 2 * k + 2 * f) continue;      // (a pixel of the render is f wide here)
          if (du * toward < 0.26) continue;          // runs along the seam (within 15°) or turns away from it
          out.push({ u: eu + 0.5, v: ev + 0.5, du, dv, width, rgba: [d[ink0], d[ink0 + 1], d[ink0 + 2]] });
        }
      }
      return out;
    };
    const A = ends(false), B = ends(true), pairs = [], cosMax = Math.cos(12 * Math.PI / 180);
    // The pages show the same pattern up to the seam, so an end on one side meets the same line
    // on the other at the same place along the seam, only a blank strip (the untrimmed margins,
    // or the gap) apart; the two ends point at each other. A tilted line just gets a short kink.
    const off = 1.5 * k;
    for (const a of A) for (const b of B) {
      const gu = b.u - a.u, gv = Math.abs(b.v - a.v);
      if (gv > off || gu < 1.5 || gu > (maxMM * 2 + bStart - aEnd) * k) continue;
      const c = -(a.du * b.du + a.dv * b.dv);
      if (c < cosMax) continue;
      pairs.push({ a, b, cost: gv / off + (1 - c) * 20 });
    }
    pairs.sort((x, y) => x.cost - y.cost);
    const used = new Set();
    let n = 0;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.lineCap = "round";
    for (const { a, b } of pairs) {
      if (used.has(a) || used.has(b)) continue;
      used.add(a); used.add(b); n++;
      const P = (e) => (vertical ? [cu0 + e.u / f, cv0 + e.v / f] : [cv0 + e.v / f, cu0 + e.u / f]);
      ctx.strokeStyle = color || `rgb(${a.rgba.join(",")})`;
      ctx.lineWidth = Math.max(1, (a.width + b.width) / 2 / f);
      ctx.beginPath(); ctx.moveTo(...P(a)); ctx.lineTo(...P(b)); ctx.stroke();
    }
    ctx.restore();
    return n;
  }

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
      if (L.joinLines) canvas.joined = joinLines(ctx, q, lay, pages, { color: opts.color });
      return canvas;
    })();
    return { canvas, wMM, hMM, task, strokes, done };
  }

  return { joinLines, renderPage, renderStitched, tileGrid, sheetLayout, drawTile, drawPage, flattenPath, pageMM, PT_MM };
})();
