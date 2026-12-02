# Calibrating from a photo (PP #372), in headless Chrome over file://.
# Run: python3 tests/autocal.py
#
# The photo is synthetic, drawn in the page: a mat seen in perspective (mat -> photo homography
# chosen here) and the app's dots drawn where a projector with KNOWN corners G would put them
# (screen -> photo = (mat -> photo) o (mat -> screen)^-1), with blur, noise, a dim spill of
# projector black and JPEG. The solver only gets the JPEG and four taps; it never sees G.
# Taps go through real pointer events on the photo canvas at the exact mat corners; tap
# precision is the user's job (the magnifier helps), so the test measures the solver.
import os, pathlib, sys
sys.path.insert(0, os.path.dirname(__file__))
import cdp

root = pathlib.Path(__file__).resolve().parent.parent
wait = lambda ms: f"await new Promise(r => setTimeout(r, {ms}));"
# $ also looks in the control window once the panel has moved there (window.ctlDoc)
step = lambda body: f"(async () => {{ const A = PP.app, S = A.S, G = PP.geo, $ = (i) => document.getElementById(i) || (window.ctlDoc && window.ctlDoc.getElementById(i)); {body} }})()"

# Builds a photo and feeds it through the real file input; window.T keeps the truth for checks.
# opts: photoQuad = where the mat corners TL,TR,BR,BL land in the photo; drop = dot indices to leave out;
# truth = the true handles as fractions of the window; paper = a white sheet in view; camera = through the page camera.
make = r"""
window.makePhoto = async (opts) => {
  const W = innerWidth, H = innerHeight, mat = [[0, 0], [900, 0], [900, 600], [0, 600]];
  const truth = (opts.truth || [[0.17, 0.2], [0.86, 0.22], [0.84, 0.87], [0.15, 0.84]]).map(([fx, fy]) => [fx * W, fy * H]);  // G: handles
  const Hms = G.homography(mat, truth), Hmp = G.homography(mat, opts.photoQuad);
  const Hsm = G.invert3(Hms), sp = (x, y) => G.apply(Hmp, ...G.apply(Hsm, x, y));   // screen -> photo, from G only
  const c = document.createElement('canvas'); c.width = 1800; c.height = 1350;
  const g = c.getContext('2d');
  g.fillStyle = '#3b332b'; g.fillRect(0, 0, c.width, c.height);                       // table
  const poly = (pts, fill) => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fillStyle = fill; g.fill(); };
  poly([[0,0],[W,0],[W,H],[0,H]].map(([x, y]) => sp(x, y)), 'rgba(90,90,110,.25)');   // projector black is not quite black
  poly([[-40,-40],[940,-40],[940,640],[-40,640]].map(([x, y]) => G.apply(Hmp, x, y)), '#2f5d4a');  // mat, with a border
  g.strokeStyle = '#cfe8da'; g.lineWidth = 1.2;
  for (let x = 0; x <= 900; x += 10) { g.globalAlpha = x % 50 ? .35 : .8; g.beginPath(); g.moveTo(...G.apply(Hmp, x, 0)); g.lineTo(...G.apply(Hmp, x, 600)); g.stroke(); }
  for (let y = 0; y <= 600; y += 10) { g.globalAlpha = y % 50 ? .35 : .8; g.beginPath(); g.moveTo(...G.apply(Hmp, 0, y)); g.lineTo(...G.apply(Hmp, 900, y)); g.stroke(); }
  g.globalAlpha = 1;
  if (opts.paper) { g.fillStyle = '#f4f1ea'; g.fillRect(1460, 60, 260, 190); }     // a sheet of paper off the mat, lit by the room
  const m = PP.autocal.markers(W, H);
  g.filter = 'blur(1.5px)';
  m.pts.forEach(([x, y], i) => {
    if ((opts.drop || []).includes(i)) return;
    poly(Array.from({ length: 64 }, (_, k) => sp(x + m.r * Math.cos(k / 64 * 2 * Math.PI), y + m.r * Math.sin(k / 64 * 2 * Math.PI))), '#fffdf2');
  });
  g.filter = 'none';
  const d = g.getImageData(0, 0, c.width, c.height);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  for (let i = 0; i < d.data.length; i += 4) { const n = rnd() * 16; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; }
  g.putImageData(d, 0, 0);
  let during = null;
  if (opts.camera) {          // the page's own camera, fed by this canvas instead of a lens
    const stream = c.captureStream(0), tr = stream.getVideoTracks()[0], tick = setInterval(() => tr.requestFrame(), 50);
    navigator.mediaDevices.getUserMedia = async () => stream;
    $('camBtn').click();
    for (let i = 0; i < 50 && !$('camVideo').videoWidth; i++) await new Promise((r) => setTimeout(r, 100));
    // no shutter: the dots stay up, the preview is never shown, the photo is taken once the dots are seen
    during = [!$('dots').hidden, !$('cam').hidden, $('camVideo').getBoundingClientRect().width <= 2, /of 6 dots seen/.test($('camMsg').textContent)];
    for (let i = 0; i < 50 && $('photoView').hidden; i++) await new Promise((r) => setTimeout(r, 100));
    clearInterval(tick);
    window.T = { truth, during, live: tr.readyState, photoMat: opts.photoQuad.map(([x, y]) => [x * A.PH.img.width / c.width, y * A.PH.img.height / c.height]) };
    return $('photoMsg').textContent;
  }
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
  const dt = new DataTransfer(); dt.items.add(new File([blob], 'table.jpg', { type: 'image/jpeg' }));
  $('photoFile').files = dt.files; $('photoFile').dispatchEvent(new Event('change'));
  for (let i = 0; i < 50 && $('photoView').hidden; i++) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 100));
  window.T = { truth, photoMat: opts.photoQuad.map(([x, y]) => [x * A.PH.img.width / c.width, y * A.PH.img.height / c.height]) };
  return $('photoMsg').textContent;
};
// tap at photo pixels through the canvas, using its on-screen fit (computed here, not taken from the app)
window.fit = () => {
  const cv = $('photoCanvas'), r = cv.getBoundingClientRect(), im = A.PH.img, k = Math.min(r.width / im.width, r.height / im.height);
  return { cv, r, k, ox: (r.width - im.width * k) / 2, oy: (r.height - im.height * k) / 2 };
};
window.ptr = (type, [x, y], dx = 0) => {      // a pointer event at photo pixels (+ dx css px), in the canvas's own window
  const { cv, r, k, ox, oy } = fit(), PE = cv.ownerDocument.defaultView.PointerEvent;
  cv.dispatchEvent(new PE(type, { clientX: r.left + ox + x * k + dx, clientY: r.top + oy + y * k, pointerId: 1, bubbles: true, isPrimary: true }));
};
window.tap = (pts) => { for (const p of pts) { ptr('pointerdown', p); ptr('pointerup', p); } };
window.err = () => Math.max(...S.edit.corners.map((p, i) => Math.hypot(p[0] - T.truth[i][0], p[1] - T.truth[i][1])));
return true;
"""

