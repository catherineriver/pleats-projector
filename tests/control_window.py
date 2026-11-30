# Opens index.html over file:// in headless Chrome and checks the control window:
# the panel moves into a pop-up, its controls still drive the projection, and it comes
# back when the pop-up is docked or closed.   Run: python3 tests/control_window.py
import base64, json, os, pathlib, sys
sys.path.insert(0, os.path.dirname(__file__))
import cdp

root = pathlib.Path(__file__).resolve().parent.parent
pdf = base64.b64encode((root / "examples/test-pattern.pdf").read_bytes()).decode()
wait = lambda ms: f"await new Promise(r => setTimeout(r, {ms}));"
popup = "const w = window.open('', 'pleats-controls');"
step = lambda body: f"(async () => {{ {body} }})()"

checks = [
    ("calibrate", step("PP.app.saveCalibration(); return !document.body.classList.contains('calibrating');"), True),
    ("open pdf", step(f"const b = Uint8Array.from(atob('{pdf}'), c => c.charCodeAt(0));"
                      f"await PP.app.openPdf(new File([b], 't.pdf')); {wait(2500)} return !!PP.app.S.pat.w;"), True),
    ("pop out", step(f"document.getElementById('popOut').click(); {wait(300)} {popup}"
                     "return !document.getElementById('panel') && !!w.document.getElementById('panel');"), True),
    ("rotate from pop-up", step(f"{popup} const r = PP.app.S.pat.rot; w.document.getElementById('rotR').click(); return PP.app.S.pat.rot - r;"), 90),
    ("arrow key in pop-up", step(f"{popup} const x = PP.app.S.pat.x; w.dispatchEvent(new w.KeyboardEvent('keydown', {{key: 'ArrowRight'}})); return PP.app.S.pat.x - x;"), 1),
    ("page state mirrored", step(f"{popup} return w.document.body.classList.contains('has-pdf');"), True),
    ("dock", step(f"{popup} w.document.getElementById('dock').click(); {wait(400)} return !!document.querySelector('body > #panel') && w.closed;"), True),
    ("pop out again, then close it", step(f"document.getElementById('popOut').click(); {wait(300)} {popup} w.close(); {wait(400)}"
                                          "return !!document.querySelector('body > #panel') && !document.body.classList.contains('remote');"), True),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
