// Pleats Projector app. Everything inside #mat is laid out in millimetres; the
// calibration homography maps mat millimetres onto projector pixels.
"use strict";
(() => {
const { geo, store, render, projects } = PP;
const { t, tn } = PP.i18n;
// The panel can move into its own window (see "control window"), so look there too
let ctl = null;
const $ = (id) => document.getElementById(id) || (ctl && !ctl.closed ? ctl.document.getElementById(id) : null);
const MM = { cm: 10, in: 25.4 };
const body = document.body;

/* ================= state ================= */
const S = {
  cal: null,          // saved calibration: {unit, matW, matH, corners, screen:{w,h,fullscreen}, savedAt}
  edit: null,         // calibration being edited (same shape), null when projecting
  H: null, Hinv: null,
  pdf: null, pageNum: 1, occ: null, layerGroups: [],
  pat: { w: 0, h: 0, x: 0, y: 0, rot: 0, flip: false, scale: 1 },
  lines: {},          // measure lines per page / join: { key: [{a:[u,v], b:[u,v]}] } in unscaled pattern mm
  measuring: false,
  erase: {},          // hidden (already cut) areas per page / join: { key: [[[u,v], ...], ...] } in pattern mm
  erasing: false,     // false | "area" | "line"
  gone: [],           // keys of removed PDF lines (render.js), for the whole pattern, in the order removed
  strokes: [],        // the last render's paths, for clicking on a line
  pieces: {},         // per page / join: { list: [piece], gap, sig, sheet } (see "pieces")
  selPiece: null,     // id of the piece picked on the table
  view: { mode: "dark", color: "#ffe66d", weight: 0, grid: false, check: true },
  sel: -1, blank: false, warnDismissed: false,
};

const active = () => S.edit || S.cal;
const matMM = (c = active()) => ({ w: c.matW * MM[c.unit], h: c.matH * MM[c.unit] });
const screenNow = () => ({ w: innerWidth, h: innerHeight, fullscreen: !!document.fullscreenElement });

function defaultCorners(c) {
  const { w, h } = matMM(c);
  let s = Math.min(innerWidth * 0.7 / w, innerHeight * 0.7 / h);   // keeps the mat's aspect (PP #347)
  let x0 = (innerWidth - w * s) / 2;
  // on a narrow screen (a phone) the icon rail would cover the left corners: use the space beside it
  // (the rail may have been dragged to the right: then the free space is on its left)
  const rail = document.querySelector("#panel:not(.hidden) .rail"), rr = rail && rail.getBoundingClientRect();
  const onRight = rr && rr.left + rr.width / 2 > innerWidth / 2;
  const L = rr && !onRight ? rr.right + 16 : 0, R = rr && onRight ? rr.left - 16 : innerWidth;
  if ((x0 < L || x0 + w * s > R) && R - L > 100) {
    s = Math.min((R - L) * 0.8 / w, innerHeight * 0.7 / h);
    x0 = L + (R - L - w * s) / 2;
  }
  const y0 = (innerHeight - h * s) / 2;
  return [[x0, y0], [x0 + w * s, y0], [x0 + w * s, y0 + h * s], [x0, y0 + h * s]];
}
const clone = (o) => JSON.parse(JSON.stringify(o));

/* ================= lens correction (PP #436) ================= */
// Some projectors bend straight lines (barrel / pincushion). Four corners can't fix that, so
// the stage is warped by an SVG displacement filter: what shows at screen point q is what
// was laid out at p = q + d(q), with d radial around an optical centre. The centre's height
// is adjustable because many projectors throw off-axis.
const lensOf = (c = active()) => (c && c.lens) || { k: 0, cy: 0.5 };
function lensD([x, y], c) {
  const L = lensOf(c), W = innerWidth, H = innerHeight;
  if (!L.k || !W || !H) return [0, 0];       // no lens, or a window with no size yet
  const cx = W / 2, cy = L.cy * H, R2 = (W * W + H * H) / 4;
  const vx = x - cx, vy = y - cy, r2 = (vx * vx + vy * vy) / R2;
  return [L.k * vx * r2, L.k * vy * r2];
}
const visToLayout = (q, c) => { const d = lensD(q, c); return [q[0] + d[0], q[1] + d[1]]; };
function layoutToVis(p, c) {          // solve q + d(q) = p
  let q = p.slice();
  for (let i = 0; i < 8; i++) { const d = lensD(q, c); q = [p[0] - d[0], p[1] - d[1]]; }
  return q;
}
const screenToMat = (x, y) => geo.apply(S.Hinv, ...visToLayout([x, y]));
const matToScreen = (x, y) => layoutToVis(geo.apply(S.H, x, y));

let lensKey = "", lensTimer;
// Building the map takes ~0.1-0.4 s (PNG encode), so slider drags rebuild it once they pause
function applyLens() {
  const L = lensOf(), stage = $("stage");
  clearTimeout(lensTimer);
  if (!L.k) { stage.style.filter = ""; lensKey = ""; return; }
  const W = innerWidth, H = innerHeight, key = [L.k, L.cy, W, H].join();
  if (key === lensKey) return;
  if (lensKey) { lensTimer = setTimeout(() => buildLens(L, W, H, key), 120); return; }
  buildLens(L, W, H, key);
}
function buildLens(L, W, H, key) {
  lensKey = key;
  // full-size map: browsers don't interpolate a smaller one, which steps the lines
  const mw = Math.max(2, Math.round(W)), mh = Math.max(2, Math.round(H));
  let max = 0;
  const ds = new Float32Array(mw * mh * 2);
  for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) {
    const d = lensD([(i + 0.5) * W / mw, (j + 0.5) * H / mh]);
    ds[2 * (j * mw + i)] = d[0]; ds[2 * (j * mw + i) + 1] = d[1];
    max = Math.max(max, Math.abs(d[0]), Math.abs(d[1]));
  }
  const scale = 2 * max + 1;
  const cv = document.createElement("canvas"); cv.width = mw; cv.height = mh;
  const g = cv.getContext("2d"), img = g.createImageData(mw, mh);
  for (let n = 0; n < mw * mh; n++) {
    img.data[4 * n] = Math.round((ds[2 * n] / scale + 0.5) * 255);
    img.data[4 * n + 1] = Math.round((ds[2 * n + 1] / scale + 0.5) * 255);
    img.data[4 * n + 2] = 128; img.data[4 * n + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const f = $("lens"), fi = $("lensMap"), fd = $("lensDisp");
  for (const el of [f, fi]) { el.setAttribute("width", W); el.setAttribute("height", H); }
  fi.setAttribute("href", cv.toDataURL());
  fd.setAttribute("scale", scale);
  stage.style.filter = "url(#lens)";
}
function readLens() {
  if (!S.edit) return;
  S.edit.lens = { k: Math.max(-0.08, Math.min(0.08, parseFloat($("lensK").value) / 100 || 0)),
                  cy: Math.max(-0.5, Math.min(1.5, parseFloat($("lensCy").value) / 100)) };
  if (!Number.isFinite(S.edit.lens.cy)) S.edit.lens.cy = 0.5;
  setCorners(S.edit.corners);
}
function syncLensInputs() {
  const L = lensOf();
  $("lensK").value = +(L.k * 100).toFixed(1); $("lensCy").value = Math.round(L.cy * 100);
  $("lensKVal").textContent = L.k ? (L.k > 0 ? "+" : "") + (L.k * 100).toFixed(1) : "off";
}

/* ================= calibration ================= */
function setCorners(corners) {
  // Refuse crossed, concave or tiny shapes instead of blanking the grid (PP #360, #363)
  // The handles are where the corners are seen; the homography targets where they are laid out.
  const H = geo.isGoodQuad(corners) && geo.homography(
    [[0, 0], [matMM().w, 0], [matMM().w, matMM().h], [0, matMM().h]], corners.map((q) => visToLayout(q)));
  if (!H) { flashBad(); return false; }
  active().corners = corners;
  S.H = H; S.Hinv = geo.invert3(H);
  applyLens(); syncLensInputs();
  $("mat").style.transform = geo.cssMatrix(H);
  corners.forEach((p, i) => { handles[i].style.left = p[0] + "px"; handles[i].style.top = p[1] + "px"; });
  drawGrid(); drawCheck(); placeWarning();
  return true;
}
let badTimer;
function flashBad() {
  body.classList.add("bad-quad");
  $("calMsg").style.color = "";
  $("calMsg").textContent = t("Corners must stay in order: top-left, top-right, bottom-right, bottom-left.");
  clearTimeout(badTimer);
  badTimer = setTimeout(() => { body.classList.remove("bad-quad"); $("calMsg").textContent = ""; }, 1600);
}

function startCalibrating() {
  S.edit = clone(S.cal || { unit: "cm", matW: 90, matH: 60, corners: null });
  if (!S.edit.corners) S.edit.corners = defaultCorners(S.edit);
  $("matW").value = S.edit.matW; $("matH").value = S.edit.matH; $("unit").value = S.edit.unit;
  $("cancelCal").hidden = !S.cal;
  setMode(true);
  setCorners(S.edit.corners);
}
function saveCalibration() {
  // A window that opened hidden or tiny can leave corners that make no shape: never save those
  if (!S.edit || !geo.isGoodQuad(S.edit.corners)) {
    if (S.edit && innerWidth > 100 && innerHeight > 100) setCorners(defaultCorners(S.edit));
    flashBad(); return;
  }
  S.edit.screen = screenNow(); S.edit.savedAt = new Date().toISOString();
  S.cal = S.edit; S.edit = null; S.warnDismissed = false;
  store.set("calibration", S.cal);
  setMode(false);
  setCorners(S.cal.corners);
  if (S.pdf) renderPage();
}
// Named calibrations, e.g. "Dining table" and "Cutting table" (PP #398, #229)
const presets = () => store.get("presets", {});
function refreshPresets() {
  const sel = $("presetSel"), names = Object.keys(presets()).sort();
  sel.replaceChildren(...names.map((n) => new Option(n, n)));
  $("presetUse").disabled = $("presetDel").disabled = sel.disabled = !names.length;
  if (S.cal && S.cal.name && names.includes(S.cal.name)) sel.value = S.cal.name;
}
function savePreset() {
  const name = $("presetName").value.trim();
  if (!name || !S.edit) return;
  if (!geo.isGoodQuad(S.edit.corners)) { flashBad(); return; }
  S.edit.name = name;
  const all = presets();
  all[name] = Object.assign(clone(S.edit), { screen: screenNow(), savedAt: new Date().toISOString() });
  store.set("presets", all);
  $("presetName").value = "";
  saveCalibration();
  refreshPresets();
}
function usePreset() {
  const p = presets()[$("presetSel").value];
  if (!p || !S.edit) return;
  S.edit = clone(p);
  $("matW").value = p.matW; $("matH").value = p.matH; $("unit").value = p.unit;
  if (!setCorners(p.corners)) setCorners(defaultCorners(S.edit));
  // corners only fit the window size they were made at: say so instead of saving a wrong one
  const now = screenNow();
  $("calMsg").style.color = "";
  if (p.screen && (Math.abs(p.screen.w - now.w) > 2 || Math.abs(p.screen.h - now.h) > 2))
    $("calMsg").textContent = t("“{name}” was made at {was}; this window is {now}. Match that first, or re-check the corners.",
      { name: p.name, was: `${p.screen.w}×${p.screen.h}${p.screen.fullscreen ? t(" full screen") : ""}`, now: `${now.w}×${now.h}` });
}
function deletePreset() {
  const all = presets(), n = $("presetSel").value;
  if (!n) return;
  delete all[n]; store.set("presets", all); refreshPresets();
}
function cancelCalibration() {          // puts the previous calibration back (PP #436, #312)
  S.edit = null; setMode(false); setCorners(S.cal.corners);
}

/* ================= calibrating from a photo (PP #372) ================= */
// Dots at known pixels -> a photo of the table -> tap the 4 mat corners -> corner handles.
// The maths is in js/autocal.js. The photo is read in this page and never leaves it.
const PH = { dots: null, img: null, found: null, taps: [], drag: -1, off: [0, 0] };
const dotsOn = () => body.classList.contains("dots-on");
function showDots(on = !dotsOn()) {
  const el = document.getElementById("dots");          // always on the projector window
  if (on) {
    // outside #stage, so the lens filter doesn't move them: they sit at the same "seen" pixels as the handles
    const W = innerWidth, H = innerHeight, m = PP.autocal.markers(W, H), svg = el.querySelector("svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.innerHTML = m.pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${m.r}"/>`).join("");
    PH.dots = { pts: m.pts, screen: screenNow() };
  }
  if (!on) stopCamera();
  body.classList.toggle("dots-on", on); el.hidden = !on;
  $("dotsBtn").textContent = on ? t("Hide dots") : t("Show dots");
}
document.getElementById("dots").addEventListener("click", () => showDots(false));

// Taking the photo from this page (one phone does it all). A phone mirrors its whole screen to
// the projector, so any camera preview on the screen lands on the table and the camera films
// itself. So there is no preview: the screen shows only the dots, the camera runs unseen, and
// every few frames are searched for the dots. Once two frames in a row hold all 6, that frame
// is the photo. The count is written dimly on the table, where the person is looking.
let cam = null, camTimer = 0;
const camEl = (id) => document.getElementById(id);
async function startCamera() {
  if (!S.edit) return;
  try {
    cam = await navigator.mediaDevices.getUserMedia({ audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
  } catch (_) {
    $("calMsg").style.color = "";
    $("calMsg").textContent = t("The camera didn't start. Allow it for this page, or use the camera app with a second phone and “Choose photo”.");
    return;
  }
  showDots(true);
  const v = camEl("camVideo"); v.srcObject = cam; v.play().catch(() => {});
  camEl("cam").hidden = false; camMsg(0);
  const t0 = Date.now();
  let hits = 0;
  const look = () => {
    camTimer = 0;
    if (!cam) return;
    if (Date.now() - t0 > 60000) {
      showDots(false);
      $("calMsg").textContent = t("Couldn't see all 6 dots. Turn the room light on, step back so the whole mat is in view, and try again.");
      return;
    }
    const c = v.videoWidth ? frame(v, 1000) : null;
    if (c) {
      const { blobs } = PP.autocal.detect(c.getContext("2d").getImageData(0, 0, c.width, c.height));
      const ok = !!PP.autocal.match(PH.dots.pts, blobs).H;
      hits = ok ? hits + 1 : 0;
      if (hits >= 2) { usePhoto(frame(v, 2000)); return; }
      camMsg(ok ? 6 : Math.min(blobs.length, 5));
    }
    camTimer = setTimeout(look, 300);
  };
  camTimer = setTimeout(look, 800);                     // the camera settles its exposure first
}
function camMsg(n) {
  camEl("camMsg").textContent = t("Point the phone at the table so every dot is in view, and hold still · {n} of 6 dots seen · tap to stop", { n });
}
// one video frame on a canvas, at most `max` px on its long side
function frame(v, max) {
  const k = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement("canvas");
  c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  return c;
}
function stopCamera() {
  clearTimeout(camTimer); camTimer = 0;
  if (cam) cam.getTracks().forEach((t) => t.stop());
  cam = null;
  const v = camEl("camVideo"); v.srcObject = null; camEl("cam").hidden = true;
}

const photoOpen = () => !$("photoView").hidden;
function photoMsg(text, bad) { const m = $("photoMsg"); m.textContent = text; m.classList.toggle("bad", !!bad); }
async function openPhoto(file) {
  if (!S.edit) return;
  showDots(false);
  const url = URL.createObjectURL(file);
  let c;
  try {
    const im = new Image(); im.src = url; await im.decode();
    // one working copy for finding the dots, showing the photo and tapping: their pixels always agree
    const k = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight));
    c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
  } catch (_) {
    $("calMsg").textContent = t("Couldn't open that photo. Try a JPEG or PNG.");
    return;
  } finally { URL.revokeObjectURL(url); }
  usePhoto(c);
}
function usePhoto(c) {
  showDots(false);
  PH.img = c; PH.taps = []; PH.drag = -1;
  const dots = PH.dots || { pts: PP.autocal.markers(innerWidth, innerHeight).pts, screen: screenNow() };
  const { blobs } = PP.autocal.detect(c.getContext("2d").getImageData(0, 0, c.width, c.height));
  const r = PP.autocal.match(dots.pts, blobs);
  PH.found = r.H ? Object.assign(r, { screen: dots.screen }) : null;
  $("panel").classList.remove("hidden"); $("panel").classList.add("photo-mode"); $("photoView").hidden = false; placePanel();
  if (PH.found) photoMsg(t("Found the 6 dots. Now tap the 4 corners of the grid area, in any order. Drag a point to fine-tune it."));
  else if (r.error === "few") photoMsg(tn(r.found, "Found {n} bright spot, need the 6 dots. Retake it with every dot on the table and the room light on.", "Found {n} bright spots, need the 6 dots. Retake it with every dot on the table and the room light on."), true);
  else photoMsg(t("Something else bright is in the photo (a lamp, a window, glare), so the dots can't be told apart. Retake it without that."), true);
  updatePhotoButtons();
  requestAnimationFrame(() => drawPhoto());
}
function closePhoto() {
  $("photoView").hidden = true; $("panel").classList.remove("photo-mode"); placePanel();
  PH.img = null; PH.found = null; PH.taps = []; PH.drag = -1;
  $("photoFile").value = "";
}
function updatePhotoButtons() {
  $("photoUse").disabled = !(PH.found && PH.taps.length === 4);
  $("photoUndo").disabled = !PH.taps.length;
}
function photoFit() {
  const c = $("photoCanvas"), r = c.getBoundingClientRect(), img = PH.img;
  const k = Math.min(r.width / img.width, r.height / img.height);
  return { c, r, k, ox: (r.width - img.width * k) / 2, oy: (r.height - img.height * k) / 2 };
}
function drawPhoto(at) {
  if (!PH.img) return;
  const { c, r, k, ox, oy } = photoFit(), img = PH.img;
  const dpr = (c.ownerDocument.defaultView || window).devicePixelRatio || 1;
  c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
  const g = c.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.drawImage(img, ox, oy, img.width * k, img.height * k);
  const P = ([x, y]) => [ox + x * k, oy + y * k];
  if (PH.found) {
    g.strokeStyle = "#4cd964"; g.lineWidth = 2;
    PH.found.photo.forEach((p) => { const [x, y] = P(p); g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke(); });
  }
  if (PH.taps.length === 4) {
    g.strokeStyle = "rgba(255,59,107,.7)"; g.lineWidth = 1; g.beginPath();
    const ord = PH.taps.map((p) => P(p)), cx = ord.reduce((a, p) => a + p[0], 0) / 4, cy = ord.reduce((a, p) => a + p[1], 0) / 4;
    ord.sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
    ord.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke();
  }
  g.strokeStyle = "#ff3b6b"; g.fillStyle = "#ff3b6b"; g.lineWidth = 1.5; g.font = "12px sans-serif";
  PH.taps.forEach((p, i) => {
    const [x, y] = P(p);
    g.beginPath(); g.arc(x, y, 10, 0, 7); g.moveTo(x - 16, y); g.lineTo(x + 16, y); g.moveTo(x, y - 16); g.lineTo(x, y + 16); g.stroke();
    g.fillText(String(i + 1), x + 12, y - 12);
  });
  // magnifier while dragging a point: a finger hides the corner it is placing
  if (PH.drag >= 0) {
    const p = PH.taps[PH.drag], S0 = 160, z = Math.max(3 * k, 2), half = S0 / 2 / z;
    const lx = Math.round(P(p)[0] < r.width / 2 ? r.width - S0 - 8 : 8), ly = 8;   // whole pixels: a crisp frame
    g.save(); g.beginPath(); g.rect(lx, ly, S0, S0); g.clip();
    g.fillStyle = "#000"; g.fillRect(lx, ly, S0, S0);
    g.imageSmoothingEnabled = false;
    g.drawImage(img, p[0] - half, p[1] - half, 2 * half, 2 * half, lx, ly, S0, S0);
    g.strokeStyle = "#ff3b6b"; g.beginPath();
    g.moveTo(lx, ly + S0 / 2); g.lineTo(lx + S0, ly + S0 / 2); g.moveTo(lx + S0 / 2, ly); g.lineTo(lx + S0 / 2, ly + S0); g.stroke();
    g.restore(); g.strokeStyle = "#fff"; g.lineWidth = 2; g.strokeRect(lx, ly, S0, S0);
  }
}
function bindPhoto() {
  const c = $("photoCanvas");
  const toPhoto = (e) => { const { r, k, ox, oy } = photoFit(); return [(e.clientX - r.left - ox) / k, (e.clientY - r.top - oy) / k]; };
  c.addEventListener("pointerdown", (e) => {
    if (!PH.found) return;
    e.preventDefault();
    const p = toPhoto(e), { k } = photoFit();
    let i = -1, best = 24 / k;          // grab a point within 24 css px
    PH.taps.forEach((q, n) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < best) { best = d; i = n; } });
    if (i < 0) { if (PH.taps.length >= 4) return; PH.taps.push(p); i = PH.taps.length - 1; }
    PH.drag = i; PH.off = [PH.taps[i][0] - p[0], PH.taps[i][1] - p[1]];
    try { c.setPointerCapture(e.pointerId); } catch (_) {}
    drawPhoto(); updatePhotoButtons();
  });
  c.addEventListener("pointermove", (e) => {
    if (PH.drag < 0) return;
    const p = toPhoto(e);
    PH.taps[PH.drag] = [p[0] + PH.off[0], p[1] + PH.off[1]];
    drawPhoto();
  });
  const up = () => { if (PH.drag < 0) return; PH.drag = -1; drawPhoto(); updatePhotoButtons(); };
  c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
}
function usePhotoCorners() {
  if (!PH.found || PH.taps.length !== 4 || !S.edit) return;
  const corners = PP.autocal.cornersFromPhoto(PH.found.H, PH.taps);
  if (!corners || !geo.isGoodQuad(corners)) {
    photoMsg(t("Those taps don't make a usable shape on the screen. Check each point sits on a grid corner."), true);
    return;
  }
  const screen = PH.found.screen;
  closePhoto();
  if (!setCorners(corners)) return;
  const now = screenNow(), W = innerWidth, H = innerHeight;
  let msg = t("Corners set from the photo. Check them on the mat, nudge if needed, then Save."), ok = true;
  if (corners.some(([x, y]) => x < 0 || y < 0 || x > W || y > H)) msg += t(" Some corners are off the screen: the projection doesn't reach the whole mat.");
  if (Math.abs(screen.w - now.w) > 2 || Math.abs(screen.h - now.h) > 2) {
    msg = t("The dots were shown at {was}; this window is {now}. Show the dots and take the photo again at this size.", { was: `${screen.w}×${screen.h}`, now: `${now.w}×${now.h}` });
    ok = false;
  }
  $("calMsg").textContent = msg;
  $("calMsg").style.color = ok ? "var(--ok)" : "";
}

// Has the screen changed since calibrating? (PP #309, #280, #429, #203)
function mismatch() {
  if (!S.cal || S.edit || !S.cal.screen) return null;
  const was = S.cal.screen, now = screenNow();
  if (Math.abs(was.w - now.w) <= 2 && Math.abs(was.h - now.h) <= 2) return null;
  const fmt = (s) => `${s.w}×${s.h}${s.fullscreen ? t(" full screen") : t(" window")}`;
  return { was, now, text: t("Calibrated at {was}, now {now}.", { was: fmt(was), now: fmt(now) }), fsFix: was.fullscreen && !now.fullscreen };
}
// Width and height typed the wrong way round: the frame still lands on the sheet's corners, but
// everything on the table is stretched. Told by the scale in the middle of the mat: far from equal
// across and down, and close to equal with the sides swapped. A tilted projector alone stays below.
function sidesSwapped() {
  if (!S.edit || !S.H) return false;
  const { w, h } = matMM(), at = (x, y) => matToScreen(w / 2 + x, h / 2 + y), o = at(0, 0), a = at(1, 0), b = at(0, 1);
  const r = Math.log(Math.hypot(a[0] - o[0], a[1] - o[1]) / Math.hypot(b[0] - o[0], b[1] - o[1]));
  return Math.abs(r) > Math.log(1.4) && Math.abs(r + 2 * Math.log(w / h)) < Math.abs(r) / 2;
}
function placeSides() {
  const on = sidesSwapped(), e = S.edit;
  $("sidesWarn").hidden = !on;
  if (!on) return;
  $("sidesText").textContent = t("Width and height look swapped: the mat is set to {w} × {h}, but the corners make a {h} × {w} shape. Pieces will come out stretched.", { w: e.matW, h: e.matH });
  $("sidesSwap").textContent = t("Change to {w} × {h}", { w: e.matH, h: e.matW });
}
function placeWarning() {
  placeSides();
  const m = mismatch();
  body.classList.toggle("mismatch", !!m);
  const box = $("warn");
  $("warnDot").hidden = !m;
  $("panelWarn").hidden = !m;
  if (m) $("panelWarnText").textContent = m.text + t(" Sizes on the table are not reliable.");
  if (!m || S.warnDismissed) { box.hidden = true; drawCheck(); return; }
  $("warnText").textContent = m.text;
  $("warnFs").hidden = !m.fsFix;
  box.hidden = false;
  // centre of the mat, so it is on the table even if the projection spills over (PP #345)
  const { w, h } = matMM();
  let [x, y] = matToScreen(w / 2, h / 2);
  x = Math.min(Math.max(x, 170), innerWidth - 170); y = Math.min(Math.max(y, 80), innerHeight - 80);
  box.style.left = x + "px"; box.style.top = y + "px";
  drawCheck();
}

/* ================= grid + check square (SVG in mm) ================= */
const NS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}
function drawGrid() {
  const g = $("grid"), c = active(), { w, h } = matMM();
  g.innerHTML = ""; g.style.display = (S.edit || S.view.grid) ? "" : "none";
  g.setAttribute("width", w); g.setAttribute("height", h); g.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const step = MM[c.unit], major = c.unit === "cm" ? 5 : 6;
  const line = (x1, y1, x2, y2, k) => g.appendChild(svgEl("line", { x1, y1, x2, y2, class: k % major ? "minor" : "major" }));
  for (let k = 0; k * step <= w + 0.01; k++) line(k * step, 0, k * step, h, k);
  for (let k = 0; k * step <= h + 0.01; k++) line(0, k * step, w, k * step, k);
  g.appendChild(svgEl("rect", { x: 0, y: 0, width: w, height: h, class: "edge" }));
  if (S.edit) {        // diagonals: measure both with a tape to check the corners (PP #231, #140, #218)
    g.appendChild(svgEl("line", { x1: 0, y1: 0, x2: w, y2: h, class: "diag" }));
    g.appendChild(svgEl("line", { x1: w, y1: 0, x2: 0, y2: h, class: "diag" }));
    const d = Math.hypot(w, h);
    $("diagExpect").textContent = S.edit.unit === "in" ? (d / 25.4).toFixed(2) + t(" in") : (d / 10).toFixed(1) + t(" cm");
    $("diagUnit1").textContent = $("diagUnit2").textContent = t(S.edit.unit);
  }
}
// Measured diagonals on the table -> which corners to move, and roughly how far
function diagAdvice() {
  const u = MM[S.edit.unit], { w, h } = matMM(S.edit), D = Math.hypot(w, h);
  const d1 = parseFloat($("diag1").value) * u, d2 = parseFloat($("diag2").value) * u;
  const out = $("diagMsg");
  if (!(d1 > 0 && d2 > 0)) { out.textContent = ""; return; }
  const tol = Math.max(1, D * 0.001);    // 1 mm, or 0.1 % on big tables
  const px = screenPxPerMM();
  const say = (err, a, b) => Math.abs(err) <= tol ? "" :
    t(err > 0 ? "{a} ↔ {b} is {mm} mm too long: move both in along it about {px} px each. " : "{a} ↔ {b} is {mm} mm too short: move both out along it about {px} px each. ",
      { a: t(a), b: t(b), mm: Math.abs(err).toFixed(1), px: Math.max(1, Math.round(Math.abs(err) / 2 * px)) });
  const msg = say(d1 - D, "Top-left", "bottom-right") + say(d2 - D, "top-right", "bottom-left");
  out.textContent = msg || t("Both diagonals match: the corners are square.");
  out.style.color = msg ? "var(--accent)" : "var(--ok)";
}
function drawCheck() {
  const g = $("check");
  g.innerHTML = "";
  g.style.display = !S.edit && S.view.check ? "" : "none";
  g.classList.toggle("off", body.classList.contains("mismatch"));
  const x = 20, y = 20, s = 100;   // 10 cm square, 2 cm in from the mat corner
  g.setAttribute("width", 200); g.setAttribute("height", 200); g.setAttribute("viewBox", "0 0 200 200");
  g.appendChild(svgEl("rect", { x, y, width: s, height: s, fill: "none", "stroke-width": 0.8 }));
  for (let i = 0; i <= 10; i++) {
    const t = i % 5 === 0 ? 5 : 3;
    g.appendChild(svgEl("line", { x1: x + i * 10, y1: y, x2: x + i * 10, y2: y + t, "stroke-width": 0.6 }));
    g.appendChild(svgEl("line", { x1: x, y1: y + i * 10, x2: x + t, y2: y + i * 10, "stroke-width": 0.6 }));
  }
  const label = svgEl("text", { x: x + 2, y: y + s + 7, "font-size": 6, "font-family": "sans-serif" });
  label.textContent = body.classList.contains("mismatch") ? t("10 cm? recalibrate") : t("10 cm");
  g.appendChild(label);
}

/* ================= corner handles ================= */
const handles = ["top-left", "top-right", "bottom-right", "bottom-left"].map((name, i) => {
  const h = document.createElement("div");
  h.className = "handle"; h.innerHTML = `<span>${t(name)}</span>`;
  h.addEventListener("pointerdown", (e) => {
    e.preventDefault(); e.stopPropagation();
    selectHandle(i); h.setPointerCapture(e.pointerId);
    const c0 = active().corners[i], ox = e.clientX - c0[0], oy = e.clientY - c0[1];
    const move = (ev) => {
      const next = active().corners.map((p) => p.slice());
      next[i] = [ev.clientX - ox, ev.clientY - oy];
      setCorners(next);
    };
    const up = () => { h.removeEventListener("pointermove", move); h.removeEventListener("pointerup", up); };
    h.addEventListener("pointermove", move); h.addEventListener("pointerup", up);
  });
  document.body.appendChild(h);
  return h;
});
function selectHandle(i) { S.sel = i; handles.forEach((h, k) => h.classList.toggle("sel", k === i)); }

/* ================= pattern placement ================= */
// Pattern mm (as in the PDF) <-> mat mm. The CSS transform below and these two must agree.
function patToMat([u, v], p = S.pat) {
  const cx = p.w / 2, cy = p.h / 2, a = p.rot * Math.PI / 180, s = p.scale || 1;
  const dx = (u - cx) * s * (p.flip ? -1 : 1), dy = (v - cy) * s;
  return [p.x + cx + Math.cos(a) * dx - Math.sin(a) * dy, p.y + cy + Math.sin(a) * dx + Math.cos(a) * dy];
}
function matToPat([mx, my], p = S.pat) {
  const cx = p.w / 2, cy = p.h / 2, a = p.rot * Math.PI / 180, s = p.scale || 1;
  const X = mx - p.x - cx, Y = my - p.y - cy;
  const dx = Math.cos(a) * X + Math.sin(a) * Y, dy = -Math.sin(a) * X + Math.cos(a) * Y;
  return [dx / (s * (p.flip ? -1 : 1)) + cx, dy / s + cy];
}
function updatePattern() {
  const p = S.pat, cx = p.w / 2, cy = p.h / 2, s = p.scale || 1;
  $("pattern").style.transform =
    `translate(${p.x}px, ${p.y}px) translate(${cx}px, ${cy}px) rotate(${p.rot}deg) scale(${p.flip ? -s : s}, ${s}) translate(${-cx}px, ${-cy}px)`;
  syncScaleInput(); syncRotInput();
  drawMeasure(); drawErase();
  drawMini();
  saveState();
}
// Free rotation about the middle of the mat: the pattern point there stays put, so a piece
// moved to the middle turns in place instead of swinging off the table.
function setRot(deg, pivot) {
  if (!isFinite(deg) || !S.pat.w) return;
  if (!pivot) { const { w, h } = matMM(); pivot = [w / 2, h / 2]; }
  const u = matToPat(pivot);
  S.pat.rot = deg;
  const m = patToMat(u);
  S.pat.x += pivot[0] - m[0]; S.pat.y += pivot[1] - m[1];
  updatePattern();
}
const normDeg = (d) => { d = ((d % 360) + 360) % 360; return d > 180 ? d - 360 : d; };
function syncRotInput() {
  const el = $("rotDeg"), pc = selPiece();
  if (el && el.ownerDocument.activeElement !== el) el.value = +normDeg(pc ? pc.rot : S.pat.rot).toFixed(1);
}
function resetPosition() {     // position, rotation and mirror (PP #409)
  const { w, h } = matMM();
  Object.assign(S.pat, { x: (w - S.pat.w) / 2, y: (h - S.pat.h) / 2, rot: 0, flip: false });
  updatePattern();
}

/* ================= scale (PP #376, #355, #427, #248) ================= */
// In percent, about the centre of the mat: the pattern point under the mat centre stays put.
const MIN_SCALE = 0.1, MAX_SCALE = 4;
function setScale(next) {
  if (!(next > 0) || !S.pat.w) return;
  next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next));
  const { w, h } = matMM(), centre = [w / 2, h / 2];
  const u = matToPat(centre);
  S.pat.scale = next;
  const moved = patToMat(u);
  S.pat.x += centre[0] - moved[0]; S.pat.y += centre[1] - moved[1];
  updatePattern();
  renderPage();     // redraw at the new size so magnified lines stay sharp
}
function syncScaleInput() {
  const pct = +((S.pat.scale || 1) * 100).toFixed(2), el = $("scale");
  if (el && el.ownerDocument.activeElement !== el) el.value = pct;
  const warn = $("scaleWarn"); if (warn) warn.hidden = pct === 100;
}

/* ================= measure (PP #361, #403, #249, #370, #381, #301, #378) ================= */
// Lines live in pattern millimetres, so they move, rotate and scale with the pattern and
// are saved with the project. Lengths are read in mat millimetres, never screen pixels.
const lineKey = () => (S.stitch ? "stitch" : "p" + S.pageNum);
const curLines = () => (S.lines[lineKey()] = S.lines[lineKey()] || []);
const unitMM = () => MM[(S.cal || active()).unit];
const fmtLen = (mm) => S.cal && S.cal.unit === "in" ? (mm / 25.4).toFixed(2) + "″" : (mm / 10).toFixed(1) + t(" cm");
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const tableLen = (l) => dist(l.a, l.b) * (S.pat.scale || 1);      // what a tape measure on the table reads

function drawMeasure() {
  const g = $("measure");
  if (!g) return;
  g.innerHTML = "";
  if (!S.pdf || S.edit) { buildLineList(); return; }
  curLines().forEach((l, i) => {
    const A = patToMat(l.a), B = patToMat(l.b);
    g.appendChild(svgEl("line", { x1: A[0], y1: A[1], x2: B[0], y2: B[1], class: "m-line" }));
    for (const P of [A, B]) g.appendChild(svgEl("circle", { cx: P[0], cy: P[1], r: 2.5, class: "m-end" }));
    const t = svgEl("text", { x: (A[0] + B[0]) / 2 + 4, y: (A[1] + B[1]) / 2 - 4, class: "m-label" });
    t.textContent = `${i + 1}: ${fmtLen(tableLen(l))}`;
    g.appendChild(t);
  });
  buildLineList();
}
let listSig = "";
function buildLineList() {
  const box = $("lines");
  if (!box) return;
  const lines = S.pdf ? curLines() : [];
  const sig = lines.map((l) => tableLen(l).toFixed(3)).join(",") + "|" + (S.cal && S.cal.unit);
  if (sig === listSig && box.childElementCount === lines.length) return;   // don't rebuild under the user's cursor
  listSig = sig;
  const d = box.ownerDocument, u = S.cal && S.cal.unit === "in" ? "in" : "cm";
  box.replaceChildren(...lines.map((l, i) => {
    const row = d.createElement("div"); row.className = "row line-row";
    const len = Object.assign(d.createElement("input"), { type: "number", min: "0", step: "0.1",
      value: +(tableLen(l) / unitMM()).toFixed(2), title: t("Type a length: the line keeps its direction") });
    len.setAttribute("aria-label", t("Line {i} length", { i: i + 1 }));
    len.onchange = () => setLineLength(i, parseFloat(len.value) * unitMM());
    const scale = Object.assign(d.createElement("button"), { className: "btn small", textContent: t("Is really…"),
      title: t("Type the true length of this line to correct the pattern's scale") });
    scale.onclick = () => {
      const v = parseFloat(len.value);
      len.focus();
      row.querySelector(".fix")?.remove();
      const fix = d.createElement("div"); fix.className = "row fix";
      const inp = Object.assign(d.createElement("input"), { type: "number", min: "0", step: "0.1", value: v });
      inp.setAttribute("aria-label", t("True length"));
      const ok = Object.assign(d.createElement("button"), { className: "btn small primary", textContent: t("Set scale") });
      ok.onclick = () => scaleFromLine(i, parseFloat(inp.value) * unitMM());
      fix.append(d.createTextNode(t("True length") + " "), inp, d.createTextNode(" " + t(u) + " "), ok);
      row.after(fix); inp.focus(); inp.select();
    };
    const del = Object.assign(d.createElement("button"), { className: "btn small", textContent: "✕", title: t("Delete line") });
    del.onclick = () => { curLines().splice(i, 1); listSig = ""; drawMeasure(); saveState(); };
    row.append(d.createTextNode(`${i + 1}`), len, d.createTextNode(u), scale, del);
    return row;
  }));
}
// (a) set the line to this length on the table, keeping its start and direction
function setLineLength(i, mm) {
  const l = curLines()[i], cur = tableLen(l);
  if (!(mm > 0) || !(cur > 0)) { listSig = ""; drawMeasure(); return; }
  const k = mm / cur;
  l.b = [l.a[0] + (l.b[0] - l.a[0]) * k, l.a[1] + (l.b[1] - l.a[1]) * k];
  listSig = ""; drawMeasure(); saveState();
}
// (b) this line should measure mm on the table: rescale the whole pattern
function scaleFromLine(i, mm) {
  const l = curLines()[i], cur = tableLen(l);
  if (!(mm > 0) || !(cur > 0)) return;
  listSig = "";
  setScale((S.pat.scale || 1) * mm / cur);
}
function setMeasuring(on) {
  if (on && piecesOn()) { status(t("Measure works on the whole sheet: tick “Show the whole sheet” in Pieces first")); on = false; }
  S.measuring = on;
  body.classList.toggle("measuring", on);
  const b = $("measureBtn"); if (b) b.classList.toggle("primary", on);
  if (on) showFly("measure");     // the line list and its inputs live there
}
// Pointer on the stage in measure mode: grab an end within ~24 screen px, else draw a new line
function measurePointer(e) {
  const st = $("stage");
  const toPat = (ev) => matToPat(screenToMat(ev.clientX, ev.clientY));
  const lines = curLines();
  let hit = null, best = 24;
  lines.forEach((l, i) => ["a", "b"].forEach((end) => {
    const [sx, sy] = matToScreen(...patToMat(l[end]));
    const d = Math.hypot(sx - e.clientX, sy - e.clientY);
    if (d < best) { best = d; hit = { l, end, other: end === "a" ? "b" : "a" }; }
  }));
  if (!hit) {
    const p = toPat(e), l = { a: p, b: p.slice() };
    lines.push(l); hit = { l, end: "b", other: "a", fresh: true };
  }
  st.setPointerCapture(e.pointerId);
  const move = (ev) => {
    let p = toPat(ev);
    if (ev.shiftKey) {        // 15° steps as seen on the table
      const A = patToMat(hit.l[hit.other]), P = patToMat(p);
      const ang = Math.round(Math.atan2(P[1] - A[1], P[0] - A[0]) / (Math.PI / 12)) * (Math.PI / 12), r = dist(A, P);
      p = matToPat([A[0] + r * Math.cos(ang), A[1] + r * Math.sin(ang)]);
    }
    hit.l[hit.end] = p; listSig = ""; drawMeasure();
  };
  const up = () => {
    st.removeEventListener("pointermove", move); st.removeEventListener("pointerup", up);
    if (tableLen(hit.l) < 1) lines.splice(lines.indexOf(hit.l), 1);      // a tap, not a line
    listSig = ""; drawMeasure(); saveState();
  };
  st.addEventListener("pointermove", move); st.addEventListener("pointerup", up);
}

/* ================= hide cut pieces ================= */
// Draw around a piece that's already cut: the area is covered in the paper colour, so the
// table shows only what's left. Shapes live in pattern mm like the measure lines.
const curErase = () => (S.erase[lineKey()] = S.erase[lineKey()] || []);
const eraseFill = () => (S.view.mode === "one" ? "#000" : "#fff");   // white turns black under the dark-mode invert
const eraseSvg = svgEl("svg", { id: "erase" });
function drawErase(live) {
  const p = S.pat;
  eraseSvg.setAttribute("width", p.w); eraseSvg.setAttribute("height", p.h);
  eraseSvg.setAttribute("viewBox", `0 0 ${p.w || 1} ${p.h || 1}`);
  const shapes = S.pdf ? curErase() : [];
  eraseSvg.replaceChildren(...shapes.concat(live ? [live] : []).map((pts) =>
    svgEl("polygon", { points: pts.map((q) => q.join(",")).join(" "), fill: eraseFill(), class: pts === live ? "live" : "" })));
  syncEraseButtons();
}
// what = "area" (draw around), "line" (tap a line), or false
function setErasing(what) {
  if (what === "area" && piecesOn()) { status(t("Hide an area works on the whole sheet: tick “Show the whole sheet” in Pieces first")); what = false; }
  if (what) setMeasuring(false);
  S.erasing = what || false;
  body.classList.toggle("erasing", !!what);
  const a = $("eraseBtn"), l = $("lineDelBtn");
  if (a) a.classList.toggle("primary", what === "area");
  if (l) l.classList.toggle("primary", what === "line");
  if (what) showFly("erase");
}
const undoStack = [];     // "area" | "line", this session; Undo takes back the last one
function syncEraseButtons() {
  if (!$("eraseUndo")) return;
  const any = (S.pdf && curErase().length) || S.gone.length;
  $("eraseUndo").disabled = $("eraseClear").disabled = !any;
}
function undoErase() {
  let kind = undoStack.pop();
  if (!kind) kind = S.gone.length ? "line" : "area";
  if (kind === "line") { if (S.gone.pop()) renderPage(); }
  else curErase().pop();
  drawErase(); drawMini(); saveState();
}
function showAllErased() {
  S.erase[lineKey()] = []; undoStack.length = 0;
  const had = S.gone.length; S.gone = [];
  if (had) renderPage();
  drawErase(); drawMini(); saveState();
}
// The PDF line nearest the pointer, within about 14 screen px (a fingertip on the mirrored phone)
const segDist = (p, a, b) => {
  const vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy);
};
function lineAt(x, y, px = 14) {
  let P = screenToSheet(x, y), Q = screenToSheet(x + 1, y);
  const pc = pieceAtSheet(P);
  if (pc) {      // on the mirrored half of a piece cut on the fold, look at the matching place on the piece
    const u = sheetToPiece(pc, P), l = pieceLocal(pc, P), mirrored = l[0] !== u[0] || l[1] !== u[1];
    P = l; Q = sheetToPiece(pc, Q); if (mirrored) Q = mirrorPt(pc, Q);
  }
  let best = px * (Math.hypot(Q[0] - P[0], Q[1] - P[1]) || 0.1), hit = null;
  for (const tile of S.strokes) {
    const p = [P[0] - tile.dx, P[1] - tile.dy];
    if (tile.clip) { const [cx, cy, cw, ch] = tile.clip; if (P[0] < cx || P[1] < cy || P[0] > cx + cw || P[1] > cy + ch) continue; }
    for (const s of tile) for (const raw of s.path) {
      const poly = (s.flat = s.flat || new Map()).get(raw) || s.flat.set(raw, render.flattenPath(raw)).get(raw);
      if (!poly.length) continue;
      if (poly.length === 1 && segDist(p, poly[0], poly[0]) < best) { best = segDist(p, poly[0], poly[0]); hit = s.key; }
      for (let i = 1; i < poly.length; i++) { const d = segDist(p, poly[i - 1], poly[i]); if (d <= best) { best = d; hit = s.key; } }
    }
  }
  return hit;
}
function lineDelPointer(e) {
  const key = lineAt(e.clientX, e.clientY);
  if (!key || S.gone.includes(key)) { status(t("No line there: tap right on a line")); return; }
  S.gone.push(key); undoStack.push("line");
  renderPage(); syncEraseButtons(); saveState();
}
function erasePointer(e) {
  const st = $("stage"), toPat = (ev) => matToPat(screenToMat(ev.clientX, ev.clientY));
  const pts = [toPat(e)];
  try { st.setPointerCapture(e.pointerId); } catch (_) {}
  const move = (ev) => { pts.push(toPat(ev)); drawErase(pts); };
  const up = () => {
    st.removeEventListener("pointermove", move); st.removeEventListener("pointerup", up); st.removeEventListener("pointercancel", up);
    // a tap or a scribble with no area is not a shape
    let a = 0; for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; a += x0 * y1 - x1 * y0; }
    if (pts.length > 2 && Math.abs(a) / 2 * (S.pat.scale || 1) ** 2 > 25) undoStack.push("area"), curErase().push(pts.map(([u, v]) => [+u.toFixed(1), +v.toFixed(1)]));
    drawErase(); drawMini(); saveState();
  };
  st.addEventListener("pointermove", move); st.addEventListener("pointerup", up); st.addEventListener("pointercancel", up);
}

/* ================= pieces: each marked piece moves on its own ================= */
// A piece is an outline on the sheet (sheet mm, from PP.pieces or drawn round) plus where it has
// been moved to: dx, dy (sheet mm), rot (degrees, about its centre c) and flip. It is shown as
// its own canvas, cut out of the rendered sheet with a small margin, inside #pattern, so the
// whole-pattern transform still applies on top. The pieces belong to one layout of the sheet
// (sig): if the pages are joined differently later they no longer fit and are set aside.
const pieceLayer = Object.assign(document.createElement("div"), { id: "pieceLayer" });
const pieceEls = new Map();
const layoutSig = () => {
  if (!S.stitch) return lineKey();
  const { joinLines, ...lay } = stitchLayout(S.stitch);     // joined lines don't move anything
  return JSON.stringify([stitchPages(S.stitch), lay]);
};
const curPieces = () => S.pieces[lineKey()] || null;
const piecesOn = () => { const e = curPieces(); return !!(e && e.list.length && !e.sheet && e.sig === layoutSig()); };
const selPiece = () => (piecesOn() && curPieces().list.find((p) => p.id === S.selPiece)) || null;
function newPiece(poly, list) {
  const [x0, y0, x1, y1] = PP.pieces.box(poly);
  const id = (list.reduce((m, p) => Math.max(m, p.id), 0) || 0) + 1;
  return { id, poly, c: [+((x0 + x1) / 2).toFixed(1), +((y0 + y1) / 2).toFixed(1)], dx: 0, dy: 0, rot: 0, flip: false, show: true, cut: false };
}
// piece outline point (sheet mm, as marked) <-> where it is now (sheet mm). The CSS in placePieces agrees.
function pieceToSheet(pc, [u, v]) {
  const a = pc.rot * Math.PI / 180, f = pc.flip ? -1 : 1, x = (u - pc.c[0]) * f, y = v - pc.c[1];
  return [pc.c[0] + pc.dx + Math.cos(a) * x - Math.sin(a) * y, pc.c[1] + pc.dy + Math.sin(a) * x + Math.cos(a) * y];
}
function sheetToPiece(pc, [X, Y]) {
  const a = pc.rot * Math.PI / 180, f = pc.flip ? -1 : 1, x0 = X - pc.c[0] - pc.dx, y0 = Y - pc.c[1] - pc.dy;
  return [pc.c[0] + (Math.cos(a) * x0 + Math.sin(a) * y0) * f, pc.c[1] - Math.sin(a) * x0 + Math.cos(a) * y0];
}
// A piece cut on the fold shows its other half too: its outline mirrored about the fold line.
// Reflecting twice is no change, so the same function maps both ways.
function mirrorPt(pc, [u, v]) {
  const [[ax, ay], [bx, by]] = pc.fold, vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy || 1;
  const t = ((u - ax) * vx + (v - ay) * vy) / L, fx = ax + t * vx, fy = ay + t * vy;
  return [2 * fx - u, 2 * fy - v];
}
// where on the piece (as marked) a sheet point is, through the mirrored half if that's where it is
function pieceLocal(pc, P) {
  const u = sheetToPiece(pc, P);
  if (PP.pieces.hits(u, pc.poly) || !pc.fold) return u;
  const m = mirrorPt(pc, u);
  return PP.pieces.hits(m, pc.poly) ? m : u;
}
// the topmost shown piece under a sheet point
function pieceAtSheet(P) {
  if (!piecesOn()) return null;
  const list = curPieces().list;
  for (let i = list.length - 1; i >= 0; i--) {
    const pc = list[i];
    if (pc.show && PP.pieces.hits(pieceLocal(pc, P), pc.poly)) return pc;
  }
  return null;
}
const screenToSheet = (x, y) => matToPat(screenToMat(x, y));
// Cut every piece out of the freshly rendered sheet
const mirrorEls = new Map();
const pieceGuide = svgEl("svg", { id: "pieceGuide" });
function buildPieces(base = $("pattern").querySelector("canvas:not(.piece):not(.piece-mirror)")) {
  pieceLayer.replaceChildren(); pieceEls.clear(); mirrorEls.clear();
  const on = piecesOn();
  body.classList.toggle("pieces-on", on);
  const wMM = base ? parseFloat(base.style.width) : 0;     // S.pat.w may not be set yet on the first render
  if (on && wMM) {
    const q = base.width / wMM, M = PP.pieces.MARGIN;
    for (const pc of curPieces().list) {
      const [x0, y0, x1, y1] = PP.pieces.box(pc.poly), bx = x0 - M, by = y0 - M, bw = x1 - x0 + 2 * M, bh = y1 - y0 + 2 * M;
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.ceil(bw * q)); c.height = Math.max(1, Math.ceil(bh * q));
      const g = c.getContext("2d");
      g.drawImage(base, -bx * q, -by * q);
      g.globalCompositeOperation = "destination-in";
      g.translate(-bx * q, -by * q);
      PP.pieces.paintMask(g, pc.poly, q);
      c.className = "piece";
      Object.assign(c.style, { left: bx + "px", top: by + "px", width: bw + "px", height: bh + "px",
        transformOrigin: `${pc.c[0] - bx}px ${pc.c[1] - by}px` });
      pieceEls.set(pc.id, c);
      pieceLayer.append(c);
      if (pc.fold) {
        const m = document.createElement("canvas");
        m.width = c.width; m.height = c.height; m.getContext("2d").drawImage(c, 0, 0);
        m.className = "piece-mirror"; m.style.cssText = c.style.cssText;
        mirrorEls.set(pc.id, m);
        pieceLayer.append(m);
      }
    }
    pieceLayer.append(pieceGuide);
  }
  placePieces();
  buildPieceList();
}
function placePieces() {
  if (!piecesOn()) { drawMini(); return; }
  for (const pc of curPieces().list) {
    const el = pieceEls.get(pc.id);
    if (!el) continue;
    const t = `translate(${pc.dx}px, ${pc.dy}px) rotate(${pc.rot}deg) scaleX(${pc.flip ? -1 : 1})`;
    el.style.transform = t;
    const m = mirrorEls.get(pc.id);
    if (m) {      // the same, then reflected about the fold (in the piece's own frame, from its centre)
      const [[ax, ay], [bx, by]] = pc.fold, px = ax - pc.c[0], py = ay - pc.c[1], th = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
      m.style.transform = `${t} translate(${px}px, ${py}px) rotate(${th}deg) scaleY(-1) rotate(${-th}deg) translate(${-px}px, ${-py}px)`;
    }
    for (const e of m ? [el, m] : [el]) {
      e.hidden = !pc.show;
      e.classList.toggle("sel", pc.id === S.selPiece);
      e.classList.toggle("cut", !!pc.cut);
    }
  }
  drawGuides();
  syncRotInput();
  drawMini();
}
// The picked piece's grainline runs right across the table, to measure to the selvedge from;
// a fold line is drawn where the two halves meet.
function drawGuides(live) {
  const out = [], L = 4000;
  const line = (a, b, cls) => out.push(svgEl("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: cls }));
  for (const pc of piecesOn() ? curPieces().list : []) {
    if (!pc.show) continue;
    if (pc.fold) line(pieceToSheet(pc, pc.fold[0]), pieceToSheet(pc, pc.fold[1]), "fold");
    if (pc.grain && pc.id === S.selPiece) {
      const a = pieceToSheet(pc, pc.grain[0]), b = pieceToSheet(pc, pc.grain[1]), n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const ux = (b[0] - a[0]) / n * L, uy = (b[1] - a[1]) / n * L;
      line([a[0] - ux, a[1] - uy], [a[0] + ux, a[1] + uy], "grain");
    }
  }
  const pc = !S.pieceTool && selPiece();
  if (pc && pc.show) {      // the picked piece: a frame, and a handle on a stem to turn it by
    const f = pieceFrame(pc);
    out.push(svgEl("polygon", { points: f.corners.map((p) => p.join(",")).join(" "), class: "frame" }));
    line(f.top, f.knob, "stem");
    out.push(svgEl("circle", { cx: f.knob[0], cy: f.knob[1], r: f.r, class: "knob" }));
  }
  if (live) line(live[0], live[1], "live");
  pieceGuide.replaceChildren(...out);
}
const sheetToScreen = (p) => matToScreen(...patToMat(p));
// The frame round a piece (and its mirrored half), turned with it, in sheet mm. The handle sits
// above the frame's top edge, a fixed distance on screen so it stays finger-sized at any zoom.
function pieceFrame(pc) {
  const pts = pc.fold ? pc.poly.concat(pc.poly.map((q) => mirrorPt(pc, q))) : pc.poly;
  const M = 2 * PP.pieces.MARGIN, [x0, y0, x1, y1] = PP.pieces.box(pts), mid = [(x0 + x1) / 2, (y0 + y1) / 2];
  const C = pieceToSheet(pc, mid), s = sheetToScreen(C), s1 = screenToSheet(s[0] + 1, s[1]);
  const k = Math.hypot(s1[0] - C[0], s1[1] - C[1]) || 1;      // mm per screen px near the piece
  const at = (q) => pieceToSheet(pc, q);
  return { mid, C, corners: [[x0 - M, y0 - M], [x1 + M, y0 - M], [x1 + M, y1 + M], [x0 - M, y1 + M]].map(at),
           top: at([mid[0], y0 - M]), knob: at([mid[0], y0 - M - 30 * k]), r: 9 * k };
}
// is a screen point on the picked piece's turn handle?
function onKnob(x, y) {
  const pc = !S.pieceTool && selPiece();
  if (!pc || !pc.show) return false;
  const k = sheetToScreen(pieceFrame(pc).knob);
  return Math.hypot(k[0] - x, k[1] - y) <= 22;
}
// Drag the handle round the frame's centre to turn the piece; the centre stays put.
// Near square it snaps straight; Shift turns in 15° steps.
function knobPointer(e) {
  const st = $("stage"), pc = selPiece(), f = pieceFrame(pc), r0 = pc.rot;
  const ang = (ev) => { const p = screenToSheet(ev.clientX, ev.clientY); return Math.atan2(p[1] - f.C[1], p[0] - f.C[0]) * 180 / Math.PI; };
  const a0 = ang(e);
  try { st.setPointerCapture(e.pointerId); } catch (_) {}
  st.classList.add("turning");
  const move = (ev) => {
    const r = r0 + normDeg(ang(ev) - a0);
    pc.rot = +normDeg(ev.shiftKey ? Math.round(r / 15) * 15 : snapRight(r)).toFixed(1);
    const m = pieceToSheet(pc, f.mid);
    pc.dx += f.C[0] - m[0]; pc.dy += f.C[1] - m[1];
    pieceChanged();
  };
  const up = () => {
    st.removeEventListener("pointermove", move); st.removeEventListener("pointerup", up); st.removeEventListener("pointercancel", up);
    st.classList.remove("turning");
  };
  st.addEventListener("pointermove", move); st.addEventListener("pointerup", up); st.addEventListener("pointercancel", up);
}
function pieceChanged() { placePieces(); saveState(); }
// the Move controls work on the picked piece, or the whole pattern when none is picked
function turnBy(deg) {
  const pc = selPiece();
  if (pc) { pc.rot = +(pc.rot + deg).toFixed(2); pieceChanged(); } else setRot(S.pat.rot + deg);
}
function pickPiece(pc) {
  S.selPiece = pc ? pc.id : null;
  placePieces(); buildPieceList();
}
// The PDF's own straight line under a tap, or along a drag, in the piece's frame (sheet mm as
// marked). Snapping to the drawn line puts the fold exactly on the edge, not a fingertip off it.
function straightLine(a, b, tol) {
  const drag = Math.hypot(b[0] - a[0], b[1] - a[1]) > 4, dir = Math.atan2(b[1] - a[1], b[0] - a[0]);
  let best = null, bestD = tol;
  for (const tile of S.strokes) for (const s of tile) for (const raw of s.path) {
    const poly = (s.flat = s.flat || new Map()).get(raw) || s.flat.set(raw, render.flattenPath(raw)).get(raw);
    for (let i = 1; i < poly.length; i++) {
      const p = [poly[i - 1][0] + tile.dx, poly[i - 1][1] + tile.dy], q = [poly[i][0] + tile.dx, poly[i][1] + tile.dy];
      if (tile.clip) { const [cx, cy, cw, ch] = tile.clip, m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; if (m[0] < cx || m[1] < cy || m[0] > cx + cw || m[1] > cy + ch) continue; }
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 8) continue;
      let d;
      if (drag) {
        let da = Math.abs(normDeg((Math.atan2(q[1] - p[1], q[0] - p[0]) - dir) * 180 / Math.PI)); da = Math.min(da, 180 - da);
        if (da > 5) continue;
        d = (segDist(p, a, b) + segDist(q, a, b) + segDist(a, p, q) + segDist(b, p, q)) / 4;
      } else d = segDist(a, p, q);
      if (d < bestD || (d === bestD && best && len > best.len)) { bestD = d; best = { p, q, len }; }
    }
  }
  if (!best) return drag ? [a, b] : null;
  if (!drag) return [best.p, best.q];
  // the drawn line, as long as the drag
  const { p, q, len } = best, ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
  const at = (r) => { const t = (r[0] - p[0]) * ux + (r[1] - p[1]) * uy; return [p[0] + t * ux, p[1] + t * uy]; };
  return [at(a), at(b)];
}
const round2 = (pt) => pt.map((v) => +v.toFixed(2));
// Grainline on the table: turn the piece so its grainline lies along the table's length,
// across it, or on the bias. Measured on the mat, so turning or mirroring the whole pattern counts.
function alignGrain(pc, how = "along") {
  if (!pc || !pc.grain) return;
  const a = patToMat(pieceToSheet(pc, pc.grain[0])), b = patToMat(pieceToSheet(pc, pc.grain[1]));
  const { w, h } = matMM(), base = w >= h ? 0 : 90;
  const target = base + { along: 0, across: 90, bias: 45 }[how];
  let d = normDeg(target - Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI);
  if (d > 90) d -= 180; else if (d <= -90) d += 180;       // a grainline has no direction
  pc.rot = +normDeg(pc.rot + d * (S.pat.flip ? -1 : 1)).toFixed(2);
  pc.grainHow = how;
  pieceChanged(); buildPieceList();
}
function setPieceTool(what) {
  if (what && !selPiece()) { status(t("Pick a piece on the table first")); what = null; }
  if (what) { setMeasuring(false); setErasing(false); }
  S.pieceTool = what || null;
  body.classList.toggle("piece-tool", !!what);
  $("pcGrain").classList.toggle("primary", what === "grain");
  $("pcFold").classList.toggle("primary", what === "fold");
  if (what) status(t(what === "grain" ? "Tap the grainline printed on the piece, or drag along it" : "Tap the edge of the piece that goes on the fold"));
}
function pieceToolPointer(e) {
  const st = $("stage"), pc = selPiece(), what = S.pieceTool;
  if (!pc) { setPieceTool(null); return; }
  const s0 = screenToSheet(e.clientX, e.clientY);
  let s1 = s0;
  try { st.setPointerCapture(e.pointerId); } catch (_) {}
  const move = (ev) => { s1 = screenToSheet(ev.clientX, ev.clientY); drawGuides([s0, s1]); };
  const up = () => {
    st.removeEventListener("pointermove", move); st.removeEventListener("pointerup", up); st.removeEventListener("pointercancel", up);
    const P = screenToSheet(e.clientX, e.clientY), Q = screenToSheet(e.clientX + 14, e.clientY);
    const tol = Math.max(2, Math.hypot(Q[0] - P[0], Q[1] - P[1]));   // ~14 screen px, at least 2 mm
    const ln = straightLine(pieceLocal(pc, s0), pieceLocal(pc, s1), tol);
    drawGuides();
    if (!ln) { status(t("No straight line there: tap right on the line, or drag along it")); return; }
    pc[what] = [round2(ln[0]), round2(ln[1])];
    setPieceTool(null);
    if (what === "grain") alignGrain(pc, pc.grainHow || "along");
    else { buildPieces(); saveState(); status(t("Fold set: the other half is shown mirrored")); }
  };
  st.addEventListener("pointermove", move); st.addEventListener("pointerup", up); st.addEventListener("pointercancel", up);
}

// the list in the Pieces flyout
function buildPieceList() {
  const box = $("pcList");
  if (!box) return;
  const e = curPieces(), d = box.ownerDocument, stale = !!(e && e.list.length && e.sig !== layoutSig());
  $("pcStale").hidden = !stale;
  $("pcTools").hidden = !(e && e.list.length) || stale;
  $("pcSheet").checked = !!(e && e.sheet);
  $("pcMark").textContent = e && e.list.length && !stale ? t("Mark pieces again…") : t("Mark pieces…");
  const pk = selPiece();
  $("pcPicked").hidden = !pk;
  if (pk) {
    $("pcPickedName").textContent = t("Piece {i}", { i: e.list.indexOf(pk) + 1 });
    for (const [id, how] of [["pcAlong", "along"], ["pcAcross", "across"], ["pcBias", "bias"]]) {
      $(id).disabled = !pk.grain; $(id).classList.toggle("on", !!pk.grain && (pk.grainHow || "along") === how);
    }
    $("pcUnfold").disabled = !pk.fold;
  }
  if (!e || stale) { box.replaceChildren(); return; }
  box.replaceChildren(...e.list.map((pc, i) => {
    const row = d.createElement("div"); row.className = "row pc-row" + (pc.id === S.selPiece ? " sel" : "");
    const show = Object.assign(d.createElement("input"), { type: "checkbox", checked: pc.show, title: t("Show on the table") });
    show.onchange = () => { pc.show = show.checked; if (!pc.show && S.selPiece === pc.id) S.selPiece = null; pieceChanged(); buildPieceList(); };
    const name = Object.assign(d.createElement("button"), { className: "btn small pc-name", textContent: t("Piece {i}", { i: i + 1 }) + (pc.cut ? t(" · cut") : "") });
    name.onclick = () => { if (!pc.show) { pc.show = true; pieceChanged(); } pickPiece(S.selPiece === pc.id ? null : pc); };
    const cut = Object.assign(d.createElement("button"), { className: "btn small" + (pc.cut ? " primary" : ""), textContent: t("✓ Cut"), title: t("Tick it off once it's cut") });
    cut.onclick = () => { pc.cut = !pc.cut; pieceChanged(); buildPieceList(); };
    row.append(show, name, cut);
    return row;
  }));
}

/* ================= PDF ================= */
const workerReady = PP.workerReady || Promise.resolve();
async function openPdf(file) {
  status(t("Opening {name}…", { name: file.name }));
  S.fileName = file.name;
  if (!arEl("arrange").hidden) arrangeClose(false);
  if (!arEl("marker").hidden) markClose(false);
  try {
    await workerReady;
    const buf = await file.arrayBuffer();
    const id = projects.idFor(file), saved = await projects.get(id);
    S.projectId = null;                       // no saving until the new state is applied
    HIST.cur = null; clearTimeout(HIST.t);    // and no history until the pattern is on the table
    S.pat.scale = 1; S.lines = {}; S.erase = {}; S.gone = []; S.pieces = {}; S.selPiece = null; undoStack.length = 0; setMeasuring(false); setErasing(false); listSig = "";
    S.pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;   // pdf.js detaches its copy
    S.occ = await S.pdf.getOptionalContentConfig();
    const sel = $("page"), n = S.pdf.numPages; sel.innerHTML = "";
    if (n > 1) sel.add(new Option(t("All {n} pages, joined", { n }), "stitch"));
    let best = 1, bestArea = 0;
    for (let i = 1; i <= n; i++) {
      sel.add(new Option(t("Page {i} of {n}", { i, n }), i));
      const s = render.pageMM(await S.pdf.getPage(i));
      if (s.w * s.h > bestArea) { bestArea = s.w * s.h; best = i; }
    }
    // A projector file (A0 or bigger page) wins; a pile of A4/Letter pages gets joined.
    const homePrint = n > 1 && bestArea < 2 * 210 * 297;
    S.pageNum = best;
    S.stitch = homePrint ? { pages: `1-${n}`, cols: Math.ceil(Math.sqrt(n)), trim: { t: 0, r: 0, b: 0, l: 0 } } : null;
    sel.value = homePrint ? "stitch" : best;
    // Reopening a saved pattern brings back how it was set up
    const st = saved && saved.state;
    if (st) {
      S.stitch = st.stitch || null;
      if (!S.stitch && st.pageNum <= n) S.pageNum = st.pageNum;
      sel.value = S.stitch ? "stitch" : S.pageNum;
      S.restorePat = st.pat || null;
      S.lines = st.lines || {};
      S.erase = st.erase || {};
      S.gone = st.gone || [];
      S.pieces = st.pieces || {};
    }
    syncStitchInputs();
    buildLayers(st && st.layers);
    body.classList.add("has-pdf");
    S.pat.w = 0;
    const now = new Date().toISOString();
    await projects.put({ id, name: file.name, size: file.size, addedAt: (saved && saved.addedAt) || now,
      openedAt: now, pdf: buf, state: st || null });
    S.projectId = id;
    refreshRecent();
    if (homePrint && !st) arrangeOpen();     // a fresh pile of pages: show how they join first
    await renderPage();
    saveState(); histReset();
  } catch (err) {
    status(t("Could not open this PDF: {err}", { err: err.message }));
  }
}

// Takes the open pattern off the table (it was deleted from the list)
function closePdf() {
  clearTimeout(saveTimer); clearTimeout(renderTimer);
  if (current) current.task.cancel();
  current = null;
  if (!arEl("arrange").hidden) arrangeClose(false);
  if (!arEl("marker").hidden) markClose(false);
  setMeasuring(false); setErasing(false); setPieceTool(null);
  S.projectId = null; S.pdf = null; S.occ = null; S.fileName = ""; S.stitch = null; S.restorePat = null;
  S.lines = {}; S.erase = {}; S.gone = []; S.strokes = []; S.pieces = {}; S.selPiece = null; undoStack.length = 0;
  Object.assign(S.pat, { w: 0, h: 0, x: 0, y: 0, rot: 0, flip: false, scale: 1 });
  thumb = null;
  $("pattern").replaceChildren(eraseSvg, pieceLayer);
  buildPieces(); buildLayers(); histReset(); updatePattern(); status("");
  body.classList.remove("has-pdf");
}

// Layers with the same name are one toggle (PP #104); the PDF's own default
// on/off state is kept (PP #412, #339).
function buildLayers(savedLayers) {
  const box = $("layers"); box.innerHTML = "";
  const groups = S.occ ? S.occ.getGroups() || {} : {};
  const byName = new Map();
  for (const id of Object.keys(groups)) {
    const name = (groups[id].name || id).trim();
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(id);
  }
  S.layerGroups = [...byName].map(([name, ids]) => ({ name, ids }));
  if (savedLayers) for (const g of S.layerGroups)
    if (g.name in savedLayers) g.ids.forEach((id) => S.occ.setVisibility(id, !!savedLayers[g.name]));
  $("layersBox").style.display = S.layerGroups.length ? "" : "none";
  for (const g of S.layerGroups) {
    const lab = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox"; cb.checked = g.ids.some((id) => groups[id].visible);
    cb.onchange = () => { g.ids.forEach((id) => S.occ.setVisibility(id, cb.checked)); renderPage(); saveState(); };
    lab.append(cb, document.createTextNode(" " + g.name));
    box.append(lab);
  }
}
function setAllLayers(on) {
  for (const g of S.layerGroups) g.ids.forEach((id) => S.occ.setVisibility(id, on));
  $("layers").querySelectorAll("input").forEach((cb) => (cb.checked = on));
  renderPage(); saveState();
}

/* ================= saved patterns ================= */
let saveTimer;
function saveState() {        // debounced: dragging calls this many times a second
  histNote();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!S.projectId) return;
    const groups = S.occ ? S.occ.getGroups() || {} : {};
    const layers = {};
    for (const g of S.layerGroups) layers[g.name] = g.ids.some((id) => groups[id].visible);
    const { x, y, rot, flip, scale } = S.pat;
    projects.saveState(S.projectId, { pageNum: S.pageNum, stitch: S.stitch, layers, pat: { x, y, rot, flip, scale }, lines: S.lines, erase: S.erase, gone: S.gone, pieces: S.pieces });
  }, 400);
}

/* ================= undo and redo ================= */
// Every change to the pattern's setup goes through saveState, so history is kept there: a
// snapshot of the same state that is saved, taken once things settle (a drag is one step).
// Not in it: calibration and display settings, which belong to the table, not the pattern.
const HIST = { past: [], future: [], cur: null, t: 0 };
const layerMap = () => {
  const groups = S.occ ? S.occ.getGroups() || {} : {}, out = {};
  for (const g of S.layerGroups) out[g.name] = g.ids.some((id) => groups[id].visible);
  return out;
};
function histSnap() {
  const { x, y, rot, flip, scale } = S.pat;
  return JSON.stringify({ pageNum: S.pageNum, stitch: S.stitch, layers: layerMap(), pat: { x, y, rot, flip, scale },
    lines: S.lines, erase: S.erase, gone: S.gone, pieces: S.pieces });
}
function histNote() { if (HIST.cur === null) return; clearTimeout(HIST.t); HIST.t = setTimeout(histCommit, 350); }
function histCommit() {
  clearTimeout(HIST.t);
  if (HIST.cur === null || !S.pdf || S.pat.w === 0) return;     // mid-render after a page change: not settled
  const s = histSnap();
  if (s === HIST.cur) return;
  HIST.past.push(HIST.cur); if (HIST.past.length > 200) HIST.past.shift();
  HIST.cur = s; HIST.future = [];
  syncUndo();
}
function histReset() { clearTimeout(HIST.t); HIST.past = []; HIST.future = []; HIST.cur = S.pdf ? histSnap() : null; syncUndo(); }
function syncUndo() {
  if ($("undoBtn")) $("undoBtn").disabled = !HIST.past.length;
  if ($("redoBtn")) $("redoBtn").disabled = !HIST.future.length;
}
function histStep(back) {
  histCommit();                 // a change made a moment ago is a step of its own
  const from = back ? HIST.past : HIST.future, to = back ? HIST.future : HIST.past;
  if (!from.length) return;
  to.push(HIST.cur); HIST.cur = from.pop();
  applySnap(JSON.parse(HIST.cur));
  syncUndo();
}
function applySnap(o) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const newSheet = o.pageNum !== S.pageNum || !o.stitch !== !S.stitch;
  const redraw = newSheet || !same(o.stitch, S.stitch) || !same(o.gone, S.gone) || !same(o.layers, layerMap());
  S.pageNum = o.pageNum; S.stitch = o.stitch; S.lines = o.lines; S.erase = o.erase; S.gone = o.gone; S.pieces = o.pieces;
  if (S.occ) for (const g of S.layerGroups) if (g.name in o.layers) g.ids.forEach((id) => S.occ.setVisibility(id, !!o.layers[g.name]));
  const groups = S.occ ? S.occ.getGroups() || {} : {};
  $("layers").querySelectorAll("input").forEach((cb, i) => { const g = S.layerGroups[i]; if (g) cb.checked = g.ids.some((id) => groups[id].visible); });
  undoStack.length = 0; listSig = "";
  if (S.selPiece && !selPiece()) S.selPiece = null;
  $("page").value = S.stitch ? "stitch" : S.pageNum;
  syncStitchInputs();
  if (newSheet) { S.pat.w = 0; S.restorePat = o.pat; renderPage(); return; }
  Object.assign(S.pat, o.pat);
  if (redraw) renderPage(); else buildPieces();
  updatePattern(); syncEraseButtons();
}
$("undoBtn").onclick = () => histStep(true);
$("redoBtn").onclick = () => histStep(false);

async function refreshRecent() {
  const box = $("recent");
  if (!(await projects.available())) {
    box.innerHTML = `<p class="hint">${t("Saved patterns need the browser's storage, which is off here. Use plts.app/projector or run a local server to keep your patterns.")}</p>`;
    return;
  }
  const list = await projects.list();
  box.innerHTML = list.length ? `<legend>${t("Your patterns")}</legend>` : "";
  for (const p of list.slice(0, 10)) {
    const row = document.createElement("div");
    row.className = "recent-row" + (p.id === S.projectId ? " on" : "");
    const open = document.createElement("button");
    open.className = "btn recent-open"; open.textContent = p.name.replace(/\.pdf$/i, "");
    open.title = open.textContent + "\n" + t("Opened {when}", { when: new Date(p.openedAt).toLocaleString() });
    open.onclick = async () => {
      const rec = await projects.get(p.id);
      if (rec) openPdf(new File([rec.pdf], rec.name));
    };
    const del = document.createElement("button");
    del.className = "btn small"; del.textContent = "✕"; del.title = t("Remove from this browser");
    del.onclick = async () => { if (S.projectId === p.id) closePdf(); await projects.remove(p.id); refreshRecent(); };   // close first: a pending save would put it back
    row.append(open, del);
    box.append(row);
  }
}

function screenPxPerMM() {
  const { w, h } = matMM(), c = active().corners;
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  return Math.max(d(c[0], c[1]) / w, d(c[3], c[2]) / w, d(c[0], c[3]) / h, d(c[1], c[2]) / h);
}

let current = null, renderTimer;
function renderPage() {                 // debounced: sliders fire many times
  clearTimeout(renderTimer);
  return new Promise((ok) => { renderTimer = setTimeout(() => doRender().then(ok, ok), 60); });
}
async function doRender() {
  if (!S.pdf) return;
  const page = await S.pdf.getPage(S.pageNum);
  if (!S.pdf) return;       // deleted meanwhile
  const v = S.view, one = v.mode === "one";
  // Render a bit denser than the projector shows: much denser and the GPU drops thin lines.
  const pxPerMM = screenPxPerMM() * (devicePixelRatio || 1) * 1.25 * (S.pat.scale || 1);
  if (current) current.task.cancel();
  status(t("Rendering…"));
  const opts = { pxPerMM, occ: S.occ, minLineDevicePx: v.weight, color: one ? v.color : null, hide: new Set(S.gone) };
  const st = S.stitch;
  const r = current = st
    ? await render.renderStitched(S.pdf, stitchPages(st), stitchLayout(st), opts)
    : await render.renderPage(page, opts);
  try { await r.done; } catch (e) { if (e && e.name === "RenderingCancelledException") return; throw e; }
  if (r !== current || !S.pdf) return;
  $("pattern").replaceChildren(r.canvas, eraseSvg, pieceLayer);
  S.strokes = r.strokes;
  buildPieces(r.canvas);
  makeThumb(r.canvas);
  const first = S.pat.w === 0;
  S.pat.w = r.wMM; S.pat.h = r.hMM;
  if (first && S.restorePat) { Object.assign(S.pat, S.restorePat); S.restorePat = null; updatePattern(); }
  else if (first) resetPosition(); else updatePattern();
  status(t("Page size {w} × {h} cm", { w: (r.wMM / 10).toFixed(1), h: (r.hMM / 10).toFixed(1) }));
}
// a message shows for a few seconds even when no flyout is open
let peekT = 0;
function status(t) {
  $("status").textContent = t;
  const p = $("panel"); clearTimeout(peekT);
  p.classList.toggle("peek", !!t);
  if (t) peekT = setTimeout(() => p.classList.remove("peek"), 5000);
}

/* ================= joining home-print pages ================= */
// "1-4, 6, 0, 8": ranges, single pages, 0 or x for an empty tile
function parsePages(str, n) {
  const out = [];
  for (const tok of String(str).split(/[\s,;]+/).filter(Boolean)) {
    if (/^(0|x)$/i.test(tok)) { out.push(0); continue; }
    const m = tok.match(/^(\d+)\s*-\s*(\d+)$/);
    if (m) {
      const a = +m[1], b = +m[2], step = a <= b ? 1 : -1;
      for (let i = a; i !== b + step; i += step) if (i >= 1 && i <= n) out.push(i);
    } else if (+tok >= 1 && +tok <= n) out.push(+tok);
  }
  return out.length ? out : Array.from({ length: n }, (_, i) => i + 1);
}
// the join's tiles: empty spots first, then the pages
const stitchPages = (st) => Array(Math.max(0, st.blank | 0)).fill(0).concat(parsePages(st.pages, S.pdf.numPages));
const gapsOf = (st) => [st.gapX ?? -(st.overlap || 0), st.gapY ?? -(st.overlap || 0)];   // older saves had one overlap
const stitchLayout = (st) => {
  const [gapX, gapY] = gapsOf(st);
  return { cols: Math.max(1, st.cols | 0), byCol: st.order === "cols", revCols: !!st.revCols, revRows: !!st.revRows,
    trim: st.trim, gapX, gapY, turn: st.turn || 0, joinLines: !!st.joinLines };
};
// Home-print pages often say where they go: "A1", "B03", "2C". The biggest such text on a page is
// its label (smaller ones nearby name the neighbours). Letters are rows, numbers columns, unless
// asCols. Returns the pages in that order with 0 for gaps, or null with why.
const LABEL_RE = [/^([A-Z])\s*[-.]?\s*(\d{1,2})$/, /^(\d{1,2})\s*[-.]?\s*([A-Z])$/];
async function pageLabels() {
  const out = [];
  for (let i = 1; i <= S.pdf.numPages; i++) {
    const tc = await (await S.pdf.getPage(i)).getTextContent();
    let best = null;
    for (const it of tc.items) {
      const t = (it.str || "").trim().toUpperCase();
      let m = t.match(LABEL_RE[0]), L, N;
      if (m) { L = m[1]; N = +m[2]; } else if ((m = t.match(LABEL_RE[1]))) { L = m[2]; N = +m[1]; } else continue;
      const size = Math.hypot(it.transform[2], it.transform[3]);
      if (!best || size > best.size) best = { row: L.charCodeAt(0) - 65, col: N, size, label: L + N };
    }
    out.push(best);
  }
  return out;
}
function labelOrder(labels, asCols) {
  const got = labels.map((l, i) => l && { ...l, page: i + 1 }).filter(Boolean);
  if (got.length < Math.max(2, Math.ceil(labels.length * 0.6))) return { why: got.length ? t("Only {got} of {n} pages have a label like A1", { got: got.length, n: labels.length }) : t("No labels like A1 found on the pages (they may be drawn as shapes, not text)") };
  const r0 = Math.min(...got.map((l) => l.row)), c0 = Math.min(...got.map((l) => l.col));
  const rows = Math.max(...got.map((l) => l.row)) - r0 + 1, cols = Math.max(...got.map((l) => l.col)) - c0 + 1;
  if (rows * cols > 400) return { why: t("The labels don't make a sensible grid") };
  const grid = Array(rows * cols).fill(0);
  for (const l of got) {
    const k = (l.row - r0) * cols + (l.col - c0);
    if (grid[k]) return { why: t("Two pages are labelled {label}", { label: l.label }) };
    grid[k] = l.page;
  }
  // letters as columns: the same list, filled column by column
  return { pages: pageList(grid), cols: asCols ? rows : cols, order: asCols ? "cols" : "rows", left: labels.length - got.length };
}
// [1,2,3,0,5] -> "1-3, 0, 5"
function pageList(a) {
  const out = [];
  for (let i = 0; i < a.length; ) {
    let j = i;
    while (a[i] && j + 1 < a.length && a[j + 1] === a[j] + 1) j++;
    out.push(j > i + 1 ? `${a[i]}-${a[j]}` : a[i] + (j === i + 1 ? `, ${a[j]}` : ""));
    i = j + 1;
  }
  return out.join(", ");
}
function syncStitchInputs() {
  body.classList.toggle("stitching", !!S.stitch);
  if (!S.stitch) return;
  const st = S.stitch;
  $("stPages").value = st.pages; $("stCols").value = st.cols;
  $("stOrder").value = st.order || "rows";
  for (const k of ["t", "r", "b", "l"]) $("trim_" + k).value = st.trim[k];
  $("stOverlap").value = Math.max(0, -gapsOf(st)[0]);
  $("stJoin").checked = !!st.joinLines;
}
function readStitch(e) {
  const st = S.stitch;
  st.pages = $("stPages").value;
  st.cols = Math.max(1, parseInt($("stCols").value, 10) || 1);
  st.order = $("stOrder").value;
  for (const k of ["t", "r", "b", "l"]) st.trim[k] = Math.max(0, parseFloat($("trim_" + k).value) || 0);
  // the one overlap field sets both directions; separate ones come from the arrange view
  if (e && e.target && e.target.id === "stOverlap") { st.overlap = Math.max(0, parseFloat($("stOverlap").value) || 0); st.gapX = st.gapY = -st.overlap; }
  st.joinLines = $("stJoin").checked;
  if ($("trimSame").checked) {
    const v = st.trim.t;
    for (const k of ["r", "b", "l"]) { st.trim[k] = v; $("trim_" + k).value = v; }
  }
  renderPage(); saveState();    // keeps the pattern where it is on the table (PP #150)
}

/* ================= display ================= */
function applyView() {
  const v = S.view;
  body.classList.toggle("invert", v.mode === "dark");
  $("colorRow").hidden = v.mode !== "one";
  $("weightVal").textContent = v.weight ? `+${v.weight} px` : t("original");
  $("colorRow").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.c === v.color));
  store.set("view", v);
  if (active()) { drawGrid(); drawCheck(); drawMini(); }
  drawErase();
}

/* ================= modes ================= */
function setMode(cal) {
  body.classList.toggle("calibrating", cal);
  $("tabCal").classList.toggle("on", cal); $("tabProj").classList.toggle("on", !cal);
  $("stage").classList.toggle("drag-pattern", !cal);
  if (!cal) { selectHandle(-1); showDots(false); if (photoOpen()) closePhoto(); }
  wakeLock(!cal);
  if (S.H) { drawGrid(); drawCheck(); placeWarning(); drawMeasure(); }
}

// Keep the screen on while cutting (PP #335)
let lock = null;
async function wakeLock(on) {
  try {
    if (on && !lock && navigator.wakeLock) { lock = await navigator.wakeLock.request("screen"); lock.onrelease = () => (lock = null); }
    if (!on && lock) { await lock.release(); lock = null; }
  } catch (_) {}
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && !S.edit) wakeLock(true); });

function setBlank(on) { S.blank = on; body.classList.toggle("blank", on); }

/* ================= dragging the pattern ================= */
// One finger moves it. Two fingers twist it: the angle between them turns the pattern and
// their midpoint carries it, all in mat mm (the screen is keystoned). Never scales.
// With pieces, the gesture belongs to the piece under the first finger; on the empty table it
// moves everything. A piece is moved in sheet mm, so the angles are measured there too (which
// also gets the direction right when the whole pattern is mirrored).
const fingers = new Map();
let gest = null;
function gestStart() {
  const scr = [...fingers.values()];
  const pc = gest && gest.pc;
  const pts = scr.map(([x, y]) => (pc ? screenToSheet(x, y) : screenToMat(x, y)));
  gest = { pc, pat: { ...S.pat }, p0: pc ? { dx: pc.dx, dy: pc.dy, rot: pc.rot, flip: pc.flip, c: pc.c } : null, pts, moved: false };
  if (pts.length > 1) {
    const [a, b] = pts;
    gest.mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    gest.ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    gest.u = pc ? sheetToPiece(gest.p0, gest.mid) : matToPat(gest.mid, gest.pat);
  }
}
const snapRight = (rot) => { const near = Math.round(rot / 90) * 90; return Math.abs(rot - near) < 2 ? near : rot; };   // easy to get back to straight
$("stage").addEventListener("pointerdown", (e) => {
  if (S.edit || !S.pdf) return;
  if (S.erasing === "line") { lineDelPointer(e); return; }
  if (S.erasing) { erasePointer(e); return; }
  if (S.measuring) { measurePointer(e); return; }
  if (S.pieceTool) { pieceToolPointer(e); return; }
  if (!fingers.size && onKnob(e.clientX, e.clientY)) { knobPointer(e); return; }
  const st = $("stage");
  try { st.setPointerCapture(e.pointerId); } catch (_) {}
  st.classList.add("dragging");
  if (!fingers.size) {
    const pc = pieceAtSheet(screenToSheet(e.clientX, e.clientY));
    gest = { pc };
    if (piecesOn() && (pc ? pc.id : null) !== S.selPiece) pickPiece(pc);
  }
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  gestStart();
});
$("stage").addEventListener("pointermove", (e) => {
  if (!fingers.size && e.pointerType === "mouse") $("stage").classList.toggle("on-knob", onKnob(e.clientX, e.clientY));
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  const pc = gest.pc, pts = [...fingers.values()].map(([x, y]) => (pc ? screenToSheet(x, y) : screenToMat(x, y)));
  if (pc) {
    const g0 = gest.p0;
    if (pts.length === 1) { pc.dx = g0.dx + pts[0][0] - gest.pts[0][0]; pc.dy = g0.dy + pts[0][1] - gest.pts[0][1]; }
    else {
      const [a, b] = pts, mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      Object.assign(pc, { dx: g0.dx, dy: g0.dy, rot: snapRight(g0.rot + (Math.atan2(b[1] - a[1], b[0] - a[0]) - gest.ang) * 180 / Math.PI) });
      const m = pieceToSheet(pc, gest.u);
      pc.dx += mid[0] - m[0]; pc.dy += mid[1] - m[1];
    }
    pieceChanged();
    return;
  }
  const g0 = gest.pat;
  if (pts.length === 1) {
    S.pat.x = g0.x + pts[0][0] - gest.pts[0][0]; S.pat.y = g0.y + pts[0][1] - gest.pts[0][1];
  } else {
    const [a, b] = pts, mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    Object.assign(S.pat, { x: g0.x, y: g0.y, rot: snapRight(g0.rot + (Math.atan2(b[1] - a[1], b[0] - a[0]) - gest.ang) * 180 / Math.PI) });
    const m = patToMat(gest.u);
    S.pat.x += mid[0] - m[0]; S.pat.y += mid[1] - m[1];
  }
  updatePattern();
});
const fingerUp = (e) => {
  if (!fingers.delete(e.pointerId)) return;
  if (fingers.size) gestStart(); else $("stage").classList.remove("dragging");
};
$("stage").addEventListener("pointerup", fingerUp);
$("stage").addEventListener("pointercancel", fingerUp);

/* ================= overview: the mat and the pattern, small (PP #256, #379, #91) ================= */
// Drawn from the same state as the projection, so it can't disagree after rotating.
let thumb = null;
function makeThumb(src) {
  const k = Math.min(1, 600 / Math.max(src.width, src.height));
  thumb = document.createElement("canvas");
  thumb.width = Math.max(1, Math.round(src.width * k)); thumb.height = Math.max(1, Math.round(src.height * k));
  thumb.getContext("2d").drawImage(src, 0, 0, thumb.width, thumb.height);
}
// Fits the mat and the whole pattern, so a pattern hanging off the mat is still visible.
// Frozen while dragging so the view doesn't rescale under the finger.
let miniFrozen = null;
function miniView() {
  if (miniFrozen) return miniFrozen;
  const c = $("mini"), { w, h } = matMM(), p = S.pat;
  let x0 = 0, y0 = 0, x1 = w, y1 = h;
  if (p.w) {
    const a = p.rot * Math.PI / 180, cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    const s = p.scale || 1;
    const ex = s * (Math.abs(Math.cos(a)) * p.w + Math.abs(Math.sin(a)) * p.h) / 2;
    const ey = s * (Math.abs(Math.sin(a)) * p.w + Math.abs(Math.cos(a)) * p.h) / 2;
    x0 = Math.min(x0, cx - ex); x1 = Math.max(x1, cx + ex); y0 = Math.min(y0, cy - ey); y1 = Math.max(y1, cy + ey);
  }
  const pad = 0.06 * Math.max(x1 - x0, y1 - y0);
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const cssW = c.clientWidth || 270;
  const k = Math.min(cssW / (x1 - x0), 1.2 * cssW / (y1 - y0));    // never taller than 1.2 × wide
  return { c, k, ox: (cssW - (x1 - x0) * k) / 2 - x0 * k, oy: -y0 * k, cssW, cssH: (y1 - y0) * k };
}
function drawMini() {
  const c = $("mini");
  if (!c || !active() || !S.pdf) return;
  const { k, ox, oy, cssW, cssH } = miniView(), { w, h } = matMM();
  const dpr = (c.ownerDocument.defaultView || window).devicePixelRatio || 1;
  c.style.height = cssH + "px";
  c.width = Math.round(cssW * dpr); c.height = Math.round(cssH * dpr);
  const g = c.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = "#000"; g.fillRect(0, 0, cssW, cssH);
  g.fillStyle = "#16202a"; g.fillRect(ox, oy, w * k, h * k);
  const p = S.pat;
  if (thumb && p.w) {
    g.save();
    g.translate(ox, oy); g.scale(k, k);
    g.translate(p.x + p.w / 2, p.y + p.h / 2); g.rotate(p.rot * Math.PI / 180); g.scale((p.flip ? -1 : 1) * (p.scale || 1), p.scale || 1);
    if (S.view.mode === "dark") g.filter = "invert(1) hue-rotate(180deg)";
    if (piecesOn()) {
      g.translate(-p.w / 2, -p.h / 2);
      for (const pc of curPieces().list) {
        if (!pc.show) continue;
        g.save();
        g.translate(pc.c[0] + pc.dx, pc.c[1] + pc.dy); g.rotate(pc.rot * Math.PI / 180); g.scale(pc.flip ? -1 : 1, 1); g.translate(-pc.c[0], -pc.c[1]);
        g.globalAlpha = pc.cut ? 0.3 : 1;
        for (const half of pc.fold ? [0, 1] : [0]) {
          g.save();
          if (half) {       // reflect about the fold line
            const [[ax, ay], [bx, by]] = pc.fold, th = Math.atan2(by - ay, bx - ax);
            g.translate(ax, ay); g.rotate(th); g.scale(1, -1); g.rotate(-th); g.translate(-ax, -ay);
          }
          PP.pieces.pathOf(g, pc.poly); g.clip();
          g.drawImage(thumb, 0, 0, p.w, p.h);
          g.restore();
        }
        g.restore();
      }
      g.translate(p.w / 2, p.h / 2);
    } else g.drawImage(thumb, -p.w / 2, -p.h / 2, p.w, p.h);
    g.fillStyle = eraseFill();
    if (!piecesOn()) for (const pts of curErase()) { g.beginPath(); pts.forEach(([u, v]) => g.lineTo(u - p.w / 2, v - p.h / 2)); g.fill(); }
    g.restore();
  }
  g.strokeStyle = "#ff3b6b"; g.lineWidth = 1.5; g.strokeRect(ox, oy, w * k, h * k);
}
function bindMini() {
  const c = $("mini");
  c.addEventListener("pointerdown", (e) => {
    if (!S.pdf || S.edit) return;
    c.setPointerCapture(e.pointerId);
    const { k } = (miniFrozen = miniView()), x0 = S.pat.x, y0 = S.pat.y, sx = e.clientX, sy = e.clientY;
    const move = (ev) => { S.pat.x = x0 + (ev.clientX - sx) / k; S.pat.y = y0 + (ev.clientY - sy) / k; updatePattern(); };
    const up = () => { c.removeEventListener("pointermove", move); c.removeEventListener("pointerup", up); miniFrozen = null; drawMini(); };
    c.addEventListener("pointermove", move); c.addEventListener("pointerup", up);
  });
}

/* ================= control window (PP #416, #393, #415, #88, #276, #310) ================= */
// The projector window shows only the pattern; the panel moves to a window on the laptop
// screen. The panel's own DOM node is moved, so every control keeps its handlers and no
// messaging is needed. An about:blank window shares this page's origin, also on file://.
function openControlWindow() {
  if (ctl && !ctl.closed) { ctl.focus(); return; }
  const w = window.open("", "pleats-controls", "popup,width=360,height=860");
  if (!w) { status(t("The browser blocked the new window. Allow pop-ups for this page and try again.")); return; }
  ctl = w;
  const d = w.document;
  d.open();
  d.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Controls · Pleats Projector</title>
    <meta name="viewport" content="width=device-width, initial-scale=1"></head><body></body></html>`);
  d.close();
  d.documentElement.classList.add("ctl");
  d.head.append(Object.assign(d.createElement("style"), {
    textContent: document.querySelector("style").textContent +
      `html, body { overflow: auto; } #panel { position: static; width: auto; max-height: none; border: 0; border-radius: 0; outline: 0; }
       #hidePanel, .main-only, .fs { display: none !important; } .ctl-only { display: block !important; }`,
  }));
  d.body.className = body.className;
  d.body.append(d.adoptNode($("panel")));
  $("panel").classList.remove("hidden"); placePanel();
  body.classList.add("remote");
  w.addEventListener("keydown", onKey);
  w.addEventListener("resize", () => PH.img && drawPhoto());
  ["dragenter", "dragover", "dragleave", "drop"].forEach((t) => w.addEventListener(t, onDragEvent));
  // when the window is closed, take the panel back first (window.closed is already true here)
  w.addEventListener("pagehide", () => dockPanel(w));
  drawMini();
}
function dockPanel(w = ctl) {
  let panel = null;
  try { panel = w && w.document.getElementById("panel"); } catch (_) {}
  if (panel) document.body.append(document.adoptNode(panel));
  if (w !== ctl) return;
  ctl = null; placePanel();
  body.classList.remove("remote");
  drawMini();
}
// page classes drive what the panel shows (calibrating, has-pdf, stitching...): mirror them
new MutationObserver(() => { if (ctl && !ctl.closed) ctl.document.body.className = body.className; })
  .observe(body, { attributes: true, attributeFilter: ["class"] });
addEventListener("pagehide", () => { if (ctl && !ctl.closed) ctl.close(); });

/* ================= controls ================= */
function readMat() {
  const w = parseFloat($("matW").value), h = parseFloat($("matH").value);
  if (!(w > 0 && h > 0)) return;
  const e = S.edit, prev = clone(e);
  Object.assign(e, { matW: w, matH: h, unit: $("unit").value });
  if (!setCorners(e.corners)) Object.assign(e, prev);
}
$("matW").oninput = $("matH").oninput = readMat;
$("sidesSwap").onclick = () => { const { matW, matH } = S.edit; $("matW").value = matH; $("matH").value = matW; readMat(); };
$("unit").onchange = () => {    // same physical size when switching units
  const f = MM[S.edit.unit] / MM[$("unit").value];
  $("matW").value = +(S.edit.matW * f).toFixed(2); $("matH").value = +(S.edit.matH * f).toFixed(2); readMat();
};
$("resetCal").onclick = () => setCorners(defaultCorners(S.edit));
// An A4 sheet as the mat: any table has one, and its size is exact to the millimetre.
// The corners start as a rectangle of the sheet's shape, ready to drag onto the paper.
const useA4 = (wide) => {
  $("unit").value = "cm"; $("matW").value = wide ? 29.7 : 21; $("matH").value = wide ? 21 : 29.7;
  Object.assign(S.edit, { unit: "cm", matW: +$("matW").value, matH: +$("matH").value });
  setCorners(defaultCorners(S.edit));
};
$("a4Wide").onclick = () => useA4(true); $("a4Tall").onclick = () => useA4(false);
$("saveCal").onclick = $("tabProj").onclick = () => S.edit && saveCalibration();
$("cancelCal").onclick = cancelCalibration;
$("tabCal").onclick = () => !S.edit && startCalibrating();
$("warnRecal").onclick = $("panelRecal").onclick = startCalibrating;
$("warnLater").onclick = () => { S.warnDismissed = true; placeWarning(); };   // PP #393: never a blocker
const toggleFs = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {});
$("warnFs").onclick = toggleFs;
document.querySelectorAll(".fs").forEach((b) => (b.onclick = toggleFs));
$("showPanel").onclick = () => (ctl && !ctl.closed ? ctl.focus() : $("panel").classList.remove("hidden"));
$("hidePanel").onclick = () => $("panel").classList.add("hidden");

// The panel can be dragged by the grips at the top and bottom of the icon rail, so it can sit
// over a part of the table that isn't being cut. Kept as fractions of the window, so it lands
// in the same place after a resize or on another screen. The flyout opens on whichever side of
// the rail has more room; on the right half it grows leftwards, keeping the rail where it was put.
let panelPos = store.get("panelPos", null);
function placePanel() {
  const p = $("panel"), rail = p.querySelector(".rail");
  if (!rail) return;
  if (ctl || !panelPos || p.classList.contains("photo-mode")) {   // the control window and the photo view lay it out themselves
    ["--px", "--py", "--pr", "--room"].forEach((k) => p.style.removeProperty(k)); p.classList.remove("right");
    return;
  }
  const W = innerWidth, H = innerHeight, rw = rail.offsetWidth, rh = rail.scrollHeight, m = 6;
  const x = Math.min(Math.max(m, panelPos.fx * W), W - rw - m);
  const y = Math.min(Math.max(m, panelPos.fy * H), Math.max(m, H - rh - m));
  const right = x + rw / 2 > W / 2;
  p.classList.toggle("right", right);
  p.style.setProperty("--py", y + "px");
  if (right) { p.style.setProperty("--pr", (W - x - rw) + "px"); p.style.removeProperty("--px"); }
  else { p.style.setProperty("--px", x + "px"); p.style.removeProperty("--pr"); }
  p.style.setProperty("--room", Math.max(160, (right ? x : W - x - rw) - 6 - m) + "px");
}
document.querySelectorAll("#panel .grip").forEach((g) => g.addEventListener("pointerdown", (e) => {
  e.preventDefault(); e.stopPropagation();
  const p = $("panel"), r = p.querySelector(".rail").getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
  try { g.setPointerCapture(e.pointerId); } catch (_) {}
  p.classList.add("moving");
  const move = (ev) => { panelPos = { fx: (ev.clientX - ox) / innerWidth, fy: (ev.clientY - oy) / innerHeight }; placePanel(); };
  const up = () => {
    g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", up); g.removeEventListener("pointercancel", up);
    p.classList.remove("moving");
    if (panelPos) {   // store where it actually is, after clamping
      const q = p.querySelector(".rail").getBoundingClientRect();
      panelPos = { fx: q.left / innerWidth, fy: q.top / innerHeight }; store.set("panelPos", panelPos);
    }
  };
  g.addEventListener("pointermove", move); g.addEventListener("pointerup", up); g.addEventListener("pointercancel", up);
}));
// a double-click on a grip puts the panel back in its corner
document.querySelectorAll("#panel .grip").forEach((g) => g.addEventListener("dblclick", () => { panelPos = null; store.set("panelPos", null); placePanel(); }));
placePanel();

/* ================= icon rail and flyouts ================= */
// One flyout open at a time, remembered per mode. Listeners sit on #panel itself so they
// move with it into the control window; page classes (calibrating, has-pdf) decide what fits.
const flyFor = { cal: "mat", proj: "open" };
const flyMode = () => (body.classList.contains("calibrating") ? "cal" : "proj");
function flyFits(name) {
  const sec = name && $("panel").querySelector(`.fly[data-fly="${name}"]`);
  if (!sec) return false;
  const c = body.classList, m = flyMode();
  if (sec.classList.contains("page-only") && !c.contains("has-pdf")) return false;
  if (sec.closest(".cal-only") && m !== "cal") return false;
  if (sec.closest(".project-only") && m !== "proj") return false;
  return true;
}
function renderFly() {
  const p = $("panel"), m = flyMode();
  if (!flyFits(flyFor[m])) flyFor[m] = null;
  const name = flyFor[m];
  p.classList.toggle("open", !!name);
  p.querySelectorAll(".fly").forEach((sec) => sec.classList.toggle("on", sec.dataset.fly === name));
  p.querySelectorAll(".rail [data-fly]").forEach((b) => b.setAttribute("aria-expanded", b.dataset.fly === name));
  if (name === "overview") drawMini();
}
function showFly(name) { flyFor[flyMode()] = name; renderFly(); }
$("panel").addEventListener("click", (e) => {
  const b = e.target.closest(".rail [data-fly], [data-fly-close]");
  if (!b) return;
  showFly(b.hasAttribute("data-fly-close") || flyFor[flyMode()] === b.dataset.fly ? null : b.dataset.fly);
});
new MutationObserver(renderFly).observe(body, { attributes: true, attributeFilter: ["class"] });
renderFly();
addEventListener("resize", () => {
  placePanel();
  if (PH.img) drawPhoto();
  if (S.H && !S.edit) setCorners(active().corners);   // lens map and homography follow the window size
  placeWarning();
  // corners made while the window had no size (opened hidden) are replaced once it has one
  if (S.edit) setCorners(geo.isGoodQuad(S.edit.corners) ? S.edit.corners : defaultCorners(S.edit));
});
document.addEventListener("fullscreenchange", () => { placeWarning(); applyLens(); });

$("file").onchange = (e) => e.target.files[0] && openPdf(e.target.files[0]);
function onDragEvent(e) {
  e.preventDefault();
  $("drop").classList.toggle("over", e.type === "dragenter" || e.type === "dragover");
  if (e.type === "drop") { const f = e.dataTransfer.files[0]; if (f && !S.edit) openPdf(f); }
}
["dragenter", "dragover", "dragleave", "drop"].forEach((t) => addEventListener(t, onDragEvent));
$("popOut").onclick = openControlWindow;
$("dock").onclick = () => { const w = ctl; dockPanel(w); if (w) w.close(); };
$("stage").addEventListener("dblclick", () => { if (!S.edit && !S.measuring && !S.erasing) toggleFs(); });   // full screen from the projector window itself
bindMini();
$("lensK").oninput = $("lensCy").oninput = readLens;
$("lensReset").onclick = () => { $("lensK").value = 0; $("lensCy").value = 50; readLens(); };
$("diag1").oninput = $("diag2").oninput = diagAdvice;
$("presetSave").onclick = savePreset;
$("dotsBtn").onclick = () => showDots();
$("photoFile").onchange = (e) => e.target.files[0] && openPhoto(e.target.files[0]);
$("photoUse").onclick = usePhotoCorners;
$("camBtn").onclick = startCamera;
$("camBtn").hidden = !(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
$("photoUndo").onclick = () => { PH.taps.pop(); drawPhoto(); updatePhotoButtons(); };
$("photoCancel").onclick = closePhoto;
bindPhoto();
$("presetName").onkeydown = (e) => { if (e.key === "Enter") savePreset(); };
$("presetUse").onclick = usePreset;
$("presetDel").onclick = deletePreset;
refreshPresets();
$("scale").onchange = (e) => setScale(parseFloat(e.target.value) / 100);
$("scale100").onclick = () => setScale(1);
$("measureBtn").onclick = () => { if (!S.measuring) setErasing(false); setMeasuring(!S.measuring); };
$("clearLines").onclick = () => { S.lines[lineKey()] = []; listSig = ""; drawMeasure(); saveState(); };
$("page").onchange = (e) => {
  if (e.target.value === "stitch") {
    const n = S.pdf.numPages;
    S.stitch = S.stitch || { pages: `1-${n}`, cols: Math.ceil(Math.sqrt(n)), trim: { t: 0, r: 0, b: 0, l: 0 } };
  } else { S.stitch = null; S.pageNum = +e.target.value; }
  syncStitchInputs(); S.pat.w = 0; listSig = ""; renderPage().then(saveState);
};
$("stJoin").onchange = readStitch;
["stPages", "stCols", "stOverlap", "trim_t", "trim_r", "trim_b", "trim_l"].forEach((id) => ($(id).oninput = readStitch));
$("trimSame").onchange = readStitch;
$("stOrder").onchange = readStitch;
$("allOn").onclick = () => setAllLayers(true);
$("allOff").onclick = () => setAllLayers(false);
$("rotL").onclick = () => { if (selPiece()) turnBy(-90); else { S.pat.rot -= 90; updatePattern(); } };
$("rotR").onclick = () => { if (selPiece()) turnBy(90); else { S.pat.rot += 90; updatePattern(); } };
$("rotM5").onclick = () => turnBy(-5);
$("rotM1").onclick = () => turnBy(-1);
$("rotP1").onclick = () => turnBy(1);
$("rotP5").onclick = () => turnBy(5);
$("rotDeg").onchange = (e) => { const v = parseFloat(e.target.value), pc = selPiece(); if (!isFinite(v)) return; if (pc) { pc.rot = v; pieceChanged(); } else setRot(v); };
$("eraseBtn").onclick = () => setErasing(S.erasing === "area" ? false : "area");
$("lineDelBtn").onclick = () => setErasing(S.erasing === "line" ? false : "line");
$("eraseUndo").onclick = undoErase;
$("eraseClear").onclick = showAllErased;
$("flipH").onclick = () => { const pc = selPiece(); if (pc) { pc.flip = !pc.flip; pieceChanged(); } else { S.pat.flip = !S.pat.flip; updatePattern(); } };
$("center").onclick = () => { const pc = selPiece(); if (pc) { Object.assign(pc, { dx: 0, dy: 0, rot: 0, flip: false }); pieceChanged(); } else resetPosition(); };
$("mode").onchange = (e) => { S.view.mode = e.target.value; applyView(); renderPage(); };
$("weight").oninput = (e) => { S.view.weight = +e.target.value; applyView(); renderPage(); };
document.querySelectorAll("#colorRow button").forEach((b) => (b.onclick = () => { S.view.color = b.dataset.c; applyView(); renderPage(); }));
$("showGrid").onchange = (e) => { S.view.grid = e.target.checked; applyView(); };
$("showCheck").onchange = (e) => { S.view.check = e.target.checked; applyView(); };
$("blank").onclick = () => setBlank(!S.blank);

addEventListener("keydown", onKey);
function onKey(e) {
  const t = e.target;
  if ((t.tagName === "INPUT" && t.type !== "checkbox" && t.type !== "range") || t.tagName === "SELECT") return;
  const k = e.key;
  if (!arEl("arrange").hidden) { if (k === "Escape") arrangeClose(false); return; }
  if (!arEl("marker").hidden) { if (k === "Escape") markClose(false); return; }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !S.edit && S.pdf) {
    const z = k === "z" || k === "Z";
    if (z || ((k === "y" || k === "Y") && e.ctrlKey)) { e.preventDefault(); histStep(z && !e.shiftKey); return; }
  }
  // any key brings the panel back after the photo, and isn't also a click on a focused button
  if (dotsOn()) { if (!cam || k === "Escape") { e.preventDefault(); showDots(false); } return; }
  if (photoOpen()) { if (k === "Escape") closePhoto(); return; }
  if (k === "h" || k === "H") { if (!ctl) $("panel").classList.toggle("hidden"); return; }
  if (k === "b" || k === "B") { setBlank(!S.blank); return; }     // PP #184
  if (S.blank) return;
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[k]) {
    e.preventDefault();
    const [dx, dy] = arrows[k];
    if (S.edit) {
      if (S.sel < 0) return;
      const step = e.shiftKey ? 10 : 1;
      const next = S.edit.corners.map((p) => p.slice());
      next[S.sel][0] += dx * step; next[S.sel][1] += dy * step;
      setCorners(next);
    } else {
      // 1 mm, or 1/16 inch for inch users (PP #414); Shift = 10 mm or 1/2 inch
      const inch = S.cal.unit === "in", step = e.shiftKey ? (inch ? 12.7 : 10) : (inch ? 25.4 / 16 : 1);
      const pc = selPiece();
      if (pc) {        // the same distance on the table, in the sheet's own directions
        const m = [innerWidth / 2, innerHeight / 2], a = screenToSheet(...m), m0 = screenToMat(...m);
        const b = matToPat([m0[0] + dx * step, m0[1] + dy * step]);
        pc.dx += b[0] - a[0]; pc.dy += b[1] - a[1]; pieceChanged();
      } else { S.pat.x += dx * step; S.pat.y += dy * step; updatePattern(); }
    }
    return;
  }
  if (S.edit) {
    if (k === "Tab") { e.preventDefault(); selectHandle(((S.sel < 0 ? 0 : S.sel) + (e.shiftKey ? 3 : 1)) % 4); }  // PP #183
    if (k === "Enter") saveCalibration();
    if (k === "Escape" && S.cal) cancelCalibration();
    return;
  }
  if ((k === "q" || k === "Q") && e.shiftKey) turnBy(-1);       // Shift: 1° steps
  else if (k === "q" || k === "Q") $("rotL").click();
  if ((k === "e" || k === "E") && e.shiftKey) turnBy(1);
  else if (k === "e" || k === "E") $("rotR").click();
  if ((k === "x" || k === "X") && S.pdf) setErasing(S.erasing === "area" ? false : "area");
  if ((k === "d" || k === "D") && S.pdf) setErasing(S.erasing === "line" ? false : "line");
  if (k === "Escape" && S.erasing) setErasing(false);
  if (k === "f" || k === "F") $("flipH").click();
  if ((k === "m" || k === "M") && S.pdf) { setErasing(false); setMeasuring(!S.measuring); }
  if (k === "Escape" && S.measuring) setMeasuring(false);
  if (k === "Escape" && S.pieceTool) setPieceTool(null);
}

/* ================= full-screen sheet views (arrange pages, mark pieces) ================= */
// Pan and zoom: drag or two fingers move, wheel or pinch zoom. The sheet element is in mm
// (1 CSS px = 1 mm) and gets one transform. A tap (no movement) goes to onTap; in drawing
// mode a one-finger drag goes to onDraw(points, finished) instead. Points are in sheet mm.
function makeViewer(view, sheet, { skip, onZoom, onTap, onDraw } = {}) {
  const V = { k: 1, x: 0, y: 0, fit: true, drawing: false };
  V.place = () => { sheet.style.transform = `translate(${V.x}px, ${V.y}px) scale(${V.k})`; };
  V.fitTo = (w, h) => {
    const pad = 28;
    V.k = Math.max(0.01, Math.min((view.clientWidth - 2 * pad) / w, (view.clientHeight - 2 * pad) / h));
    V.x = (view.clientWidth - w * V.k) / 2; V.y = (view.clientHeight - h * V.k) / 2;
    V.fit = true; V.place();
  };
  V.zoom = (f, cx, cy) => {
    const r = view.getBoundingClientRect();
    if (cx === undefined) { cx = r.width / 2; cy = r.height / 2; } else { cx -= r.left; cy -= r.top; }
    const k = Math.max(0.02, Math.min(40, V.k * f)); f = k / V.k;
    V.x = cx - (cx - V.x) * f; V.y = cy - (cy - V.y) * f; V.k = k; V.fit = false;
    V.place(); if (onZoom) onZoom();
  };
  V.toSheet = (cx, cy) => { const r = view.getBoundingClientRect(); return [(cx - r.left - V.x) / V.k, (cy - r.top - V.y) / V.k]; };
  const ptr = new Map();
  let last = null, start = null, moved = false, draw = null;
  const mid = () => { const p = [...ptr.values()]; return p.length > 1 ? [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2, Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1])] : [p[0][0], p[0][1], 0]; };
  view.addEventListener("pointerdown", (e) => {
    if (skip && e.target.closest(skip)) return;
    try { view.setPointerCapture(e.pointerId); } catch (_) {}
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptr.size === 1) {
      start = [e.clientX, e.clientY]; moved = false;
      if (V.drawing && onDraw) { draw = [V.toSheet(e.clientX, e.clientY)]; onDraw(draw, false); return; }
    } else if (draw) { draw = null; onDraw(null, true); }        // a second finger: zoom, not draw
    last = mid(); view.classList.add("panning");
  });
  view.addEventListener("pointermove", (e) => {
    if (!ptr.has(e.pointerId)) return;
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 6) moved = true;
    if (draw) { draw.push(V.toSheet(e.clientX, e.clientY)); onDraw(draw, false); return; }
    const m = mid();
    V.x += m[0] - last[0]; V.y += m[1] - last[1]; V.fit = false; V.place();
    if (m[2] && last[2]) V.zoom(m[2] / last[2], m[0], m[1]);
    last = m;
  });
  const up = (e) => {
    if (!ptr.has(e.pointerId)) return;
    const one = ptr.size === 1;
    ptr.delete(e.pointerId);
    if (draw && one) { const d = draw; draw = null; onDraw(d, true); }
    else if (one && !moved && start && onTap && e.type === "pointerup") onTap(V.toSheet(e.clientX, e.clientY));
    if (ptr.size) last = mid(); else { view.classList.remove("panning"); start = null; }
  };
  view.addEventListener("pointerup", up); view.addEventListener("pointercancel", up);
  view.addEventListener("wheel", (e) => { e.preventDefault(); V.zoom(Math.exp(-e.deltaY * 0.002), e.clientX, e.clientY); }, { passive: false });
  return V;
}

