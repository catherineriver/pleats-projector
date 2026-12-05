# Measure tool and scale, in headless Chrome over file://.   Run: python3 tests/measure.py
# The test PDF has a 10 cm square at pattern mm (40,40)-(140,140).
import base64, os, pathlib, sys
sys.path.insert(0, os.path.dirname(__file__))
import cdp

root = pathlib.Path(__file__).resolve().parent.parent
pdf = base64.b64encode((root / "examples/test-pattern.pdf").read_bytes()).decode()
tiles = base64.b64encode((root / "examples/test-a4-tiles.pdf").read_bytes()).decode()
wait = lambda ms: f"await new Promise(r => setTimeout(r, {ms}));"
step = lambda body: f"(async () => {{ const A = PP.app, S = A.S; {body} }})()"
open_ = lambda b64, name: (f"{{ const b = Uint8Array.from(atob('{b64}'), c => c.charCodeAt(0));"
                           f"await A.openPdf(new File([b], '{name}')); {wait(2500)} }}")
# a line along the square's top edge, drawn as a user would: screen points -> stage pointer events
draw = ("const H = (p) => { const m = A.patToMat(p); return PP.geo.apply(S.H, m[0], m[1]); };"
        "const st = document.getElementById('stage'); const [x0, y0] = H([40, 40]), [x1, y1] = H([140, 40]);"
        "const ev = (t, x, y) => st.dispatchEvent(new PointerEvent(t, {clientX: x, clientY: y, pointerId: 1, bubbles: true}));"
        "document.getElementById('measureBtn').click(); ev('pointerdown', x0, y0); ev('pointermove', x1, y1); ev('pointerup', x1, y1);"
        "document.getElementById('measureBtn').click();")
r1 = "Math.round(A.tableLen(A.curLines()[0]) * 100) / 100"

