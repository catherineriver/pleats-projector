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
    ("using a setup from another window size warns", step(
        "const all = JSON.parse(localStorage['pleats-projector:presets']); all['Dining table'].screen = {w: 1, h: 1, fullscreen: false};"
        "localStorage['pleats-projector:presets'] = JSON.stringify(all); A.startCalibrating(); $('presetUse').click();"
        "const m = $('calMsg').textContent; $('cancelCal').click(); return m.includes('was made at 1×1');"), True),
    ("use it later", step("A.startCalibrating(); A.setCorners(S.edit.corners.map(([x, y]) => [x + 20, y])); "
        "$('presetUse').click(); const back = S.edit.corners[0][0] === S.cal.corners[0][0]; A.saveCalibration(); return back;"), True),
    ("A4 sheet: size set, corners in its shape", step("A.startCalibrating(); $('a4Tall').click(); const c = S.edit.corners, w = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]), h = Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1]);"
        "const r = [S.edit.unit, S.edit.matW, S.edit.matH, Math.abs(h / w - 29.7 / 21) < 0.01]; $('cancelCal').click(); return r;"), ["cm", 21, 29.7, True]),
    ("panel dragged to the right: flyout opens on its left, place kept", step(
        "const g = document.querySelector('#panel .grip'), r = g.getBoundingClientRect(), ev = (t, x, y) => g.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, pointerId: 1 }));"
        "ev('pointerdown', r.left + 10, r.top + 5); ev('pointermove', innerWidth - 40, 200); ev('pointerup', innerWidth - 40, 200);"
        "const p = $('panel'), q = p.querySelector('.rail').getBoundingClientRect(), saved = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('panelPos'))));"
        "const out = [p.classList.contains('right'), q.right <= innerWidth, saved.fx > 0.5];"
        "g.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return [...out, p.classList.contains('right'), p.querySelector('.rail').getBoundingClientRect().left < 20];"),
        [True, True, True, False, True]),
    ("delete it", step("A.startCalibrating(); $('presetDel').click(); const n = $('presetSel').options.length; A.saveCalibration(); return n;"), 0),
    ("join with no overlap", step(f"const b = Uint8Array.from(atob('{tiles}'), c => c.charCodeAt(0)); await A.openPdf(new File([b], 'tiles.pdf')); {wait(2500)}"
        "return [Math.round(S.pat.w), Math.round(S.pat.h)];"), [420, 594]),
    ("overlap 15 mm shrinks the sheet", step(setv + f"set('stOverlap', 15); {wait(2500)} return [Math.round(S.pat.w), Math.round(S.pat.h), S.stitch.overlap];"), [405, 579, 15]),
    ("join order: row by row vs column by column", step(
        "const g = PP.render.tileGrid, pos = (o) => [0, 1, 2, 3, 4, 5].map((i) => o.at(i).join(''));"
        "return [pos(g(6, 2, false)), pos(g(6, 2, true)), g(5, 3, true).cols];"),
        [["00", "10", "01", "11", "02", "12"], ["00", "01", "02", "10", "11", "12"], 3]),
    ("page 1's corner mark under page 2's overlap survives", step(
        "const c = document.querySelector('#pattern canvas'), q = c.width / S.pat.w, g = c.getContext('2d');"
        "const d = g.getImageData(Math.round(199 * q), Math.round(9 * q), Math.round(2 * q), Math.round(2 * q)).data;"
        "let min = 255; for (let i = 0; i < d.length; i += 4) min = Math.min(min, d[i]); return min < 128;"), True),
    ("order switch: saved and re-rendered", step(setv + f"set('stOverlap', 0); set('stCols', 1); {wait(2500)} const a = [Math.round(S.pat.w), Math.round(S.pat.h)];"
        f"set('stCols', 2); $('stOrder').value = 'cols'; $('stOrder').dispatchEvent(new Event('change')); {wait(2500)} return [a, [Math.round(S.pat.w), Math.round(S.pat.h)], S.stitch.order];"),
        [[210, 1188], [420, 594], "cols"]),
    ("arrange: reverse columns and gaps, applied only on Done", step(
        "const g = PP.render.tileGrid(4, 2, false, true, false); const rev = [0, 1, 2, 3].map((i) => g.at(i).join(''));"
        "await A.arrangeOpen(); const was = S.stitch.cols; $('arRevCols').click(); A.AR.d.gapX = -10; A.AR.d.gapY = 0;"
        "document.querySelector('[data-ar=\"cols:1\"]').click(); document.querySelector('[data-ar=\"blank:1\"]').click();"
        "const before = [S.stitch.cols, !!S.stitch.revCols]; $('arCancel').click(); const kept = S.stitch.cols === was;"
        "await A.arrangeOpen(); $('arRevCols').click(); A.AR.d.gapX = -10; A.AR.d.gapY = 0; $('arDone').click();"
        f"{wait(2500)} return [rev, before[0] === was && !before[1], kept, S.stitch.revCols, Math.round(S.pat.w), Math.round(S.pat.h), document.getElementById('arrange').hidden];"),
        [["10", "00", "11", "01"], True, True, True, 410, 594, True]),
    ("swapped sides: no warning at first, on a tilted mat, or for a tilted sheet the right way round", step(
        "A.startCalibrating(); const put = (c) => { S.edit.corners = c; $('matW').dispatchEvent(new Event('input')); return $('sidesWarn').hidden; };"
        "$('a4Wide').click(); const a = $('sidesWarn').hidden; $('a4Tall').click(); const b = put([[553, 150], [700, 145], [704, 370], [571, 364]]);"
        "$('a4Wide').click(); const c = put([[500, 200], [780, 200], [860, 420], [420, 420]]); return [a, b, c];"), [True, True, True]),
    ("swapped sides: warned with every flyout closed; the button swaps them and keeps the corners", step(
        "const q = [[553, 150], [700, 145], [704, 370], [571, 364]]; $('a4Wide').click(); S.edit.corners = q; $('matW').dispatchEvent(new Event('input'));"
        "if ($('panel').classList.contains('open')) document.querySelector('[data-fly-close]').click();" + wait(100) +
        "const seen = $('sidesWarn').offsetHeight > 0; $('sidesSwap').click();"
        "const out = [seen, S.edit.matW, S.edit.matH, JSON.stringify(S.edit.corners) === JSON.stringify(q), $('sidesWarn').hidden]; $('cancelCal').click(); return out;"),
        [True, 21, 29.7, True, True]),
    ("lens: seen <-> laid out round trip", step(setv + "A.startCalibrating(); set('lensK', 6); set('lensCy', 20); "
        "const q = [123, 456], r = A.visToLayout(A.layoutToVis(q)); return Math.hypot(r[0] - q[0], r[1] - q[1]) < 0.01;"), True),
    ("lens: mat corners show on the handles", step("const m = S.edit.unit === 'in' ? 25.4 : 10, w = S.edit.matW * m, h = S.edit.matH * m;"
        "return [[0, 0], [w, 0], [w, h], [0, h]].every((c, i) => { const v = A.matToScreen(...c), k = S.edit.corners[i]; return Math.hypot(v[0] - k[0], v[1] - k[1]) < 0.05; });"), True),
    ("lens: clicking a handle lands on the mat corner", step("const p = A.screenToMat(...S.edit.corners[2]), m = S.edit.unit === 'in' ? 25.4 : 10;"
        "return Math.hypot(p[0] - S.edit.matW * m, p[1] - S.edit.matH * m) < 0.05;"), True),
    ("lens: filter on the stage", step("return document.getElementById('stage').style.filter;"), 'url("#lens")'),
    ("lens: cancel restores no lens", step("$('cancelCal').click(); return [S.cal.lens ? S.cal.lens.k : 0, document.getElementById('stage').style.filter];"), [0, ""]),
    ("lens: saved and back after reload", step(setv + "A.startCalibrating(); set('lensK', -3); A.saveCalibration(); setTimeout(() => location.reload(), 50); return true;"), True),
    ("sleep:2", "", None),
    ("  (after reload)", step(f"return [PP.app.S.cal.lens.k, document.getElementById('stage').style.filter];"), [-0.03, 'url("#lens")']),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    if name.startswith("sleep:"): continue
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
