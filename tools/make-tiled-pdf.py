"""Write examples/test-a4-tiles.pdf: a pattern printed on 2 x 2 A4 pages.

Each page has 10 mm margins with corner marks, like home-print patterns. Once the
margins are trimmed and the pages are put in 2 columns, the drawing joins up:
a 10 cm square sits across the middle seam and a 36 cm frame runs round the edge.
No dependencies:  python3 tools/make-tiled-pdf.py
"""
from pathlib import Path

PT = 72 / 25.4
PW, PH, M = 210, 297, 10            # A4 page and margin, mm
TW, TH = PW - 2 * M, PH - 2 * M     # printable tile: 190 x 277 mm
COLS, ROWS = 2, 2


def mm(v):
    return f"{v * PT:.3f}"


def page_stream(col, row):
    ox, oy = col * TW, row * TH                 # tile origin in pattern coordinates
    s = "0 G 0.3 w\n"
    for x, y in [(M, M), (PW - M, M), (M, PH - M), (PW - M, PH - M)]:   # corner marks
        for dx, dy in [(-4, 0), (0, -4)]:
            s += f"{mm(x + dx)} {mm(PH - y - dy)} m {mm(x - dx)} {mm(PH - y + dy)} l S\n"
    s += f"BT /F1 9 Tf {mm(M + 2)} {mm(4)} Td (page {row * COLS + col + 1}) Tj ET\n"
    # clip to the printable area, then draw the pattern shifted into this tile
    s += f"q {mm(M)} {mm(M)} {mm(TW)} {mm(TH)} re W n\n"

    def P(x, y):                                # pattern mm -> page points
        return f"{mm(x - ox + M)} {mm(PH - (y - oy + M))}"

    def rect(x, y, w, h):
        return f"{P(x, y)} m {P(x + w, y)} l {P(x + w, y + h)} l {P(x, y + h)} l h S\n"

    s += "1.2 w 0 0 0 RG\n" + rect(10, 10, TW * COLS - 20, TH * ROWS - 20)       # frame
    s += "0.8 w 1 0 0 RG\n" + rect(TW - 50, TH - 50, 100, 100)                    # 10 cm across the seams
    s += f"BT /F1 12 Tf 1 0 0 rg {P(TW - 48, TH + 58)} Td (10 cm across the seams) Tj ET\n"
    s += "Q\n"
    return s.encode()


objs = {1: b"<< /Type /Catalog /Pages 2 0 R >>", 3: b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"}
kids, n = [], 4
for row in range(ROWS):
    for col in range(COLS):
        content = page_stream(col, row)
        objs[n] = (f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {mm(PW)} {mm(PH)}] /Contents {n + 1} 0 R "
                   "/Resources << /Font << /F1 3 0 R >> >> >>").encode()
        objs[n + 1] = b"<< /Length %d >>\nstream\n" % len(content) + content + b"endstream"
        kids.append(f"{n} 0 R")
        n += 2
objs[2] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>".encode()

out, offsets = bytearray(b"%PDF-1.5\n"), {}
for i in sorted(objs):
    offsets[i] = len(out)
    out += f"{i} 0 obj\n".encode() + objs[i] + b"\nendobj\n"
xref = len(out)
out += f"xref\n0 {n}\n0000000000 65535 f \n".encode()
out += b"".join(f"{offsets[i]:010d} 00000 n \n".encode() for i in range(1, n))
out += f"trailer\n<< /Size {n} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()

dest = Path(__file__).resolve().parent.parent / "examples" / "test-a4-tiles.pdf"
dest.write_bytes(out)
print(f"wrote {dest} ({len(out)} bytes)")
