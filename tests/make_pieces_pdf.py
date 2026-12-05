# A synthetic pattern sheet for the piece finder, with the things that trip it up.
#   python3 tests/make_pieces_pdf.py  ->  examples/test-pieces.pdf
# Sheet 600 x 400 mm, hairlines (0.25 pt), drawn in mm with y down.
#   A  (30,30)-(230,180): double outline (seam allowance 10 mm), grainline, a line across it
#   B  circle centre (330,110) r 60, with a 1 mm break in the outline
#   C  (440,40)-(540,140) and D (440,143)-(540,240): 3 mm apart, must stay two pieces
#   frame 5 mm in from the sheet edge; "text" (tiny boxes and zigzags); a long ruler line
import math, pathlib, zlib

W, H = 600, 400
pt = lambda v: v * 72 / 25.4
ops = ["0.25 w 0 0 0 RG 1 J 1 j"]
P = lambda x, y: f"{pt(x):.3f} {pt(H - y):.3f}"

def poly(points, close=True):
    s = [P(*points[0]) + " m"] + [P(*p) + " l" for p in points[1:]]
    ops.append(" ".join(s) + (" h S" if close else " S"))

def rect(x0, y0, x1, y1):
    poly([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])

rect(5, 5, W - 5, H - 5)                                  # frame
rect(30, 30, 230, 180); rect(40, 40, 220, 170)            # A, cut line and stitch line
ops.append("0.5 w"); poly([(130, 60), (130, 150)], False); poly([(125, 65), (130, 60), (135, 65)], False); ops.append("0.25 w")
poly([(30, 100), (230, 120)], False)                      # a line right across A
n = 360                                                   # B: 1.05 mm segments, one left out
pts = [(330 + 60 * math.cos(2 * math.pi * i / n), 110 + 60 * math.sin(2 * math.pi * i / n)) for i in range(n)]
poly(pts, False)                                         # open: the last 1.05 mm segment is missing
rect(440, 40, 540, 140); rect(440, 143, 540, 240)         # C, D
for i in range(12):                                       # "text"
    x = 60 + i * 5
    rect(x, 300, x + 3, 304) if i % 2 else poly([(x, 304), (x + 1.5, 300), (x + 3, 304)], False)
poly([(50, 360), (550, 360)], False)                      # ruler
for i in range(51): poly([(50 + i * 10, 360), (50 + i * 10, 356 if i % 5 else 352)], False)

content = zlib.compress("\n".join(ops).encode())
objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {pt(W):.3f} {pt(H):.3f}] /Contents 4 0 R >>",
        f"<< /Length {len(content)} /Filter /FlateDecode >>stream\n".encode() + content + b"\nendstream"]
out = bytearray(b"%PDF-1.4\n"); offs = []
for i, o in enumerate(objs, 1):
    offs.append(len(out)); out += f"{i} 0 obj\n".encode() + (o if isinstance(o, bytes) else o.encode()) + b"\nendobj\n"
x = len(out); out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
for o in offs: out += f"{o:010d} 00000 n \n".encode()
out += f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF".encode()
dst = pathlib.Path(__file__).resolve().parent.parent / "examples/test-pieces.pdf"
dst.write_bytes(out)
print(dst, len(out))
