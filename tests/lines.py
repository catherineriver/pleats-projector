# Line weight: a hairline drawn at "at least N projector px" comes out about N px wide, not more.
#   Run: python3 tests/lines.py
# examples/test-pieces.pdf has a 0.25 pt frame; its left edge is the vertical line at x = 5 mm.
# pdf.js widens hairlines itself just before stroking (it scales the context up), so a minimum
# applied when lineWidth is set got multiplied again: 1.2 px came out about 8 px wide.
import base64, os, pathlib, sys
sys.path.insert(0, os.path.dirname(__file__))
import cdp

root = pathlib.Path(__file__).resolve().parent.parent
pdf = base64.b64encode((root / "examples/test-pieces.pdf").read_bytes()).decode()

# width in canvas px of the dark run crossing row y = 200 mm near x = 5 mm
width = lambda q, px, w: (f"(async () => {{ const b = Uint8Array.from(atob('{pdf}'), c => c.charCodeAt(0));"
    "const doc = await pdfjsLib.getDocument({ data: b }).promise, page = await doc.getPage(1);"
    f"const r = PP.render.drawPage(page, {q}, {{ pxPerMM: {px}, minLineDevicePx: {w} }}); await r.task.promise;"
    f"const c = r.canvas, y = Math.round(200 * {q}), x0 = Math.round(1 * {q}), x1 = Math.round(10 * {q});"
    "const d = c.getContext('2d').getImageData(x0, y, x1 - x0, 1).data; let ink = 0;"
    "for (let i = 0; i < d.length; i += 4) ink += (255 - Math.min(d[i], d[i + 1], d[i + 2])) / 255;"
    "return Math.round(ink * 10) / 10; })()")

checks = [
    # q canvas px per mm, projector px per mm, min weight in projector px -> canvas px wide
    ("no minimum: the hairline stays about 1 px", width(2, 2, 0), (0.5, 1.6)),
    ("1.2 px minimum at q 2: about 1.2 px", width(2, 2, 1.2), (0.9, 1.7)),
    ("3 px minimum at q 4: about 3 px", width(4, 4, 3), (2.5, 3.6)),
    ("2 px minimum, canvas twice as dense as the projector: about 4 canvas px", width(4, 2, 2), (3.4, 4.6)),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, (lo, hi)), got in zip(checks, results):
    good = isinstance(got, (int, float)) and lo <= got <= hi
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {lo}..{hi}"))
sys.exit(0 if ok else 1)