checks = [
    ("calibrate", step("A.saveCalibration(); return true;"), True),
    ("open", step(open_(pdf, "square.pdf") + "return S.pat.scale;"), 1),
    ("draw line across the 10 cm square", step(draw + f"return {r1};"), 100),
    ("rotated 90 + mirrored still 100", step(f"document.getElementById('rotR').click(); document.getElementById('flipH').click(); {wait(100)} return {r1};"), 100),
    ("label on the projection", step("return document.querySelector('#measure .m-label').textContent;"), "1: 10.0 cm"),
    ("150%: reads 150, pattern coords unchanged", step(f"const a = JSON.stringify(A.curLines()[0]); A.setScale(1.5); {wait(100)} return [{r1}, JSON.stringify(A.curLines()[0]) === a];"), [150, True]),
    ("scale keeps the mat centre fixed", step("const m = S.cal.unit === 'in' ? 25.4 : 10, c = [S.cal.matW * m / 2, S.cal.matH * m / 2];"
        "const u = A.matToPat(c); A.setScale(0.8); const back = A.patToMat(u); return Math.hypot(back[0] - c[0], back[1] - c[1]) < 1e-6;"), True),
    ("type a line length (keeps direction)", step(f"A.setScale(1); A.setLineLength(0, 123); {wait(50)} const l = A.curLines()[0];"
        f"return [{r1}, Math.abs(l.b[1] - l.a[1]) < 1e-6];"), [123, True]),
    ("scale from a known length", step(f"A.scaleFromLine(0, 246); {wait(50)} return [Math.round(S.pat.scale * 1000) / 1000, {r1}];"), [2, 246]),
    ("bad input refused", step("A.scaleFromLine(0, 0); A.setLineLength(0, -5); A.setScale(NaN); return [S.pat.scale, " + r1 + "];"), [2, 246]),
    ("scale clamped", step("A.setScale(1000); const hi = S.pat.scale; A.setScale(1); return hi;"), 4),
    ("reopen restores lines and scale", step(f"A.setScale(1.25); {wait(700)} " + open_(tiles, "tiles.pdf") + "const other = S.pat.scale;"
        + open_(pdf, "square.pdf") + f"return [other, S.pat.scale, A.curLines().length, {r1}];"), [1, 1.25, 1, 123 * 1.25]),
    # free rotation and the two-finger twist
    ("free turn keeps the mat centre fixed", step("A.setScale(1); const m = S.cal.unit === 'in' ? 25.4 : 10, c = [S.cal.matW * m / 2, S.cal.matH * m / 2];"
        "const u = A.matToPat(c), r0 = S.pat.rot; A.setRot(r0 + 7); const back = A.patToMat(u);"
        "return [Math.hypot(back[0] - c[0], back[1] - c[1]) < 1e-6, S.pat.rot - r0, +document.getElementById('rotDeg').value === +(((r0 + 7) % 360 + 540) % 360 - 180).toFixed(1)];"), [True, 7, True]),
    ("+5 button, Shift+E 1 degree", step("const r0 = S.pat.rot; document.getElementById('rotP5').click();"
        "dispatchEvent(new KeyboardEvent('keydown', { key: 'E', shiftKey: true })); return S.pat.rot - r0;"), 6),
    ("two fingers twist 30 degrees, no scaling", step("A.setRot(0); const st = document.getElementById('stage'), r = 80, cx = innerWidth / 2, cy = innerHeight / 2;"
        "const ev = (t, id, a) => st.dispatchEvent(new PointerEvent(t, { clientX: cx + r * Math.cos(a), clientY: cy + r * Math.sin(a), pointerId: id, bubbles: true }));"
        "ev('pointerdown', 1, Math.PI); ev('pointerdown', 2, 0); const s0 = S.pat.scale;"
        "for (let i = 1; i <= 10; i++) { const a = i * Math.PI / 60; ev('pointermove', 2, a); ev('pointermove', 1, Math.PI + a); }"
        "ev('pointerup', 2, Math.PI / 6); ev('pointerup', 1, Math.PI * 7 / 6); return [Math.abs(S.pat.rot) > 20 && Math.abs(S.pat.rot) < 40, S.pat.scale === s0];"), [True, True]),
    # hiding cut pieces
    ("draw around a piece: hidden", step("A.setRot(0); const H = (p) => { const m = A.patToMat(p); return PP.geo.apply(S.H, m[0], m[1]); };"
        "const st = document.getElementById('stage'), ev = (t, p) => { const [x, y] = H(p); st.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: 3, bubbles: true })); };"
        "document.getElementById('eraseBtn').click(); ev('pointerdown', [30, 30]); for (const p of [[150, 30], [150, 150], [30, 150]]) ev('pointermove', p); ev('pointerup', [30, 150]);"
        "ev('pointerdown', [10, 10]); ev('pointerup', [10, 10]);"     # a tap: no shape
        "const n = A.S.erase[Object.keys(A.S.erase)[0]].length, poly = document.querySelectorAll('#pattern #erase polygon').length;"
        "dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return [n, poly, S.erasing];"), [1, 1, False]),
    ("hidden area survives a re-render and a reopen", step(f"await A.renderPage(); const a = document.querySelectorAll('#erase polygon').length; {wait(700)}"
        + open_(tiles, "tiles.pdf") + "const other = document.querySelectorAll('#erase polygon').length;" + open_(pdf, "square.pdf")
        + "return [a, other, document.querySelectorAll('#erase polygon').length];"), [1, 0, 1]),
    ("undo shows it again", step("document.getElementById('eraseUndo').click(); return document.querySelectorAll('#erase polygon').length;"), 0),
    # removing a whole PDF line by tapping it
    ("tap the square's edge: that line is gone, Undo brings it back", step(
        "const H = (p) => { const m = A.patToMat(p); return PP.geo.apply(S.H, m[0], m[1]); }, st = document.getElementById('stage');"
        "const tap = (p) => { const [x, y] = H(p); for (const t of ['pointerdown', 'pointerup']) st.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: 5, bubbles: true })); };"
        "const keys = () => S.strokes.flatMap((t) => t.map((s) => s.key)), n0 = keys().length, [x, y] = H([90, 40]), k = A.lineAt(x, y);"
        f"document.getElementById('lineDelBtn').click(); tap([90, 40]); {wait(1500)}"
        "const gone = [S.gone.length, keys().includes(k), keys().length === n0 - 1];"
        f"tap([90, 90]); {wait(300)} const missTap = S.gone.length;"      # inside the square, away from lines
        f"document.getElementById('eraseUndo').click(); {wait(1500)} dispatchEvent(new KeyboardEvent('keydown', {{ key: 'Escape' }}));"
        "return [!!k, ...gone, missTap, S.gone.length, keys().includes(k), S.erasing];"),
        [True, 1, False, True, 1, 0, True, False]),
    ("removed line is the same at another zoom and after reopening", step(
        "const H = (p) => { const m = A.patToMat(p); return PP.geo.apply(S.H, m[0], m[1]); }, [x, y] = H([90, 40]), k = A.lineAt(x, y);"
        f"S.gone.push(k); A.setScale(1.7); await A.renderPage(); {wait(1500)} const at17 = S.strokes.flat().some((s) => s.key === k);"
        f"A.setScale(1); {wait(700)}" + open_(tiles, "tiles.pdf") + open_(pdf, "square.pdf")
        + "return [at17, S.gone.length, S.strokes.flat().some((s) => s.key === k)];"), [False, 1, False]),
    ("joined pages: lines of page 2 are found", step(
        "document.getElementById('eraseClear').click();" + open_(tiles, "tiles.pdf")
        + "const keys = S.strokes.flatMap((t) => t.map((s) => s.key)); return [S.strokes.length, keys.some((k) => k.startsWith('2:'))];"), [4, True]),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
