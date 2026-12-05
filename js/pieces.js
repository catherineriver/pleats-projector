// Finding pattern pieces on a rendered sheet.
//
// Works on pixels, not on the PDF's vector paths: a piece's outline is often drawn as many
// separate strokes, with small breaks, double lines for seam allowances and lines inside it
// (grainline, darts, notches, text). So:
//   1. every non-paper pixel is a line; lines are thickened by `gap` so small breaks close;
//   2. the blank space that reaches the sheet edge (or is huge, e.g. inside a sheet frame)
//      is the background;
//   3. everything else, joined up, is a piece: its outline plus everything drawn inside it.
// A piece's shape is the outer edge of that region, just outside the drawn line; whoever cuts
// the piece out adds a small margin (see MARGIN) so thick lines aren't cut in half.
"use strict";
window.PP = window.PP || {};

PP.pieces = (() => {
  // image: ImageData of the sheet on white. q: px per mm. gapMM: breaks this wide are closed.
  // Returns an analyser: find() for all pieces, at(x, y) for the piece around a point (mm).
  function analyse(image, q, gapMM = 1) {
    const W = image.width, H = image.height, N = W * H, d = image.data;
    // 1. lines, thickened by r px (at least 1 mm: the cut edge stays outside the drawn line)
    let line = new Uint8Array(N);
    for (let i = 0, j = 0; i < N; i++, j += 4) {
      if (d[j + 3] > 40 && Math.min(d[j], d[j + 1], d[j + 2]) < 225) line[i] = 1;   // anything not near-white
    }
    // close breaks up to gapMM: each line grows by half of it (no growth at 0)
    const r = Math.round(gapMM * q / 2);
    if (r > 0) line = dilate(line, W, H, r);

    // 2. background: blank regions touching the edge, or bigger than a quarter of the sheet
    const blankLab = new Int32Array(N).fill(-1), stack = new Int32Array(N);
    const bgLab = [];
    let nb = 0;
    for (let s = 0; s < N; s++) {
      if (line[s] || blankLab[s] >= 0) continue;
      const lab = nb++;
      let sp = 0, edge = false, area = 0;
      stack[sp++] = s; blankLab[s] = lab;
      while (sp) {
        const i = stack[--sp], x = i % W, y = (i - x) / W;
        area++;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge = true;
        if (x > 0 && !line[i - 1] && blankLab[i - 1] < 0) { blankLab[i - 1] = lab; stack[sp++] = i - 1; }
        if (x < W - 1 && !line[i + 1] && blankLab[i + 1] < 0) { blankLab[i + 1] = lab; stack[sp++] = i + 1; }
        if (y > 0 && !line[i - W] && blankLab[i - W] < 0) { blankLab[i - W] = lab; stack[sp++] = i - W; }
        if (y < H - 1 && !line[i + W] && blankLab[i + W] < 0) { blankLab[i + W] = lab; stack[sp++] = i + W; }
      }
      bgLab[lab] = edge || area > N / 4 ? 1 : 0;
    }
    const bg = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (blankLab[i] >= 0 && bgLab[blankLab[i]]) bg[i] = 1;
    // A frame round the sheet is a line region that holds the background inside it: let it go
    // with the background, so it doesn't become one giant piece.
    // (Lines touching the background on both sides of the sheet are the frame.)
    const lab = new Int32Array(N).fill(-1), regions = [];
    for (let s = 0; s < N; s++) {
      if (bg[s] || lab[s] >= 0) continue;
      const id = regions.length;
      let sp = 0, area = 0, blank = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
      stack[sp++] = s; lab[s] = id;
      while (sp) {
        const i = stack[--sp], x = i % W, y = (i - x) / W;
        area++; if (!line[i]) blank++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && !bg[i - 1] && lab[i - 1] < 0) { lab[i - 1] = id; stack[sp++] = i - 1; }
        if (x < W - 1 && !bg[i + 1] && lab[i + 1] < 0) { lab[i + 1] = id; stack[sp++] = i + 1; }
        if (y > 0 && !bg[i - W] && lab[i - W] < 0) { lab[i - W] = id; stack[sp++] = i - W; }
        if (y < H - 1 && !bg[i + W] && lab[i + W] < 0) { lab[i + W] = id; stack[sp++] = i + W; }
      }
      regions.push({ id, start: s, area, blank, box: [x0, y0, x1, y1] });
    }
    for (const g of regions) {
      const [x0, y0, x1, y1] = g.box;
      // a frame: spans almost the whole sheet but holds almost no blank space of its own
      g.frame = x1 - x0 > 0.9 * W && y1 - y0 > 0.9 * H && g.blank < 0.05 * g.area;
    }

    const toMM = (pts) => pts.map(([x, y]) => [+(x / q).toFixed(1), +(y / q).toFixed(1)]);
    const shape = (g) => toMM(simplify(trace(lab, W, H, g.id, g.start), 0.6));
    return {
      W, H, q,
      // pieces enclosing at least minCM2 of blank paper (drops text, rulers and loose lines)
      find(minCM2 = 8) {
        const min = minCM2 * 100 * q * q;
        return regions.filter((g) => !g.frame && g.blank >= min).sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]).map(shape);
      },
      // the piece around a point in mm, or null on the background
      at(xMM, yMM) {
        const x = Math.round(xMM * q), y = Math.round(yMM * q);
        if (x < 0 || y < 0 || x >= W || y >= H) return null;
        const id = lab[y * W + x];
        if (id < 0 || regions[id].frame) return null;
        return shape(regions[id]);
      },
    };
  }

  // square dilation by r px, as two running-max passes
  function dilate(src, W, H, r) {
    const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      const o = y * W;
      let last = -1e9;
      for (let x = 0; x < W; x++) { if (src[o + x]) last = x; if (x - last <= r) tmp[o + x] = 1; }
      last = 1e9;
      for (let x = W - 1; x >= 0; x--) { if (src[o + x]) last = x; if (last - x <= r) tmp[o + x] = 1; }
    }
    for (let x = 0; x < W; x++) {
      let last = -1e9;
      for (let y = 0; y < H; y++) { if (tmp[y * W + x]) last = y; if (y - last <= r) out[y * W + x] = 1; }
      last = 1e9;
      for (let y = H - 1; y >= 0; y--) { if (tmp[y * W + x]) last = y; if (last - y <= r) out[y * W + x] = 1; }
    }
    return out;
  }

  // Outer edge of region `id`, walking along pixel edges with the region on the right, so the
  // result is a closed polygon round the region's pixels (holes ignored). Corners are points
  // between pixels; pixel (i, j) covers [i, i+1] x [j, j+1]. start: the region's first pixel in
  // reading order, so the pixel above it is outside and we can set off east along its top.
  function trace(lab, W, H, id, start) {
    const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H && lab[y * W + x] === id;
    const sx = start % W, sy = (start - sx) / W;
    let x = sx, y = sy, dx = 1, dy = 0;
    const pts = [[x, y]];
    for (let steps = 0; steps < 4 * W * H + 4; steps++) {
      // pixels either side of the next edge: left (dy, -dx), right (-dy, dx)
      const mx = x + dx / 2, my = y + dy / 2;
      const AL = inside(Math.floor(mx + dy / 2), Math.floor(my - dx / 2));
      const AR = inside(Math.floor(mx - dy / 2), Math.floor(my + dx / 2));
      let ndx = dx, ndy = dy;
      if (AL) { ndx = dy; ndy = -dx; }            // turn left
      else if (!AR) { ndx = -dy; ndy = dx; }      // turn right
      if (steps && x === sx && y === sy && ndx === 1 && ndy === 0) break;   // round, setting off east again
      if ((ndx !== dx || ndy !== dy) && steps) pts.push([x, y]);
      dx = ndx; dy = ndy; x += dx; y += dy;
    }
    return pts;
  }

  // Douglas-Peucker on a closed ring, tolerance in px
  function simplify(pts, tol) {
    if (pts.length < 8) return pts;
    const keep = new Uint8Array(pts.length);
    const far = (a, b) => {      // index of the point farthest from segment a-b, and its distance
      const [x0, y0] = pts[a], [x1, y1] = pts[b % pts.length], vx = x1 - x0, vy = y1 - y0, L = Math.hypot(vx, vy) || 1;
      let best = -1, bd = 0;
      for (let i = a + 1; i < b; i++) { const dd = Math.abs((pts[i][0] - x0) * vy - (pts[i][1] - y0) * vx) / L; if (dd > bd) { bd = dd; best = i; } }
      return [best, bd];
    };
    // split the ring at its first point and the point farthest from it
    let m = 0, md = 0;
    for (let i = 1; i < pts.length; i++) { const dd = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (dd > md) { md = dd; m = i; } }
    keep[0] = keep[m] = 1;
    const todo = [[0, m], [m, pts.length]];
    while (todo.length) {
      const [a, b] = todo.pop();
      const [i, dd] = far(a, b);
      if (i > 0 && dd > tol) { keep[i] = 1; todo.push([a, i], [i, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }

  // point in polygon (even-odd)
  function inPoly([x, y], poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  const box = (poly) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of poly) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    return [x0, y0, x1, y1];
  };

  // mm kept round a piece's shape when it is cut out of the sheet or hit by a tap
  const MARGIN = 1.5;
  // distance from a point to a closed polygon's edge
  function edgeDist([x, y], poly) {
    let best = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[j], [bx, by] = poly[i], vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy;
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / L)) : 0;
      best = Math.min(best, Math.hypot(x - ax - t * vx, y - ay - t * vy));
    }
    return best;
  }
  const hits = (p, poly) => inPoly(p, poly) || edgeDist(p, poly) <= MARGIN;
  // the piece's area with the margin, as a canvas path (fill it, or use it to mask)
  function pathOf(g, poly, k = 1) {
    g.beginPath();
    poly.forEach(([x, y], i) => (i ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k)));
    g.closePath();
  }
  function paintMask(g, poly, k = 1) {
    pathOf(g, poly, k);
    g.fill();
    g.lineWidth = 2 * MARGIN * k; g.lineJoin = "round"; g.stroke();
  }

  return { analyse, inPoly, box, dilate, trace, simplify, MARGIN, edgeDist, hits, pathOf, paintMask };
})();
