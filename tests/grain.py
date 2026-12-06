# Grainline and fold on pieces.   Run: python3 tests/grain.py
# examples/test-pieces.pdf: piece A has a grainline arrow from (130,60) to (130,150); piece C is the
# box (440,40)-(540,140), its left edge x = 440 goes on the fold.
import base64, os, pathlib, sys
sys.path.insert(0, os.path.dirname(__file__))
import cdp

root = pathlib.Path(__file__).resolve().parent.parent
pdf = base64.b64encode((root / "examples/test-pieces.pdf").read_bytes()).decode()
wait = lambda ms: f"await new Promise(r => setTimeout(r, {ms}));"
pre = ("const A = PP.app, S = A.S, $ = (i) => document.getElementById(i);"
       "const H = (p) => { const m = A.patToMat(p); return PP.geo.apply(S.H, m[0], m[1]); };"
       "const st = $('stage'), tap = ([x, y]) => { for (const t of ['pointerdown', 'pointerup']) st.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: 3, bubbles: true })); };"
       "const list = () => S.pieces[Object.keys(S.pieces)[0]].list, byX = (x) => list().find((p) => Math.abs(PP.pieces.box(p.poly)[0] - x) < 6);"
       # the grainline's angle on the mat, 0..180, measured from the mat's long side
       "const grainDeg = (pc) => { const a = A.patToMat(A.pieceToSheet(pc, pc.grain[0])), b = A.patToMat(A.pieceToSheet(pc, pc.grain[1]));"
       "  const base = S.cal.matW >= S.cal.matH ? 0 : 90; return Math.round(((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI - base) % 180 + 360) % 180); };")
# each step ends with a pause, so its changes are an undo step of their own (history waits for things to settle)
step = lambda body: f"(async () => {{ {pre} const r = await (async () => {{ {body} }})(); {wait(450)} return r; }})()"
open_ = (f"{{ const b = Uint8Array.from(atob('{pdf}'), c => c.charCodeAt(0));"
         f"await A.openPdf(new File([b], 'pieces.pdf')); {wait(2500)} }}")

checks = [
    ("calibrate", step("A.saveCalibration(); return true;"), True),
    ("open and mark the pieces", step(open_ + "await A.markOpen(); for (let i = 0; i < 100 && !A.MK().an; i++) " + wait(100)
        + "$('mkFind').click(); $('mkDone').click();" + wait(400) + "return list().length;"), 4),
    ("grainline tool needs a picked piece", step("$('pcGrain').click(); return [S.pieceTool || null, $('status').textContent];"),
        [None, "Pick a piece on the table first"]),
    ("tap A's printed grainline: it snaps to the line and A turns to lie along the table", step(
        "const a = byX(30); tap(H(A.pieceToSheet(a, [130, 100]))); $('pcGrain').click();"
        "tap(H(A.pieceToSheet(a, [131, 100])));" + wait(100)
        + "return [a.grain.map((p) => p.map(Math.round)), grainDeg(a), [0, 90].includes(Math.abs(a.rot) % 180), S.pieceTool || null, $('pcAlong').classList.contains('on')];"),
        [[[130, 60], [130, 150]], 0, True, None, True]),
    ("the whole pattern turned and mirrored: Across still lies across the table", step(
        "const a = byX(30); S.pat.rot = 30; S.pat.flip = true; $('pcAcross').click(); const across = grainDeg(a);"
        "$('pcBias').click(); const bias = grainDeg(a); $('pcAlong').click(); return [across, bias, grainDeg(a)];"), [90, 45, 0]),
    ("the picked piece's grainline is drawn across the table", step(
        "return document.querySelectorAll('#pieceGuide line.grain').length;"), 1),
    ("fold: tap C's left edge, the mirrored half appears", step(
        "S.pat.rot = 0; S.pat.flip = false; const c = byX(440); A.renderPage(); await A.renderPage();" + wait(200)
        + "tap(H(A.pieceToSheet(c, [490, 90]))); $('pcFold').click(); tap(H(A.pieceToSheet(c, [440.5, 90])));" + wait(200)
        + "return [c.fold.map((p) => p.map(Math.round)).sort((p, q) => p[1] - q[1]), document.querySelectorAll('#pieceLayer .piece-mirror').length, document.querySelectorAll('#pieceGuide line.fold').length];"),
        [[[440, 40], [440, 140]], 1, 1]),
    ("the mirrored half is drawn where the maths says, and picks the piece", step(
        "const c = byX(440), m = document.querySelector('#pieceLayer .piece-mirror').getBoundingClientRect();"
        "const p = H(A.pieceToSheet(c, A.mirrorPt(c, [500, 90])));"
        "return [p[0] > m.left && p[0] < m.right && p[1] > m.top && p[1] < m.bottom, A.pieceAtSheet([400, 90]) === c, A.pieceAtSheet([360, 200]) === null];"),
        [True, True, True]),
    ("move C: the half goes with it", step(
        "const c = byX(440); c.dx = -20; c.dy = 150; A.renderPage(); await A.renderPage();" + wait(200)
        + "const m = document.querySelector('#pieceLayer .piece-mirror').getBoundingClientRect(), p = H(A.pieceToSheet(c, A.mirrorPt(c, [500, 90])));"
        "return [p[0] > m.left && p[0] < m.right && p[1] > m.top && p[1] < m.bottom, A.pieceAtSheet([380, 240]) === c];"), [True, True]),
    ("a tap off any line sets nothing", step(
        "const c = byX(440), f = JSON.stringify(c.fold); $('pcFold').click(); tap(H(A.pieceToSheet(c, [490, 90])));"
        "return [JSON.stringify(c.fold) === f, $('status').textContent.startsWith('No straight line')];"), [True, True]),
    ("No fold takes the half away; undo brings it back", step(
        "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); $('pcUnfold').click();" + wait(500)
        + "const n = document.querySelectorAll('#pieceLayer .piece-mirror').length; A.histStep(true);" + wait(300)
        + "return [n, document.querySelectorAll('#pieceLayer .piece-mirror').length];"), [0, 1]),
    ("grainline and fold survive reopening", step(wait(700) + open_ + "return [!!byX(30).grain, !!byX(440).fold, document.querySelectorAll('#pieceLayer .piece-mirror').length];"),
        [True, True, 1]),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
