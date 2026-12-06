# Pieces: finding them, marking by tap, moving one on its own.   Run: python3 tests/pieces.py
# examples/test-pieces.pdf (tests/make_pieces_pdf.py): A (30,30)-(230,180) with a double outline
# and lines inside, B a circle at (330,110) r 60 with a 1 mm break, C and D two boxes 3 mm
# apart, plus a sheet frame, "text" and a ruler that must not count as pieces.
import base64, os, pathlib, sys
sys.path.insert(0, os.path.dirname(__file__))
import cdp

root = pathlib.Path(__file__).resolve().parent.parent
pdf = base64.b64encode((root / "examples/test-pieces.pdf").read_bytes()).decode()
tiles = base64.b64encode((root / "examples/test-a4-tiles.pdf").read_bytes()).decode()
wait = lambda ms: f"await new Promise(r => setTimeout(r, {ms}));"
pre = ("const A = PP.app, S = A.S, $ = (i) => document.getElementById(i), MK = A.MK();"
       "const H = (p) => { const m = A.patToMat(p); return PP.geo.apply(S.H, m[0], m[1]); };"
       "const st = $('stage'), ev = (t, id, [x, y]) => st.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: id, bubbles: true }));"
       "const list = () => S.pieces[Object.keys(S.pieces)[0]].list;"
       "const boxOf = (pc) => PP.pieces.box(pc.poly).map(Math.round);")
step = lambda body: f"(async () => {{ {pre} {body} }})()"
open_ = lambda b64, name: (f"{{ const b = Uint8Array.from(atob('{b64}'), c => c.charCodeAt(0));"
                           f"await A.openPdf(new File([b], '{name}')); {wait(2500)} }}")
# tap on the marker view at a sheet point
mtap = ("const mtap = ([x, y]) => { const v = $('mkView'), r = v.getBoundingClientRect(), V = MK.v;"
        "const sx = r.left + V.x + x * V.k, sy = r.top + V.y + y * V.k;"
        "for (const t of ['pointerdown', 'pointerup']) v.dispatchEvent(new PointerEvent(t, { clientX: sx, clientY: sy, pointerId: 9, bubbles: true })); };"
        "const ready = async () => { for (let i = 0; i < 100 && !MK.an; i++) " + wait(100) + " };")

