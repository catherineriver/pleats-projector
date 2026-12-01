// Auto calibration from a photo (Pattern Projector #372). Pure maths, no DOM, so it can be
// tested on its own. Classic script under window.PP so it also runs from file://.
//
// The projector shows bright dots at known screen pixels. A photo of the table holds both the
// dots and the mat. The projector screen and the camera both look at the same flat table, so
// screen -> photo is one homography. Fit it from the dots, invert it, and the 4 mat corners
// tapped on the photo come out as screen pixels: the corner handles.
"use strict";
window.PP = window.PP || {};

PP.autocal = (() => {
  const { geo } = PP;

  // 4 dots near the corners plus 2 inside, off both diagonals and both centre lines. The
  // inner two tell rotation and mirroring apart (a photo can be taken from any side, and
  // front cameras mirror), and give a spare check against a stray bright spot.
  const LAYOUT = [[0.12, 0.12], [0.88, 0.12], [0.88, 0.88], [0.12, 0.88], [0.34, 0.24], [0.70, 0.58]];
  function markers(W, H) {
    return { r: Math.max(8, Math.round(Math.min(W, H) * 0.018)), pts: LAYOUT.map(([fx, fy]) => [fx * W, fy * H]) };
  }

  // Bright blobs in an ImageData: threshold halfway between the median and the brightest
  // (lightly smoothed, so one hot pixel can't set it), then 4-connected components with
  // brightness-weighted centroids. Only round-ish spots count: a bright grid line or the
  // edge of a lamp is long and thin. Returns blobs largest first.
  function detect(img, { minArea = 6 } = {}) {
    const { width: w, height: h, data } = img, n = w * h;
    const L = new Float32Array(n);
    for (let i = 0; i < n; i++) L[i] = 0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2];
    const hist = new Uint32Array(256);
    let max = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      hist[L[i] | 0]++;
      const s = (L[i] * 4 + L[i - 1] + L[i + 1] + L[i - w] + L[i + w]) / 8;
      if (s > max) max = s;
    }
    let med = 0;
    for (let c = 0, k = 0; k < 256; k++) { c += hist[k]; if (c >= (w - 2) * (h - 2) / 2) { med = k; break; } }
    const t = med + 0.5 * (max - med);
    if (max - med < 40) return { blobs: [], t };       // nothing stands out: no dots in the photo
    // Bright mask, then opened (eroded and grown back by 2 px): a bright printed grid line
    // up to 4 px wide disappears, so a dot sitting on one isn't glued to it as one long blob.
    let M = new Uint8Array(n);
    for (let i = 0; i < n; i++) M[i] = L[i] >= t ? 1 : 0;
    M = morph(morph(M, w, h, 2, false), w, h, 2, true);
    const seen = new Uint8Array(n), stack = new Int32Array(n), blobs = [];
    for (let s0 = 0; s0 < n; s0++) {
      if (seen[s0] || !M[s0]) continue;
      let top = 0, area = 0, sw = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      stack[top++] = s0; seen[s0] = 1;
      while (top) {
        const i = stack[--top], x = i % w, y = (i - x) / w, wt = L[i] - t + 1;
        area++; sw += wt; sx += wt * (x + 0.5); sy += wt * (y + 0.5);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && !seen[i - 1] && M[i - 1]) { seen[i - 1] = 1; stack[top++] = i - 1; }
        if (x < w - 1 && !seen[i + 1] && M[i + 1]) { seen[i + 1] = 1; stack[top++] = i + 1; }
        if (y > 0 && !seen[i - w] && M[i - w]) { seen[i - w] = 1; stack[top++] = i - w; }
        if (y < h - 1 && !seen[i + w] && M[i + w]) { seen[i + w] = 1; stack[top++] = i + w; }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (area >= minArea && Math.max(bw, bh) <= 3 * Math.min(bw, bh) && area >= 0.4 * bw * bh)
        blobs.push({ x: sx / sw, y: sy / sw, area });
    }
    blobs.sort((a, b) => b.area - a.area);
    // specks of noise or grid line are tiny next to the dots, even the far ones.
    // A dot is never a big patch: paper, a window or a screen in the room is. Drop those first
    // so they can't set the size floor below.
    const dots = blobs.filter((b) => b.area <= 0.004 * n);
    const keep = dots.filter((b) => b.area >= 0.05 * (dots[0] ? dots[0].area : 0));
    return { blobs: keep, t };
  }

  // Square min (erode) or max (grow) filter of radius r on a 0/1 mask, done as two 1-D passes.
  function morph(M, w, h, r, grow) {
    const pass = (src, horiz) => {
      const out = new Uint8Array(w * h), len = horiz ? w : h, lines = horiz ? h : w;
      for (let a = 0; a < lines; a++) {
        const at = (b) => (horiz ? a * w + b : b * w + a);
        let cnt = 0;                         // ones in the window [b - r, b + r], clipped to the image
        for (let b = 0; b <= Math.min(r, len - 1); b++) cnt += src[at(b)];
        for (let b = 0; b < len; b++) {
          const lo = Math.max(0, b - r), hi = Math.min(len - 1, b + r);
          out[at(b)] = grow ? (cnt > 0 ? 1 : 0) : (cnt === hi - lo + 1 ? 1 : 0);
          if (b - r >= 0) cnt -= src[at(b - r)];
          if (b + r + 1 < len) cnt += src[at(b + r + 1)];
        }
      }
      return out;
    };
    return pass(pass(M, true), false);
  }

  const convex = (q) => geo.isGoodQuad(q, 1) || geo.isGoodQuad([q[0], q[3], q[2], q[1]], 1);

  // Least-squares homography from n >= 4 pairs, normalised (Hartley) so pixel-sized numbers
  // don't swamp the normal equations. Uses PP.geo.solve.
  function homographyLS(src, dst) {
    const norm = (P) => {
      const cx = P.reduce((s, p) => s + p[0], 0) / P.length, cy = P.reduce((s, p) => s + p[1], 0) / P.length;
      const d = P.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / P.length || 1, k = Math.SQRT2 / d;
      return { T: [k, 0, -k * cx, 0, k, -k * cy, 0, 0, 1], P: P.map(([x, y]) => [k * (x - cx), k * (y - cy)]) };
    };
    const a = norm(src), b = norm(dst);
    const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0)), Atb = new Array(8).fill(0);
    const add = (row, v) => { for (let i = 0; i < 8; i++) { Atb[i] += row[i] * v; for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j]; } };
    a.P.forEach(([x, y], i) => {
      const [u, v] = b.P[i];
      add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
      add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
    });
    const h = geo.solve(AtA, Atb);
    if (!h) return null;
    return mul(geo.invert3(b.T), mul([...h, 1], a.T));
  }
  function mul(A, B) {
    const C = new Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[3 * r + c] = A[3 * r] * B[c] + A[3 * r + 1] * B[3 + c] + A[3 * r + 2] * B[6 + c];
    return C;
  }

  // Which blob is which dot. Every ordered choice of 4 blobs for the 4 outer dots gives a
  // homography (PP.geo.homography); the right one puts the inner dots onto blobs too.
  // Rotation and mirroring fall out of this, whatever side the photo was taken from.
  function match(screenPts, blobs) {
    const cand = blobs.slice(0, 10).map((b) => [b.x, b.y]), m = cand.length;
    if (m < screenPts.length) return { error: "few", found: blobs.length };
    const sq = screenPts.slice(0, 4), extra = screenPts.slice(4);
    let best = null;
    for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) for (let k = 0; k < m; k++) for (let l = 0; l < m; l++) {
      if (i === j || i === k || i === l || j === k || j === l || k === l) continue;
      const q = [cand[i], cand[j], cand[k], cand[l]];
      if (!convex(q)) continue;
      const H = geo.homography(sq, q);
      if (!H) continue;
      const side = (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1])) / 2;
      const used = new Set([i, j, k, l]), pick = [];
      let worst = 0;
      for (const p of extra) {
        const [u, v] = geo.apply(H, p[0], p[1]);
        let bi = -1, bd = Infinity;
        cand.forEach((c, n) => { if (!used.has(n)) { const d = Math.hypot(c[0] - u, c[1] - v); if (d < bd) { bd = d; bi = n; } } });
        if (bi < 0) { worst = Infinity; break; }
        used.add(bi); pick.push(bi); worst = Math.max(worst, bd / side);
      }
      if (!best || worst < best.worst) best = { worst, idx: [i, j, k, l, ...pick] };
    }
    if (!best || best.worst > 0.04) return { error: "pattern", found: blobs.length };
    const photo = best.idx.map((n) => cand[n]);
    const H = homographyLS(screenPts, photo);
    if (!H) return { error: "pattern", found: blobs.length };
    return { H, photo };
  }

  // Tapped mat corners on the photo -> screen pixels, ordered for the handles: clockwise on
  // screen, starting with the one nearest the top-left. The taps can come in any order.
  function cornersFromPhoto(Hsp, taps) {
    const Hps = geo.invert3(Hsp);
    const s = taps.map(([x, y]) => geo.apply(Hps, x, y));
    if (s.some((p) => !p.every(Number.isFinite))) return null;
    const cx = s.reduce((a, p) => a + p[0], 0) / 4, cy = s.reduce((a, p) => a + p[1], 0) / 4;
    s.sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));   // clockwise on screen (y down)
    let first = 0;
    s.forEach((p, i) => { if (p[0] + p[1] < s[first][0] + s[first][1]) first = i; });
    return [0, 1, 2, 3].map((i) => s[(first + i) % 4]);
  }

  return { LAYOUT, markers, detect, match, homographyLS, cornersFromPhoto };
})();
