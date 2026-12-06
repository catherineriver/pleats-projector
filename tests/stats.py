# Usage counts: js/stats.js counts control names and sends them in one batch; deploy/router.js
# turns each name into one Analytics Engine data point. Nothing but names, counts and language.
#   Run: python3 tests/stats.py
import json, os, pathlib, sys
sys.path.insert(0, os.path.dirname(__file__))
import cdp

root = pathlib.Path(__file__).resolve().parent.parent
router = (root / "deploy/router.js").read_text().replace("export default", "window.ROUTER =")

# sending is on (as on plts.app); what would go out is kept in window.SENT
setup = ("PP.store.set('stats', true); PP.stats.force = true; PP.stats.untrusted = true; window.SENT = [];"
         "PP.stats.send = (b) => SENT.push(JSON.parse(b)); PP.stats.counts.clear();")
click = lambda sel: f"document.querySelector('{sel}').click();"
key = lambda k, t="document.body", **m: (f"{t}.dispatchEvent(new KeyboardEvent('keydown', {{ key: '{k}', bubbles: true"
                                         + "".join(f", {a}: true" for a in m) + " }));")
# the router with a stand-in for the Analytics Engine binding
post = lambda body, method="POST": ("(async () => {" + router + "; const pts = [];"
    "const env = { STATS: { writeDataPoint: (p) => pts.push(p) } };"
    f"const r = await ROUTER.fetch(new Request('https://plts.app/projector/e', {{ method: '{method}'"
    + (f", body: {json.dumps(body)}" if method == "POST" else "") + " }), env);"
    "return [r.status, pts]; })()")

checks = [
    ("controls are named by id, panel, or arrange step",
     "[PP.stats.nameOf(document.getElementById('tabProj')), PP.stats.nameOf(document.querySelector('[data-fly=\"mat\"] span')),"
     " PP.stats.nameOf(document.querySelector('[data-ar=\"cols:-1\"]')), PP.stats.nameOf(document.body)]",
     ["tabProj", "fly:mat", "ar:cols", None]),
    ("clicks, a checkbox and shortcuts go out as one batch of counts",
     "(() => {" + setup + click("#tabProj") + click("#tabProj") + click("[data-fly=\"mat\"]") + click("#stJoin")
     + key("h") + key("z", metaKey=True) + key("x", t="document.getElementById('pageSel') || document.querySelector('input')")
     + "PP.stats.flush(); document.getElementById('stJoin').click(); return SENT; })()",
     # fly:pages: Project opens the Pages panel by clicking it, a script click counted only here
     [{"lang": "en", "ev": {"tabProj": 2, "fly:mat": 1, "fly:pages": 1, "stJoin:on": 1, "key:h": 1, "key:mod+z": 1}}]),
    ("clicks made by a script (the app itself) are not counted",
     "(() => {" + setup + "PP.stats.untrusted = false;" + click("#tabProj") + key("h") + "PP.stats.flush(); return SENT; })()", []),
    ("nothing is counted or sent once turned off in About",
     "(() => {" + setup + "const b = document.getElementById('statsOn'); b.click();"
     + click("#tabProj") + key("h") + "PP.stats.flush(); const off = [b.checked, PP.store.get('stats')];"
     "b.click(); return [off, SENT]; })()",
     [[False, False], []]),
    ("nothing is sent off plts.app", "(() => { PP.stats.force = false; window.SENT = []; PP.stats.count('tabProj'); PP.stats.flush(); return SENT; })()", []),
    ("the router stores each good name with its count and language",
     post('{"lang":"ru","ev":{"tabProj":3,"fly:mat":1}}'),
     [204, [{"indexes": ["tabProj"], "blobs": ["tabProj", "ru"], "doubles": [3]},
            {"indexes": ["fly:mat"], "blobs": ["fly:mat", "ru"], "doubles": [1]}]]),
    ("the router drops odd names, huge counts and junk",
     post('{"lang":"<b>","ev":{"<script>":1,"a b":1,"ok":1e9}}'),
     [204, [{"indexes": ["ok"], "blobs": ["ok", ""], "doubles": [1000]}]]),
    ("the router answers junk with 204 and GET with 405",
     "(async () => [(await (" + post("not json") + "))[0], (await (" + post("", "GET") + "))[0]])()",
     [204, 405]),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
