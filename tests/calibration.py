# Diagonal check, named setups and page overlap, in headless Chrome over file://.
# Run: python3 tests/calibration.py
import base64, os, pathlib, sys
sys.path.insert(0, os.path.dirname(__file__))
import cdp

root = pathlib.Path(__file__).resolve().parent.parent
tiles = base64.b64encode((root / "examples/test-a4-tiles.pdf").read_bytes()).decode()
wait = lambda ms: f"await new Promise(r => setTimeout(r, {ms}));"
step = lambda body: f"(async () => {{ const A = PP.app, S = A.S, $ = (i) => document.getElementById(i); {body} }})()"
setv = "const set = (id, v) => { $(id).value = v; $(id).dispatchEvent(new Event('input')); $(id).dispatchEvent(new Event('change')); };"

checks = [
    ("diagonals drawn while calibrating", step("return document.querySelectorAll('#grid .diag').length;"), 2),
    ("expected diagonal for 90 × 60 cm", step("return $('diagExpect').textContent;"), "108.2 cm"),
    ("equal diagonals: square", step(setv + "set('diag1', 108.17); set('diag2', 108.17); return $('diagMsg').textContent;"),
     "Both diagonals match: the corners are square."),
    ("one diagonal long: names those corners", step(setv + "set('diag1', 108.8); return $('diagMsg').textContent.startsWith('Top-left ↔ bottom-right is 6.');"), True),
    ("save a named setup", step(setv + "$('presetName').value = 'Dining table'; $('presetSave').click(); "
        "return [S.cal.name, !S.edit, Object.keys(JSON.parse(localStorage['pleats-projector:presets']))];"), ["Dining table", True, ["Dining table"]]),
    ("use it later", step("A.startCalibrating(); A.setCorners(S.edit.corners.map(([x, y]) => [x + 20, y])); "
        "$('presetUse').click(); const back = S.edit.corners[0][0] === S.cal.corners[0][0]; A.saveCalibration(); return back;"), True),
    ("delete it", step("A.startCalibrating(); $('presetDel').click(); const n = $('presetSel').options.length; A.saveCalibration(); return n;"), 0),
    ("join with no overlap", step(f"const b = Uint8Array.from(atob('{tiles}'), c => c.charCodeAt(0)); await A.openPdf(new File([b], 'tiles.pdf')); {wait(2500)}"
        "return [Math.round(S.pat.w), Math.round(S.pat.h)];"), [420, 594]),
    ("overlap 15 mm shrinks the sheet", step(setv + f"set('stOverlap', 15); {wait(2500)} return [Math.round(S.pat.w), Math.round(S.pat.h), S.stitch.overlap];"), [405, 579, 15]),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
