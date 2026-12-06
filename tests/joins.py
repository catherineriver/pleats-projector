# Joining home-print pages by their labels, and joining lines across the gaps between pages.
#   Run: python3 tests/joins.py
# examples/test-a4-labels.pdf (tools/make-labelled-pdf.py): 2 rows x 3 columns of A4 pages in the
# order B2 A1 A3 B1 A2 B3, each with a big label and its neighbours' small labels, drawing clipped
# to 10 mm margins. 10 lines cross a seam; one line runs along a seam 5 mm from it.
# Joining is reliable from about 1.25 px per mm of render up (a 1080p projector on a 1.2 m table is ~2).
import base64, os, pathlib, sys
sys.path.insert(0, os.path.dirname(__file__))
import cdp

root = pathlib.Path(__file__).resolve().parent.parent
pdf = base64.b64encode((root / "examples/test-a4-labels.pdf").read_bytes()).decode()
tiles = base64.b64encode((root / "examples/test-a4-tiles.pdf").read_bytes()).decode()
wait = lambda ms: f"await new Promise(r => setTimeout(r, {ms}));"
pre = "const A = PP.app, S = A.S, R = PP.render, $ = (i) => document.getElementById(i), AR = A.AR;"
step = lambda body: f"(async () => {{ {pre} {body} }})()"
open_ = lambda b64, name: (f"{{ const b = Uint8Array.from(atob('{b64}'), c => c.charCodeAt(0));"
                           f"await A.openPdf(new File([b], '{name}')); {wait(1500)} }}")
# joins per seam: A1|A2 A2|A3 B1|B2 B2|B3 then A1/B1 A2/B2 A3/B3, each seam on its own
seams = ("const seams = async (tr, gx = 0, q = 4) => { const pages = [2, 5, 3, 4, 1, 6], L = { cols: 3, trim: { t: tr, r: tr, b: tr, l: tr }, gapX: gx, gapY: 0 };"
         "const lay = R.sheetLayout(6, R.pageMM(await S.pdf.getPage(1)), L), src = {};"
         "for (const n of pages) { const p = R.drawPage(await S.pdf.getPage(n), q, { pxPerMM: q, occ: S.occ }); await p.task.promise; src[n] = p.canvas; }"
         "const out = []; for (const [i, j] of [[0, 1], [1, 2], [3, 4], [4, 5], [0, 3], [1, 4], [2, 5]]) {"
         "  const c = document.createElement('canvas'); c.width = Math.ceil(lay.wMM * q); c.height = Math.ceil(lay.hMM * q);"
         "  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);"
         "  const pg = pages.map((n, k) => (k === i || k === j ? n : 0)); pg.forEach((n, k) => n && R.drawTile(g, q, lay, k, src[n], q, null));"
         "  g.globalCompositeOperation = 'source-over'; out.push(R.joinLines(g, q, lay, pg)); } return out; };")
# is the table's sheet inked at (x, y) mm on the sheet (trimmed 8 mm: tiles are 194 x 281 mm)
inked = ("const inked = (x, y) => { const c = $('pattern').querySelector('canvas'), k = c.width / parseFloat(c.style.width);"
         "const d = c.getContext('2d').getImageData(Math.round(x * k) - 1, Math.round(y * k) - 1, 3, 3).data;"
         "let m = 255; for (let i = 0; i < d.length; i += 4) m = Math.min(m, d[i]); return m < 160; };")

checks = [
    ("calibrate", step("A.saveCalibration(); return true;"), True),
    ("labels: the biggest A1-style text on each page", step(open_(pdf, "labels.pdf") + "return (await A.pageLabels()).map((l) => l && l.label);"),
        ["B2", "A1", "A3", "B1", "A2", "B3"]),
    ("By labels puts the pages in place, letters as rows", step(
        "$('arLabels').click();" + wait(800) + "return [AR.d.pages, AR.d.cols, AR.d.order, /letters are rows/.test($('arInfo').textContent)];"),
        ["2, 5, 3, 4, 1, 6", 3, "rows", True]),
    ("pressed again: letters as columns", step(
        "$('arLabels').click();" + wait(800) + "const L = R.sheetLayout(6, { w: 1, h: 1 }, { cols: AR.d.cols, byCol: AR.d.order === 'cols' });"
        "return [AR.d.pages, L.cols, L.rows, L.at(1), /letters are columns/.test($('arInfo').textContent)];"),
        ["2, 5, 3, 4, 1, 6", 2, 3, [0, 1], True]),
    ("a file without labels says so and changes nothing", step(
        "A.arrangeClose(false);" + open_(tiles, "tiles.pdf") + "const p0 = AR.d.pages; $('arLabels').click();" + wait(800)
        + "const r = [AR.d.pages === p0, /No labels like A1/.test($('arInfo').textContent)]; A.arrangeClose(false); return r;"), [True, True]),
    ("trimmed 8 mm (4 mm gaps): every line across a seam is joined, nothing else", step(open_(pdf, "labels.pdf") + "A.arrangeClose(false);" + seams + "return await seams(8);"),
        [1, 3, 1, 1, 0, 3, 1]),
    ("the same at other trims and densities", step(seams + "return [await seams(5, 0, 2), await seams(0, 0, 6), await seams(9.5, 0, 3)].map((a) => a.reduce((x, y) => x + y));"),
        [10, 10, 10]),
    ("a table render can be under 2 px per mm: still all 10", step(seams + "return [await seams(8, 0, 1.25), await seams(8, 0, 1.5), await seams(5, 0, 2)].map((a) => a.join(' '));"),
        ["1 3 1 1 0 3 1"] * 3),
    ("trimmed right to the drawing: lines meet, nothing to join", step(seams + "return (await seams(10)).reduce((x, y) => x + y);"), 0),
    ("spaced 3 mm apart side to side: the 6 lines across those seams", step(seams + "return (await seams(10, 3)).slice(0, 4).reduce((x, y) => x + y);"), 6),
    ("on the table: Join lines draws them in, off leaves the gap", step(
        "A.arrangeOpen(); " + wait(300) + "$('arLabels').click();" + wait(800)
        + "for (const k of ['t', 'r', 'b', 'l']) AR.d.trim[k] = 8; A.arrangeClose(true); await A.renderPage();" + wait(300) + inked
        + "const off = [inked(194, 102), inked(256, 281)]; $('stJoin').click(); await A.renderPage();" + wait(300)
        + "return [off, inked(194, 102), inked(256, 281), inked(150, 102), S.stitch.joinLines, $('pattern').querySelector('canvas').joined];"),
        [[False, False], True, True, True, True, 10]),
    ("pieces marked on the joined sheet stay put when Join lines is switched", step(
        "S.pieces[A.layoutSig() === A.layoutSig() ? 'stitch' : 'x'] = { list: [{ id: 1, poly: [[0, 0], [50, 0], [50, 50]], c: [25, 25], dx: 0, dy: 0, rot: 0, flip: false, show: true }], sig: A.layoutSig(), sheet: false };"
        "const s0 = A.layoutSig(); $('stJoin').click(); const s1 = A.layoutSig(); $('stJoin').click(); delete S.pieces.stitch; return s0 === s1;"), True),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