checks = [
    ("calibrate", step("A.saveCalibration(); return true;"), True),
    ("open", step(open_(pdf, "pieces.pdf") + "return [Math.round(S.pat.w), Math.round(S.pat.h), document.body.classList.contains('pieces-on')];"), [600, 400, False]),
    ("find all: 4 pieces, frame / text / ruler left out", step(mtap + "await A.markOpen(); await ready(); $('mkFind').click();"
        "return MK.list.map((p) => PP.pieces.box(p.poly).map((v) => Math.round(v / 5) * 5));"),
        [[30, 30, 230, 180], [440, 40, 540, 140], [270, 50, 390, 170], [440, 140, 540, 240]]),
    ("tap inside the broken circle takes it; tap again lets it go", step(mtap + "$('mkClear').click(); mtap([330, 150]); const one = MK.list.length && PP.pieces.box(MK.list[0].poly).map((v) => Math.round(v / 5) * 5);"
        "mtap([330, 150]); return [one, MK.list.length];"), [[270, 50, 390, 170], 0]),
    ("lower Close gaps: the broken circle is no longer closed", step(mtap + "$('mkGapM').click(); $('mkGapM').click(); mtap([330, 150]);"
        "const n = MK.list.length; $('mkGapP').click(); $('mkGapP').click(); return [MK.gap, n];"), [1, 0]),
    ("draw round: a piece from the drawn outline", step(mtap + "$('mkDraw').click(); const v = $('mkView'), r = v.getBoundingClientRect(), V = MK.v;"
        "const at = ([x, y]) => [r.left + V.x + x * V.k, r.top + V.y + y * V.k], d = (t, p) => v.dispatchEvent(new PointerEvent(t, { clientX: at(p)[0], clientY: at(p)[1], pointerId: 8, bubbles: true }));"
        "d('pointerdown', [50, 280]); for (const p of [[150, 280], [150, 320], [50, 320]]) d('pointermove', p); d('pointerup', [50, 320]);"
        "const n = MK.list.length; $('mkClear').click(); $('mkTap').click(); return n;"), 1),
    ("Done: the pieces go on the table, the sheet hides", step(mtap + "$('mkFind').click(); $('mkDone').click();" + wait(300)
        + "return [list().length, document.body.classList.contains('pieces-on'), document.querySelectorAll('#pieceLayer .piece').length, $('marker').hidden];"),
        [4, True, 4, True]),
    ("drag piece A: only A moves, 50 mm on the table", step(
        "const a = list()[0], c0 = list()[1].dx, px0 = S.pat.x; ev('pointerdown', 1, H([130, 105])); const m = A.patToMat([130, 105]);"
        "ev('pointermove', 1, PP.geo.apply(S.H, m[0] + 50, m[1])); ev('pointerup', 1, PP.geo.apply(S.H, m[0] + 50, m[1]));"
        "return [Math.round(a.dx), Math.round(a.dy), list()[1].dx === c0, S.pat.x === px0, S.selPiece === a.id];"), [50, 0, True, True, True]),
    ("the moved piece is drawn where the maths says", step(
        "const a = list()[0], el = document.querySelectorAll('#pieceLayer .piece')[0].getBoundingClientRect();"
        "const p = H(A.pieceToSheet(a, a.c)), back = A.sheetToPiece(a, A.pieceToSheet(a, [12, 34]));"
        "return [p[0] > el.left && p[0] < el.right && p[1] > el.top && p[1] < el.bottom, Math.hypot(back[0] - 12, back[1] - 34) < 1e-9];"), [True, True]),
    ("Move panel turns and mirrors the picked piece, not the pattern", step(
        "const a = list()[0], r0 = S.pat.rot; $('rotP5').click(); $('flipH').click(); return [a.rot, a.flip, S.pat.rot === r0, S.pat.flip, +$('rotDeg').value];"),
        [5, True, True, False, 5]),
    ("two fingers on circle B turn it about 30 degrees", step(
        "const b = list()[2]; const [cx, cy] = H(A.pieceToSheet(b, b.c)), r = 20;"
        "const f = (t, id, ang) => ev(t, id, [cx + r * Math.cos(ang), cy + r * Math.sin(ang)]);"
        "f('pointerdown', 1, Math.PI); f('pointerdown', 2, 0); for (let i = 1; i <= 10; i++) { const k = i * Math.PI / 60; f('pointermove', 2, k); f('pointermove', 1, Math.PI + k); }"
        "f('pointerup', 2, Math.PI / 6); f('pointerup', 1, Math.PI * 7 / 6); return [Math.abs(b.rot) > 20 && Math.abs(b.rot) < 40, list()[0].rot, S.selPiece === b.id];"),
        [True, 5, True]),
    ("the picked piece has a dashed frame and a turn handle", step(
        "return [document.querySelectorAll('#pieceGuide polygon.frame').length, document.querySelectorAll('#pieceGuide circle.knob').length];"), [1, 1]),
    # drag the handle round the frame centre by deg, in sheet mm; returns [turned by, centre moved mm]
    ("the handle turns the piece: a quarter turn round, the centre stays", step(
        "const b = list()[2], f = A.pieceFrame(b), r0 = b.rot;"
        "window.turnKnob = (deg, shiftKey) => { const f = A.pieceFrame(b), C = f.C, K = f.knob, at = (t) => { const a = t * Math.PI / 180, x = K[0] - C[0], y = K[1] - C[1];"
        "  return A.sheetToScreen([C[0] + x * Math.cos(a) - y * Math.sin(a), C[1] + x * Math.sin(a) + y * Math.cos(a)]); };"
        "  const e = (t, p) => $('stage').dispatchEvent(new PointerEvent(t, { clientX: p[0], clientY: p[1], pointerId: 5, shiftKey, bubbles: true }));"
        "  e('pointerdown', at(0)); for (let i = 1; i <= 12; i++) e('pointermove', at(deg * i / 12)); e('pointerup', at(deg)); };"
        "turnKnob(90); const g = A.pieceFrame(b);"
        "return [Math.round(((b.rot - r0) % 360 + 360) % 360), Math.hypot(g.C[0] - f.C[0], g.C[1] - f.C[1]) < 0.5, S.selPiece === b.id, list()[0].rot];"),
        [90, True, True, 5]),
    ("Shift on the handle turns in 15° steps; near square snaps straight", step(
        "const b = list()[2]; b.rot = 0; turnKnob(37, true); const s = b.rot; turnKnob(-28.5); return [s, b.rot];"), [30, 0]),
    ("drag the empty table: everything moves, nothing is picked", step(
        "const x0 = S.pat.x, d0 = list()[0].dx; ev('pointerdown', 1, H([300, 330])); const m = A.patToMat([300, 330]);"
        "ev('pointermove', 1, PP.geo.apply(S.H, m[0] + 20, m[1])); ev('pointerup', 1, PP.geo.apply(S.H, m[0] + 20, m[1]));"
        "return [Math.round(S.pat.x - x0), list()[0].dx === d0, S.selPiece];"), [20, True, None]),
    ("tap a line on the moved piece A: that line is found", step(
        "const a = list()[0], [x, y] = H(A.pieceToSheet(a, [130, 30])); return !!A.lineAt(x, y);"), True),
    ("cut tick and show only uncut", step(
        "document.querySelector('#pcList .pc-row:nth-child(2) button:last-child').click(); $('pcUncut').click();"
        "return [list()[1].cut, list()[1].show, document.querySelectorAll('#pieceLayer .piece:not([hidden])').length];"), [True, False, 3]),
    ("pieces and their places survive reopening", step(f"{wait(700)}" + open_(tiles, "tiles.pdf") + "const other = document.querySelectorAll('#pieceLayer .piece').length;"
        + open_(pdf, "pieces.pdf") + "const a = list()[0], e = S.pieces[Object.keys(S.pieces)[0]];"
        "return [other, list().length, Math.round(a.dx), a.rot, a.flip, document.querySelectorAll('#pieceLayer .piece').length];"), [0, 4, 50, 5, True, 4]),
    ("show the whole sheet instead", step("$('pcSheet').click(); return [document.body.classList.contains('pieces-on'), document.querySelectorAll('#pieceLayer .piece').length];"), [False, 0]),
    ("forget pieces", step("$('pcSheet').click(); $('pcForget').click(); return [Object.keys(S.pieces).length, document.body.classList.contains('pieces-on')];"), [0, False]),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