/* ================= arrange pages: the whole join, full screen ================= */
// Shows every page of the join at once with its number, so the order and the overlaps can be
// set by eye. Pages are drawn once at a low density and then only re-placed, so the sliders
// move the tiles live. Nothing changes on the table until Done.
const AR = { d: null, cache: new Map(), q: 2, size: null, gen: 0, raf: 0, v: null };
const arEl = (id) => document.getElementById(id);
async function arrangeOpen() {
  if (!S.pdf || !S.stitch) return;
  const d = AR.d = clone(S.stitch);
  [d.gapX, d.gapY] = gapsOf(d);
  d.turn = d.turn || 0; d.blank = d.blank | 0; d.order = d.order || "rows";
  AR.v.fit = true; AR.gen++; AR.labels = null;
  if (AR.labelPdf !== S.pdf) { AR.labelCache = null; AR.labelPdf = S.pdf; }
  arEl("arrange").hidden = false;
  arEl("arName").textContent = S.fileName || "";
  await arPageSize();
  arSync(); arDraw(); arLoad();
}
function arrangeClose(apply) {
  arEl("arrange").hidden = true; AR.gen++;
  if (!apply || !AR.d) return;
  const d = AR.d;
  d.overlap = Math.max(0, -Math.min(d.gapX, d.gapY));
  Object.assign(S.stitch, d);
  syncStitchInputs(); renderPage(); saveState();
}
async function arPageSize() {
  const pages = stitchPages(AR.d), n = pages.find((x) => x > 0) || 1;
  AR.size = render.pageMM(await S.pdf.getPage(n), AR.d.turn);
  // about 10 megapixels for the whole sheet: sharp enough to see lines meet, quick to draw
  const area = AR.size.w * AR.size.h * Math.max(1, pages.length);
  AR.q = Math.max(0.8, Math.min(3, Math.sqrt(10e6 / area)));
}
// render the pages the join uses, one by one, redrawing as they arrive
async function arLoad() {
  const gen = AR.gen, turn = AR.d.turn;
  for (const n of [...new Set(stitchPages(AR.d).filter((x) => x > 0))]) {
    const key = n + ":" + turn + ":" + AR.q;
    if (AR.cache.has(key)) continue;
    const { canvas, task } = render.drawPage(await S.pdf.getPage(n), AR.q, { pxPerMM: AR.q, occ: S.occ, turn });
    await task.promise;
    if (gen !== AR.gen) return;
    AR.cache.set(key, canvas);
    arDraw();
  }
}
const arLayout = () => render.sheetLayout(stitchPages(AR.d).length, AR.size, stitchLayout(AR.d));
function arDraw() {
  cancelAnimationFrame(AR.raf);
  AR.raf = requestAnimationFrame(() => {
    if (arEl("arrange").hidden || !AR.size) return;
    const d = AR.d, pages = stitchPages(d), lay = arLayout(), q = AR.q;
    const c = arEl("arCanvas"), g = c.getContext("2d");
    c.width = Math.ceil(lay.wMM * q); c.height = Math.ceil(lay.hMM * q);
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    pages.forEach((n, i) => { const src = n && AR.cache.get(n + ":" + d.turn + ":" + q); if (src) render.drawTile(g, q, lay, i, src, q, null); });
    g.globalCompositeOperation = "source-over";
    AR.joined = d.joinLines ? render.joinLines(g, q, lay, pages) : 0;
    const sh = arEl("arSheet");
    sh.style.width = lay.wMM + "px"; sh.style.height = lay.hMM + "px";
    if (AR.v.fit) AR.v.fitTo(lay.wMM, lay.hMM);
    arOverlay(lay, pages);
    arEl("arCols").textContent = lay.cols; arEl("arRows").textContent = lay.rows;
    arEl("arInfo").textContent = t("{n} pages · {w} × {h} cm", { n: pages.filter(Boolean).length, w: (lay.wMM / 10).toFixed(1), h: (lay.hMM / 10).toFixed(1) })
      + (d.joinLines ? t(" · {n} lines joined", { n: AR.joined }) : "") + (AR.note ? " · " + AR.note : "");
  });
}
// page numbers, tile edges and column / row numbers, sized in screen px whatever the zoom
function arOverlay(lay, pages) {
  const o = arEl("arOver"), k = AR.v.k, px = (v) => v / k;
  o.setAttribute("width", lay.wMM); o.setAttribute("height", lay.hMM);
  o.setAttribute("viewBox", `0 0 ${lay.wMM} ${lay.hMM}`);
  const kids = [];
  pages.forEach((n, i) => {
    const [x, y] = lay.pos(i);
    kids.push(svgEl("rect", { x, y, width: lay.cw, height: lay.ch, class: n ? "tile" : "tile empty" }));
    const label = n ? String(n) : "·", w = px(8 + 7 * label.length), h = px(16);
    kids.push(svgEl("rect", { x, y, width: w, height: h, class: "badge" }));
    const t = svgEl("text", { x: x + px(4), y: y + px(12), class: "num", "font-size": px(11) });
    t.textContent = label; kids.push(t);
  });
  for (let c = 0; c < lay.cols; c++) {
    const t = svgEl("text", { x: c * lay.sx + lay.cw / 2, y: -px(6), class: "ruler", "font-size": px(10), "text-anchor": "middle" });
    t.textContent = c + 1; kids.push(t);
  }
  for (let r = 0; r < lay.rows; r++) {
    const t = svgEl("text", { x: -px(8), y: r * lay.sy + lay.ch / 2, class: "ruler", "font-size": px(10), "text-anchor": "end" });
    t.textContent = r + 1; kids.push(t);
  }
  o.replaceChildren(...kids);
}
function arSync() {
  const d = AR.d, same = ["r", "b", "l"].every((k) => d.trim[k] === d.trim.t);
  if (document.activeElement !== arEl("arPages")) arEl("arPages").value = d.pages;
  arEl("arBlank").textContent = d.blank;
  arEl("arTurn").textContent = `⟳ ${d.turn}°`;
  arEl("arOrder").textContent = d.order === "cols" ? t("Column by column ↓") : t("Row by row →");
  arEl("arRevCols").classList.toggle("on", !!d.revCols); arEl("arRevRows").classList.toggle("on", !!d.revRows);
  arEl("arTrim").textContent = same ? `${d.trim.t} ${t("mm")}` : t("mixed");
  arEl("arGapX").value = d.gapX; arEl("arGapXv").textContent = `${d.gapX} ${t("mm")}`;
  arEl("arGapY").value = d.gapY; arEl("arGapYv").textContent = `${d.gapY} ${t("mm")}`;
  arEl("arJoin").classList.toggle("on", !!d.joinLines);
}
function arChange(fn, relayout = true) {
  AR.note = "";
  fn(AR.d);
  if (relayout) AR.v.fit = true;
  arSync(); arDraw();
}
function bindArrange() {
  arEl("arOpen") && (arEl("arOpen").onclick = arrangeOpen);
  arEl("arCancel").onclick = () => arrangeClose(false);
  arEl("arDone").onclick = () => arrangeClose(true);
  AR.v = makeViewer(arEl("arView"), arEl("arSheet"), { skip: "#arZoom", onZoom: () => arOverlay(arLayout(), stitchPages(AR.d)) });
  arEl("arIn").onclick = () => AR.v.zoom(1.4);
  arEl("arOut").onclick = () => AR.v.zoom(1 / 1.4);
  arEl("arFit").onclick = () => { AR.v.fit = true; arDraw(); };
  arEl("arrange").querySelector("footer").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ar]");
    if (!b) return;
    const [what, by] = b.dataset.ar.split(":"), v = +by;
    arChange((d) => {
      const n = stitchPages(d).length;
      if (what === "cols") d.cols = Math.max(1, Math.min(n, arLayout().cols + v));
      if (what === "rows") { const r = Math.max(1, Math.min(n, arLayout().rows + v)); d.cols = Math.ceil(n / r); }
      if (what === "blank") d.blank = Math.max(0, Math.min(40, d.blank + v));
      if (what === "trim") for (const k of ["t", "r", "b", "l"]) d.trim[k] = Math.max(0, +(d.trim[k] + v).toFixed(1));
      if (what === "gapX" || what === "gapY") d[what] = Math.max(-40, Math.min(20, +(d[what] + v).toFixed(1)));
    }, what !== "gapX" && what !== "gapY" && what !== "trim");
    if (what === "blank") arLoad();
  });
  arEl("arPages").onchange = (e) => { arChange((d) => { d.pages = e.target.value.trim() || `1-${S.pdf.numPages}`; }); arLoad(); };
  arEl("arTurn").onclick = async () => {
    AR.d.turn = (AR.d.turn + 90) % 360; AR.gen++;
    await arPageSize(); arChange(() => {}); arLoad();
  };
  arEl("arOrder").onclick = () => arChange((d) => { d.order = d.order === "cols" ? "rows" : "cols"; });
  arEl("arJoin").onclick = () => arChange((d) => { d.joinLines = !d.joinLines; }, false);
  // pressed again, the letters are taken as columns instead of rows
  arEl("arLabels").onclick = async () => {
    const b = arEl("arLabels"), asCols = AR.labels === "rows";
    b.disabled = true;
    try {
      AR.labelCache = AR.labelCache || await pageLabels();
      const o = labelOrder(AR.labelCache, asCols);
      if (!o.pages) { AR.note = o.why; arDraw(); return; }
      AR.labels = asCols ? "cols" : "rows";
      arChange((d) => Object.assign(d, { pages: o.pages, cols: o.cols, order: o.order, blank: 0, revCols: false, revRows: false }));
      arLoad();
      AR.note = t(asCols ? "placed by labels, letters are columns (press again to swap)" : "placed by labels, letters are rows (press again to swap)")
        + (o.left ? t(" · {n} pages without a label left out", { n: o.left }) : "");
    } finally { b.disabled = false; }
  };
  arEl("arRevCols").onclick = () => arChange((d) => { d.revCols = !d.revCols; }, false);
  arEl("arRevRows").onclick = () => arChange((d) => { d.revRows = !d.revRows; }, false);
  for (const id of ["arGapX", "arGapY"]) arEl(id).oninput = (e) => arChange((d) => { d[id === "arGapX" ? "gapX" : "gapY"] = +e.target.value; }, false);
  addEventListener("resize", () => { if (!arEl("arrange").hidden && AR.v.fit) arDraw(); });
}
bindArrange();

