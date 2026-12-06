"""Write examples/test-a4-labels.pdf: a pattern on 2 rows x 3 columns of A4 pages, out of order.

Each page says where it goes: a big label (A1 ... B3, letters are rows) in the middle and small
labels of its neighbours at its edges. The drawing is clipped to 10 mm margins, so lines stop
short of every seam: trim 8 mm and 4 mm gaps are left for "Join lines" to bridge.
Lines that cross a seam: 10 (see tests/joins.py). No dependencies:  python3 tools/make-labelled-pdf.py
"""
import math
from pathlib import Path

PT = 72 / 25.4
PW, PH, M = 210, 297, 10
TW, TH = PW - 2 * M, PH - 2 * M     # 190 x 277
ROWS, COLS = 2, 3
ORDER = ["B2", "A1", "A3", "B1", "A2", "B3"]     # page 1 is B2, page 2 is A1, ...


def mm(v):
    return f"{v * PT:.3f}"


def page_stream(label):
    row, col = ord(label[0]) - 65, int(label[1:]) - 1
    ox, oy = col * TW, row * TH

    def P(x, y):
        return f"{mm(x - ox + M)} {mm(PH - (y - oy + M))}"

    def text(x, y, size, s):       # x, y on the page in mm, y down
        return f"BT /F1 {size} Tf {mm(x)} {mm(PH - y)} Td ({s}) Tj ET\n"

    s = "0 g\n" + text(PW / 2 - 8, PH / 2, 28, label)
    for dc, dr, x, y in [(-1, 0, M + 2, PH / 2), (1, 0, PW - M - 8, PH / 2), (0, -1, PW / 2, M + 4), (0, 1, PW / 2, PH - M - 2)]:
        r, c = row + dr, col + dc
        if 0 <= r < ROWS and 0 <= c < COLS:
            s += text(x, y, 7, f"{chr(65 + r)}{c + 1}")
    s += f"q {mm(M)} {mm(M)} {mm(TW)} {mm(TH)} re W n\n0.8 w 0 0 0 RG 1 J\n"
    s += f"{P(20, 100)} m {P(550, 100)} l S\n"                 # across both vertical seams of row A
    s += f"{P(250, 20)} m {P(250, 530)} l S\n"                 # down across the row seam
    s += f"{P(50, 420)} m {P(520, 200)} l S\n"                 # a slant across three seams
    s += f"{P(185, 300)} m {P(185, 500)} l S\n"                # along a seam, 5 mm from it: never joined
    n = 120                                                    # a circle round the corner where 4 pages meet
    pts = [(380 + 60 * math.cos(2 * math.pi * i / n), 277 + 60 * math.sin(2 * math.pi * i / n)) for i in range(n)]
    s += P(*pts[0]) + " m " + " ".join(P(*p) + " l" for p in pts[1:]) + " h S\n"
    s += "Q\n"
    return s.encode()


objs = {1: b"<< /Type /Catalog /Pages 2 0 R >>", 3: b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"}
kids, n = [], 4
for label in ORDER:
    content = page_stream(label)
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

dest = Path(__file__).resolve().parent.parent / "examples" / "test-a4-labels.pdf"
dest.write_bytes(out)
print(f"wrote {dest} ({len(out)} bytes)")
