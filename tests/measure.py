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
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
