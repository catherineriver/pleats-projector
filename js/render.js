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
  // color: null keeps the PDF's colours on white; a colour draws every line in it on black.
  async function renderPage(page, { pxPerMM, occ, minLineDevicePx = 0, color = null }) {
    const background = color ? CLEAR : "#ffffff";
    const base = page.getViewport({ scale: 1 });
    const wMM = base.width * PT_MM, hMM = base.height * PT_MM;
    const q = Math.min(Math.sqrt(MAX_CANVAS_PX / (wMM * hMM)), Math.max(1, pxPerMM));
    const viewport = page.getViewport({ scale: q * PT_MM });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
    canvas.style.width = wMM + "px"; canvas.style.height = hMM + "px";
    const ctx = canvas.getContext("2d");
    // minLineDevicePx is in projector pixels; one projector pixel is (q / pxPerMM) canvas px
    patchContext(ctx, { minLinePx: minLineDevicePx * q / pxPerMM, color, paper: "#000000" });
    const task = page.render({
      canvasContext: ctx, viewport, background,
      optionalContentConfigPromise: Promise.resolve(occ),
    });
    return { canvas, wMM, hMM, task, done: task.promise.then(() => canvas) };
  }

  return { renderPage, PT_MM };
})();