/* ================= mark pieces: full screen ================= */
// The sheet on white, as PP.pieces sees it. Tap inside a piece to take it (tap again to let it
// go), draw round one the finder can't close, or find them all. Nothing changes on the table
// until Done. The pieces already marked keep where they've been moved to.
const MK = { list: [], an: null, img: null, q: 2, w: 0, h: 0, gap: 1, gen: 0, v: null, live: null };
async function markOpen() {
  if (!S.pdf || !S.pat.w) return;
  const e = curPieces(), fresh = !e || e.sig !== layoutSig();
  MK.list = fresh ? [] : clone(e.list);
  MK.gap = (e && e.gap) || 1;
  MK.live = null; MK.an = null; MK.v.fit = true; MK.v.drawing = false;
  const gen = ++MK.gen;
  arEl("marker").hidden = false;
  arEl("mkName").textContent = S.fileName || "";
  markTool("tap"); markSync();
  arEl("mkInfo").textContent = t("Reading the sheet…");
  // the sheet on white with every line as drawn (no extra weight), the hidden sizes off
  const area = S.pat.w * S.pat.h, q = Math.min(4, Math.sqrt(6e6 / area));
  const opts = { pxPerMM: q, occ: S.occ, minLineDevicePx: 0, color: null, hide: new Set(S.gone) };
  const r = S.stitch ? await render.renderStitched(S.pdf, stitchPages(S.stitch), stitchLayout(S.stitch), opts)
    : await render.renderPage(await S.pdf.getPage(S.pageNum), opts);
  await r.done;
  if (gen !== MK.gen) return;
  const c = arEl("mkCanvas");
  c.width = r.canvas.width; c.height = r.canvas.height;
  c.getContext("2d").drawImage(r.canvas, 0, 0);
  MK.q = c.width / r.wMM; MK.w = r.wMM; MK.h = r.hMM;
  MK.img = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  markAnalyse();
}
function markAnalyse() {
  MK.an = PP.pieces.analyse(MK.img, MK.q, MK.gap);
  markDraw();
}
function markClose(apply) {
  arEl("marker").hidden = true; MK.gen++;
  if (!apply) return;
  S.pieces[lineKey()] = { list: MK.list, gap: MK.gap, sig: layoutSig(), sheet: false };
  S.selPiece = null;
  buildPieces(); saveState();
  if (MK.list.length) showFly("pieces");
}
function markDraw() {        // cheap (the sheet is one canvas): draw now
  if (arEl("marker").hidden || !MK.w) return;
  const sh = arEl("mkSheet");
  sh.style.width = MK.w + "px"; sh.style.height = MK.h + "px";
  if (MK.v.fit) MK.v.fitTo(MK.w, MK.h);
  markOverlay();
  markSync();
}
function markOverlay() {
  const o = arEl("mkOver"), px = (v) => v / MK.v.k;
  o.setAttribute("width", MK.w); o.setAttribute("height", MK.h); o.setAttribute("viewBox", `0 0 ${MK.w} ${MK.h}`);
  const kids = MK.list.map((pc) => svgEl("polygon", { points: pc.poly.map((q) => q.join(",")).join(" "), class: "mk-piece" }));
  MK.list.forEach((pc, i) => {
    const t = svgEl("text", { x: pc.c[0], y: pc.c[1], class: "mk-num", "font-size": px(16), "text-anchor": "middle", "dominant-baseline": "middle" });
    t.textContent = i + 1; kids.push(t);
  });
  if (MK.live && MK.live.length > 1) kids.push(svgEl("polyline", { points: MK.live.map((q) => q.join(",")).join(" "), class: "mk-live" }));
  o.replaceChildren(...kids);
}
function markSync() {
  arEl("mkGap").textContent = `${MK.gap} ${t("mm")}`;
  const n = MK.list.length;
  arEl("mkInfo").textContent = !MK.an ? arEl("mkInfo").textContent : n ? tn(n, "{n} piece", "{n} pieces") : t("No pieces yet");
}
function markTool(t) {
  MK.v.drawing = t === "draw";
  arEl("mkTap").classList.toggle("on", t === "tap"); arEl("mkDraw").classList.toggle("on", t === "draw");
}
function markTap(P) {
  if (!MK.an) return;
  const hit = MK.list.findIndex((pc) => PP.pieces.hits(P, pc.poly));
  if (hit >= 0) { MK.list.splice(hit, 1); markDraw(); return; }       // tap a marked piece: let it go
  const poly = MK.an.at(P[0], P[1]);
  if (!poly) { arEl("mkInfo").textContent = t("No closed outline there: draw round it, or raise Close gaps"); return; }
  MK.list.push(newPiece(poly, MK.list));
  markDraw();
}
function markFindAll() {
  if (!MK.an) return;
  for (const poly of MK.an.find()) {
    const nw = newPiece(poly, MK.list);
    // skip what's already marked: its centre inside a marked piece, or a marked piece's centre inside it
    if (MK.list.some((pc) => PP.pieces.inPoly(nw.c, pc.poly) || PP.pieces.inPoly(pc.c, poly))) continue;
    MK.list.push(nw);
  }
  markDraw();
}
function bindMarker() {
  MK.v = makeViewer(arEl("mkView"), arEl("mkSheet"), {
    skip: "#mkZoom", onZoom: markOverlay, onTap: markTap,
    onDraw: (pts, done) => {
      MK.live = done ? null : pts;
      if (done && pts && pts.length > 2) {
        const poly = PP.pieces.simplify(pts, 0.5).map(([x, y]) => [+x.toFixed(1), +y.toFixed(1)]);
        const [x0, y0, x1, y1] = PP.pieces.box(poly);
        if ((x1 - x0) * (y1 - y0) > 100) MK.list.push(newPiece(poly, MK.list));
      }
      markOverlay(); markSync();
    },
  });
  arEl("mkIn").onclick = () => MK.v.zoom(1.4);
  arEl("mkOut").onclick = () => MK.v.zoom(1 / 1.4);
  arEl("mkFit").onclick = () => { MK.v.fit = true; markDraw(); };
  arEl("mkTap").onclick = () => markTool("tap");
  arEl("mkDraw").onclick = () => markTool("draw");
  arEl("mkFind").onclick = markFindAll;
  arEl("mkClear").onclick = () => { MK.list = []; markDraw(); };
  arEl("mkGapM").onclick = () => { MK.gap = Math.max(0, +(MK.gap - 0.5).toFixed(1)); if (MK.img) markAnalyse(); markSync(); };
  arEl("mkGapP").onclick = () => { MK.gap = Math.min(10, +(MK.gap + 0.5).toFixed(1)); if (MK.img) markAnalyse(); markSync(); };
  arEl("mkCancel").onclick = () => markClose(false);
  arEl("mkDone").onclick = () => markClose(true);
  addEventListener("resize", () => { if (!arEl("marker").hidden && MK.v.fit) markDraw(); });
}
bindMarker();

