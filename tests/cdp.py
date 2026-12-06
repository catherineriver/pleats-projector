# Minimal Chrome DevTools Protocol driver, Python standard library only (no Node, no Selenium).
# Used by tests/control_window.py. Set CHROME to your Chrome binary if it is not in /Applications.
import base64, json, os, socket, subprocess, sys, tempfile, time, urllib.request

CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
# Extra Chrome flags. CHROME_FLAGS="--disable-gpu --disable-accelerated-2d-canvas" draws canvases
# in software like the Linux CI runner does (anti-aliasing differs from a GPU).
FLAGS = os.environ.get("CHROME_FLAGS", "").split()
PORT = 9333

class WS:
    def __init__(self, url):
        host, path = url[len("ws://"):].split("/", 1)
        h, p = host.split(":")
        self.s = socket.create_connection((h, int(p)))
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((f"GET /{path} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                        f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        buf = b""
        while b"\r\n\r\n" not in buf: buf += self.s.recv(1)
        self.id = 0
    def send(self, obj):
        data = json.dumps(obj).encode(); mask = os.urandom(4)
        n = len(data)
        hdr = bytes([0x81]) + (bytes([0x80 | n]) if n < 126 else bytes([0x80 | 126]) + n.to_bytes(2, "big") if n < 65536 else bytes([0x80 | 127]) + n.to_bytes(8, "big"))
        self.s.sendall(hdr + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))
    def _exact(self, n):
        b = b""
        while len(b) < n: b += self.s.recv(n - len(b))
        return b
    def recv(self):
        msg = b""
        while True:
            h = self._exact(2); fin = h[0] & 0x80; n = h[1] & 0x7F
            if n == 126: n = int.from_bytes(self._exact(2), "big")
            elif n == 127: n = int.from_bytes(self._exact(8), "big")
            msg += self._exact(n)
            if fin: return json.loads(msg)
    def call(self, method, **params):
        self.id += 1; my = self.id
        self.send({"id": my, "method": method, "params": params})
        while True:
            m = self.recv()
            if m.get("id") == my: return m

def ev(ws, expr):
    r = ws.call("Runtime.evaluate", expression=expr, awaitPromise=True, returnByValue=True, userGesture=True)
    res = r.get("result", {})
    if "exceptionDetails" in res: return "EXC " + json.dumps(res["exceptionDetails"])[:400]
    return res.get("result", {}).get("value")

def run(url, steps):
    """Load url in headless Chrome, evaluate each (label, js) and return the values."""
    prof = tempfile.mkdtemp()
    proc = subprocess.Popen([CHROME, "--lang=en-US", *FLAGS, "--headless=new", f"--remote-debugging-port={PORT}", f"--user-data-dir={prof}",
                             "--no-first-run", "--window-size=1280,800", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            try: tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json")); break
            except Exception: time.sleep(0.2)
        page = [t for t in tabs if t["type"] == "page"][0]
        ws = WS(page["webSocketDebuggerUrl"])
        ws.call("Page.enable"); ws.call("Page.navigate", url=url); time.sleep(2)
        out = []
        for label, expr in steps:
            if label.startswith("sleep:"):         # ("sleep:<seconds>", "") e.g. after a reload
                time.sleep(float(label[6:])); out.append(None)
            elif label.startswith("shot:"):         # ("shot:<path>", clip-json or "") saves a PNG
                clip = json.loads(expr) if expr else None
                r = ws.call("Page.captureScreenshot", format="png", **({"clip": dict(clip, scale=1)} if clip else {}))
                open(label[5:], "wb").write(base64.b64decode(r["result"]["data"])); out.append(label[5:])
            else:
                out.append(ev(ws, expr))
        return out
    finally:
        proc.kill()

