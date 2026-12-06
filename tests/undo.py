# Undo and redo: every change to the pattern's setup is one step, Ctrl+Z / Ctrl+Shift+Z.
#   Run: python3 tests/undo.py
import base64, os, pathlib, sys
sys.path.insert(0, os.path.dirname(__file__))
import cdp

root = pathlib.Path(__file__).resolve().parent.parent
pdf = base64.b64encode((root / "examples/test-pieces.pdf").read_bytes()).decode()
tiles = base64.b64encode((root / "examples/test-a4-tiles.pdf").read_bytes()).decode()
wait = lambda ms: f"await new Promise(r => setTimeout(r, {ms}));"
pre = ("const A = PP.app, S = A.S, $ = (i) => document.getElementById(i);"
       "const key = (k, o = {}) => dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true }, o)));"
       "const undo = () => key('z', { ctrlKey: true }), redo = () => key('z', { ctrlKey: true, shiftKey: true });"
       "const list = () => (S.pieces[Object.keys(S.pieces)[0]] || { list: [] }).list;")
step = lambda body: f"(async () => {{ {pre} {body} }})()"
open_ = lambda b64, name: (f"{{ const b = Uint8Array.from(atob('{b64}'), c => c.charCodeAt(0));"
                           f"await A.openPdf(new File([b], '{name}')); {wait(2500)} }}")

checks = [
    ("calibrate", step("A.saveCalibration(); return true;"), True),
    ("a freshly opened pattern has nothing to undo", step(open_(pdf, "pieces.pdf") + "return [$('undoBtn').disabled, $('redoBtn').disabled, A.HIST.past.length];"), [True, True, 0]),
    ("move right 3 times quickly: one step; undo puts it back, redo again", step(
        "const x0 = S.pat.x; key('ArrowRight'); key('ArrowRight'); key('ArrowRight'); const moved = Math.round(S.pat.x - x0);"
        "undo(); const back = Math.round(S.pat.x - x0); redo(); return [moved, back, Math.round(S.pat.x - x0), A.HIST.past.length];"), [3, 0, 3, 1]),
    ("two separate changes are two steps", step(
        "const x0 = S.pat.x, r0 = S.pat.rot; key('ArrowDown');" + wait(500) + "$('rotP5').click();" + wait(500)
        + "undo(); const a = [S.pat.rot - r0, Math.round(S.pat.y)]; undo(); return [a[0], S.pat.rot - r0];"), [0, 0]),
    ("removing a PDF line is undone and the line comes back", step(
        "S.gone.push('x:1,2:3,4:5'); A.renderPage(); await A.renderPage();"
        "A.histStep(true); const n = S.gone.length; A.histStep(false); return [n, S.gone.length];"), [0, 1]),
    ("marking pieces is one step; undo takes them off the table", step(
        "await A.markOpen(); for (let i = 0; i < 100 && !A.MK().an; i++) " + wait(100) + " $('mkFind').click(); $('mkDone').click();" + wait(400)
        + "const on = [list().length, document.body.classList.contains('pieces-on')]; undo();" + wait(300)
        + "return [on, list().length, document.body.classList.contains('pieces-on')];"), [[4, True], 0, False]),
    ("redo brings the pieces back, moving one is undone on its own", step(
        "redo();" + wait(300) + "const a = list()[0]; S.selPiece = a.id; $('rotP5').click();" + wait(500)
        + "const r = a.rot; undo(); const b = list()[0]; return [r, b.rot, list().length, document.querySelectorAll('#pieceLayer .piece').length];"), [5, 0, 4, 4]),
    ("a change after undo drops the redo steps", step(
        "key('ArrowLeft');" + wait(500) + "return [A.HIST.future.length, $('redoBtn').disabled];"), [0, True]),
    ("typing in a field keeps its own Ctrl+Z", step(
        "const n = A.HIST.past.length, el = $('rotDeg'); el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));"
        "el.blur(); return A.HIST.past.length === n;"), True),
    ("join (arrange view opens first, keys wait): changing the columns is undone, the join goes back", step(
        open_(tiles, "tiles.pdf") + "const closed = !$('arrange').hidden; A.arrangeClose(false); const c0 = S.stitch.cols; $('stCols').value = c0 + 1; $('stCols').dispatchEvent(new Event('input', { bubbles: true }));"
        + wait(800) + "const c1 = S.stitch.cols; undo();" + wait(800) + "return [closed, c1 - c0, S.stitch.cols - c0, +$('stCols').value - c0];"), [True, 1, 0, 0]),
    ("back to a single page and undo it: the join returns where it was", step(
        "const x0 = Math.round(S.pat.x); $('page').value = '1'; $('page').dispatchEvent(new Event('change'));" + wait(1200)
        + "const single = !S.stitch; undo();" + wait(1500) + "return [single, !!S.stitch, $('page').value, Math.round(S.pat.x) === x0];"), [True, True, "stitch", True]),
    ("opening another pattern starts a fresh history", step(open_(pdf, "pieces.pdf") + "return [A.HIST.past.length, A.HIST.future.length];"), [0, 0]),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