// the Pieces flyout
$("pcMark").onclick = markOpen;
$("pcSheet").onchange = (e) => { const en = curPieces(); if (en) { en.sheet = e.target.checked; S.selPiece = null; buildPieces(); saveState(); } };
$("pcAll").onclick = () => { const en = curPieces(); if (en) { en.list.forEach((pc) => (pc.show = true)); pieceChanged(); buildPieceList(); } };
$("pcUncut").onclick = () => { const en = curPieces(); if (en) { en.list.forEach((pc) => (pc.show = !pc.cut)); S.selPiece = null; pieceChanged(); buildPieceList(); } };
$("pcBack").onclick = () => { const en = curPieces(); if (en) { en.list.forEach((pc) => Object.assign(pc, { dx: 0, dy: 0, rot: 0, flip: false })); pieceChanged(); } };
$("pcGrain").onclick = () => setPieceTool(S.pieceTool === "grain" ? null : "grain");
$("pcFold").onclick = () => setPieceTool(S.pieceTool === "fold" ? null : "fold");
$("pcAlong").onclick = () => alignGrain(selPiece(), "along");
$("pcAcross").onclick = () => alignGrain(selPiece(), "across");
$("pcBias").onclick = () => alignGrain(selPiece(), "bias");
$("pcUnfold").onclick = () => { const pc = selPiece(); if (pc) { pc.fold = null; buildPieces(); saveState(); } };
$("pcForget").onclick = () => { delete S.pieces[lineKey()]; S.selPiece = null; buildPieces(); saveState(); };

