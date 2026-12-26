# The 4 corner targets can be grabbed beside an open flyout; deleting the open pattern clears the table.
#   Run: python3 tests/corners_delete.py
import base64, os, pathlib, sys
sys.path.insert(0, os.path.dirname(__file__))
import cdp

root = pathlib.Path(__file__).resolve().parent.parent
pdf = base64.b64encode((root / "examples/test-pieces.pdf").read_bytes()).decode()
wait = lambda ms: f"await new Promise(r => setTimeout(r, {ms}));"
pre = "const A = PP.app, S = A.S, $ = (i) => document.getElementById(i);"
step = lambda body: f"(async () => {{ {pre} {body} }})()"
open_ = (f"const b = Uint8Array.from(atob('{pdf}'), c => c.charCodeAt(0));"
         f"await A.openPdf(new File([b], 'pieces.pdf')); {wait(1500)}")
grab = lambda fly: step(
    f"const f = document.querySelector('.rb[data-fly=\"{fly}\"]'); if (f.getAttribute('aria-expanded') !== 'true') f.click(); {wait(100)}"
    "return [...document.querySelectorAll('.handle')].map((h) => { const r = h.getBoundingClientRect();"
    "return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === h; });")
gone = ("return [!!S.pdf, S.projectId, document.body.classList.contains('has-pdf'), document.querySelectorAll('#pattern canvas').length,"
        "(await PP.projects.list()).length];")

checks = [
    ("all 4 corners can be grabbed with the Mat flyout open", grab("mat"), [True] * 4),
    ("and with the Corners flyout open", grab("corners"), [True] * 4),
    ("an opened pattern is on the table and in the list", step("A.saveCalibration();" + open_ +
        "return [!!S.pdf, document.querySelectorAll('#pattern canvas').length > 0, (await PP.projects.list()).length];"), [True, True, 1]),
    ("deleting it right after a change clears the table and it stays deleted", step(
        "dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));"
        "document.querySelector('.recent-row .btn.small').click();" + wait(1000) + gone), [False, None, False, 0, 0]),
    ("deleting while it is being drawn leaves nothing behind", step(open_ +
        "A.renderPage();" + wait(65) + "document.querySelector('.recent-row .btn.small').click();" + wait(1500) + gone), [False, None, False, 0, 0]),
    ("the same file opens again", step(open_ + "return [!!S.pdf, document.querySelectorAll('#pattern canvas').length > 0];"), [True, True]),
    ("deleting another pattern leaves the open one alone", step(
        "await PP.projects.put({ id: 'x', name: 'x.pdf', size: 1, openedAt: '2000', pdf: new ArrayBuffer(1) });" + open_ +
        "[...document.querySelectorAll('.recent-row')].find((r) => r.textContent.startsWith('x')).querySelector('.small').click();" + wait(300) +
        "return [!!S.pdf, (await PP.projects.list()).length];"), [True, 1]),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
