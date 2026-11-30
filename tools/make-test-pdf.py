"""Write examples/test-pattern.pdf: a 60 x 40 cm page for checking calibration.

It has a black 10 cm square and 50 cm ruler on every layer, plus two optional
content layers ("Size S" in red, "Size M" in blue) to test the layer toggles.
No dependencies:  python3 tools/make-test-pdf.py
"""
from pathlib import Path

PT = 72 / 25.4                      # points per millimetre
W, H = 600, 400                     # page size in mm


def mm(v):
    return f"{v * PT:.3f}"


def rect(x, y, w, h):               # y measured from the top, like the pattern
    return f"{mm(x)} {mm(H - y - h)} {mm(w)} {mm(h)} re S\n"


def line(x1, y1, x2, y2):
    return f"{mm(x1)} {mm(H - y1)} m {mm(x2)} {mm(H - y2)} l S\n"


def text(x, y, size, s):
    return f"BT /F1 {size} Tf {mm(x)} {mm(H - y)} Td ({s}) Tj ET\n"


base = "0 G 0 g 1.2 w\n" + rect(40, 40, 100, 100) + text(42, 152, 14, "10 cm square")
base += "0.8 w\n" + line(40, 200, 540, 200)
for i in range(0, 51):
    tick = 10 if i % 10 == 0 else (6 if i % 5 == 0 else 3)
    base += line(40 + i * 10, 200, 40 + i * 10, 200 - tick)
    if i % 10 == 0:
        base += text(40 + i * 10 + 1, 212, 10, f"{i} cm")

size_s = "1 0 0 RG 1.5 w\n" + rect(200, 40, 150, 120) + "1 0 0 rg " + text(202, 172, 14, "Size S")
size_m = "0 0 1 RG 1.5 w\n" + rect(190, 30, 170, 140) + "0 0 1 rg " + text(300, 172, 14, "Size M")
# a dashed thin cutting line, to check that thicker lines keep their dashes
dashed = "0 0.6 0 RG 0.4 w [6 4] 0 d\n" + line(200, 260, 560, 260) + "[] 0 d\n"
# a layer that is OFF by default in the PDF: must stay hidden until switched on
notes = "0.5 0 0.5 RG 1 w\n" + rect(400, 300, 150, 60) + "0.5 0 0.5 rg " + text(402, 352, 12, "Notes (off by default)")
content = (base + dashed + "/OC /S BDC\n" + size_s + "EMC\n" + "/OC /M BDC\n" + size_m + "EMC\n"
           + "/OC /N BDC\n" + notes + "EMC\n").encode()

objs = [
    b"<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [5 0 R 6 0 R 8 0 R] "
    b"/D << /Order [5 0 R 6 0 R 8 0 R] /ON [5 0 R 6 0 R] /OFF [8 0 R] >> >> >>",
    b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {mm(W)} {mm(H)}] /Contents 4 0 R "
    "/Resources << /Font << /F1 7 0 R >> /Properties << /S 5 0 R /M 6 0 R /N 8 0 R >> >> >>".encode(),
    b"<< /Length %d >>\nstream\n" % len(content) + content + b"endstream",
    b"<< /Type /OCG /Name (Size S) >>",
    b"<< /Type /OCG /Name (Size M) >>",
    b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    b"<< /Type /OCG /Name (Notes) >>",
]

out = bytearray(b"%PDF-1.5\n")
offsets = []
for i, o in enumerate(objs, 1):
    offsets.append(len(out))
    out += f"{i} 0 obj\n".encode() + o + b"\nendobj\n"
xref = len(out)
out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
out += b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets)
out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()

dest = Path(__file__).resolve().parent.parent / "examples" / "test-pattern.pdf"
dest.parent.mkdir(exist_ok=True)
dest.write_bytes(out)
print(f"wrote {dest} ({len(out)} bytes)")