/* ================= start ================= */
$("lang").value = PP.i18n.lang;
$("lang").onchange = (e) => PP.i18n.setLang(e.target.value);     // reloads: the markup is translated once
$("statsOn").checked = PP.store.get("stats", true) !== false;
$("statsOn").onchange = (e) => { if (!e.target.checked) PP.stats.counts.clear(); PP.store.set("stats", e.target.checked); };
S.view = Object.assign(S.view, store.get("view", {}));
$("mode").value = S.view.mode; $("weight").value = S.view.weight;
$("showGrid").checked = S.view.grid; $("showCheck").checked = S.view.check;
applyView();
S.cal = store.get("calibration");
if (S.cal && S.cal.corners && S.cal.corners.length === 4 && geo.isGoodQuad(S.cal.corners)) {
  setMode(false); setCorners(S.cal.corners);
} else {
  S.cal = null; startCalibrating();
}
refreshRecent();

PP.app = { pieceFrame, onKnob, sheetToScreen, pageLabels, labelOrder, pageList, pickPiece, HIST, histStep, alignGrain, mirrorPt, pieceLocal, straightLine, pieceToSheet, sheetToPiece, pieceAtSheet, layoutSig, markOpen: (...a) => markOpen(...a), MK: () => MK, arrangeOpen, arrangeClose, AR, S, PH, setRot, lineAt, showDots, openPhoto, openPdf, usePreset, visToLayout, layoutToVis, screenToMat, matToScreen, setCorners, saveCalibration, startCalibrating, renderPage, mismatch, patToMat, matToPat, setScale, setLineLength, scaleFromLine, tableLen, curLines };   // for tests
})();