front = [[430, 300], [1400, 360], [1530, 1120], [300, 1040]]           # from the front, a bit to the side
other_side = [[1500, 1080], [380, 1000], [480, 290], [1360, 250]]       # from across the table: upside down
mirrored = [[1400, 300], [430, 360], [300, 1120], [1530, 1040]]          # front camera: mirrored

checks = [
    ("set up", step(make), True),
    ("dots show on the projector, panel hidden", step("A.startCalibrating(); $('dotsBtn').click(); "
        "const r = [document.querySelectorAll('#dots circle').length, getComputedStyle($('panel')).visibility]; "
        "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true })); "
        "return [...r, $('dots').hidden, getComputedStyle($('panel')).visibility];"), [6, "hidden", True, "visible"]),
    ("dots sit at the recorded screen pixels", step("A.showDots(true); const c = [...document.querySelectorAll('#dots circle')].map((e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); "
        "A.showDots(false); return c.every((p, i) => Math.hypot(p[0] - A.PH.dots.pts[i][0], p[1] - A.PH.dots.pts[i][1]) < 0.5);"), True),
    ("photo: the 6 dots are found", step(f"return (await makePhoto({{ photoQuad: {front} }})).startsWith('Found the 6 dots');"), True),
    ("Use waits for 4 taps", step("tap(T.photoMat.slice(0, 3)); const a = $('photoUse').disabled; tap(T.photoMat.slice(3)); return [a, $('photoUse').disabled];"), [True, False]),
    ("corners within 2 px", step("$('photoUse').click(); return [$('photoView').hidden, err() < 2, +err().toFixed(2)];"), None),
    ("calibrate tab says so", step("return $('calMsg').textContent.startsWith('Corners set from the photo');"), True),
    ("still adjustable, then Save", step("const n = S.edit.corners.map((p) => p.slice()); n[0][0] += 3; A.setCorners(n); A.saveCalibration(); "
        "return [!S.edit, Math.abs(S.cal.corners[0][0] - T.truth[0][0] - 3) < 2];"), [True, True]),
    ("photo from across the table", step(f"A.startCalibrating(); await makePhoto({{ photoQuad: {other_side} }}); tap(T.photoMat); $('photoUse').click(); "
        "return [err() < 2, `${err().toFixed(2)} px | ${innerWidth}×${innerHeight} | photo: ${$('photoMsg').textContent} | cal: ${$('calMsg').textContent}`];"), None),
    ("mirrored photo, taps in any order", step(f"await makePhoto({{ photoQuad: {mirrored} }}); tap([2, 0, 3, 1].map((i) => T.photoMat[i])); $('photoUse').click(); return [err() < 2, +err().toFixed(2)];"), None),
    ("white paper in the photo too", step(f"await makePhoto({{ photoQuad: {front}, paper: true }}); tap(T.photoMat); $('photoUse').click(); return [err() < 2, +err().toFixed(2)];"), None),
    ("camera on this page: found the dots", step(f"A.startCalibrating(); return (await makePhoto({{ photoQuad: {front}, camera: true }})).startsWith('Found the 6 dots');"), True),
    ("  dots stay on, no preview, count shown; camera stopped", step("return [...T.during, T.live];"), [True, True, True, True, "ended"]),
    ("  corners within 2 px", step("tap(T.photoMat); $('photoUse').click(); return [err() < 2, +err().toFixed(2)];"), None),
    ("camera refused: says so, no dots left up", step("navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }; "
        f"$('camBtn').click(); {wait(100)} return [$('calMsg').textContent.startsWith(\"The camera didn't start\"), $('dots').hidden];"), [True, True]),
    ("photo that won't open (HEIC in Chrome): says so", step("const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array([0, 1, 2, 3])], 'IMG_1.heic', { type: 'image/heic' })); "
        f"$('photoFile').files = dt.files; $('photoFile').dispatchEvent(new Event('change')); {wait(300)} "
        "return [$('calMsg').textContent.startsWith(\"Couldn't open that photo\"), $('photoView').hidden];"), [True, True]),
    ("drag a point: magnifier shows, point follows", step(f"await makePhoto({{ photoQuad: {front} }}); tap(T.photoMat); const p0 = A.PH.taps[0].slice(); "
        "ptr('pointerdown', p0); ptr('pointermove', p0, 20); const dragging = A.PH.drag; "
        "const { cv, r } = fit(), dpr = devicePixelRatio, lx = r.width - 168;"     # point 0 is on the left, so the magnifier is top-right
        "const px = cv.getContext('2d').getImageData(Math.round(lx * dpr), Math.round(88 * dpr), 1, 1).data; "
        "ptr('pointerup', p0, 20); const moved = A.PH.taps[0][0] - p0[0], want = 20 / fit().k; "
        "return [dragging, px[0] > 200 && px[1] > 200 && px[2] > 200, Math.abs(moved - want) < 0.01, A.PH.drag];"), [0, True, True, -1]),
    ("Undo removes the last tap", step("$('photoUndo').click(); const a = [A.PH.taps.length, $('photoUse').disabled]; $('photoUndo').click(); "
        "$('photoCancel').click(); return [...a, A.PH.taps.length];"), [3, True, 0]),
    ("dots shown at another window size: says retake", step(f"A.showDots(true); A.showDots(false); const real = A.PH.dots.screen; A.PH.dots.screen = {{ w: 1, h: 1, fullscreen: false }}; "
        f"await makePhoto({{ photoQuad: {front} }}); tap(T.photoMat); $('photoUse').click(); A.PH.dots.screen = real; "
        "return $('calMsg').textContent.startsWith('The dots were shown at 1×1');"), True),
    ("a corner off the screen: says so", step(f"await makePhoto({{ photoQuad: {front}, truth: [[-0.03, 0.2], [0.86, 0.22], [0.84, 0.87], [0.15, 0.84]] }}); "
        "tap(T.photoMat); $('photoUse').click(); return [err() < 2, $('calMsg').textContent.includes('off the screen'), +err().toFixed(2)];"), None),
    ("control window: photo opens there, corners within 2 px", step(f"$('popOut').click(); {wait(300)} window.ctlDoc = window.open('', 'pleats-controls').document; "
        f"await makePhoto({{ photoQuad: {front} }}); const there = !window.ctlDoc.getElementById('photoView').hidden && !document.getElementById('photoView'); "
        "tap(T.photoMat); $('photoUse').click(); const e = err(); "
        f"window.ctlDoc.getElementById('dock').click(); {wait(400)} window.ctlDoc = null; "
        "return [there && e < 2, !!document.querySelector('body > #panel'), +e.toFixed(2)];"), None),
    ("a dot missing: says so, corners untouched", step(f"const before = JSON.stringify(S.edit.corners); const m = await makePhoto({{ photoQuad: {front}, drop: [4] }}); "
        "tap(T.photoMat); const r = [m.startsWith('Found 5 bright spots') || m, $('photoUse').disabled]; $('photoCancel').click(); "
        "return [...r, JSON.stringify(S.edit.corners) === before, $('photoView').hidden];"), [True, True, True, True]),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    good = (isinstance(got, list) and got[0] is True and (len(got) < 3 or got[1] is True)) if want is None else got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + (f" {got}" if want is None and good else "") + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
