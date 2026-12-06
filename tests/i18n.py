# Interface language: English by default (tests pin it), Russian from the dictionary in js/i18n.js.
#   Run: python3 tests/i18n.py
# Every text in the markup and every t("...") in app.js must have a Russian entry.
import base64, json, os, pathlib, re, sys
sys.path.insert(0, os.path.dirname(__file__))
import cdp

root = pathlib.Path(__file__).resolve().parent.parent
html = base64.b64encode((root / "index.html").read_bytes()).decode()
app = (root / "js/app.js").read_text()
# keys the code asks for: t("..."), t(c ? "..." : "..."), tn(n, "one", "many")
keys = set()
for m in re.finditer(r'\bt\(\s*(?:[^()"`]*?\?\s*)?"((?:[^"\\]|\\.)*)"(?:\s*:\s*"((?:[^"\\]|\\.)*)")?', app):
    keys.update(k for k in m.groups() if k)
for m in re.finditer(r'\btn\([^,]+,\s*"(?:[^"\\]|\\.)*",\s*"((?:[^"\\]|\\.)*)"', app):
    keys.add(m.group(1))
keys = sorted(k.encode().decode("unicode_escape").encode("latin-1").decode("utf-8") if "\\" in k else k for k in keys)
# text that stays as it is: names, keys, numbers, examples
SAME = ["Pleats Projector", "Tab", "Shift", "Esc", "1-3, x, 4-6", "108.2 cm", "English", "Русский", "1°) ·"]

pre = "const I = PP.i18n, RU = I.DICTS.ru;"
step = lambda body: f"(() => {{ {pre} {body} }})()"
markup = ("const doc = new DOMParser().parseFromString(new TextDecoder().decode(Uint8Array.from(atob('" + html + "'), c => c.charCodeAt(0))), 'text/html');")
checks = [
    ("English by default in an English browser", step("return [I.lang, document.documentElement.lang || 'en', document.querySelector('#tabCal span').textContent];"), ["en", "en", "Calibrate"]),
    ("every text in the markup has a Russian entry", step(markup + f"const same = new Set({json.dumps(SAME)}), miss = new Set();"
        "const w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode()); ) {"
        "  if (n.parentElement.closest('script,style,svg,[data-no-i18n]')) continue; const k = n.nodeValue.replace(/\\s+/g, ' ').trim();"
        "  if (k && /[A-Za-z]{2}/.test(k) && !same.has(k) && typeof RU[k] !== 'string') miss.add(k); }"
        "for (const el of doc.body.querySelectorAll('[title],[aria-label],[placeholder]')) for (const a of ['title', 'aria-label', 'placeholder']) {"
        "  const k = (el.getAttribute(a) || '').replace(/\\s+/g, ' ').trim(); if (k && /[A-Za-z]{2}/.test(k) && !same.has(k) && typeof RU[k] !== 'string') miss.add(k); }"
        "return [...miss];"), []),
    ("every t() key in app.js has a Russian entry", step(f"return {json.dumps(keys)}.filter((k) => !RU[k]);"), []),
    ("the markup turns Russian, names and dynamic lists stay", step(markup + "const n = I.apply(doc, 'ru');"
        "return [n > 200, doc.querySelector('#tabCal span').textContent, doc.querySelector('#undoBtn').title, doc.documentElement.lang, doc.title.startsWith('Pleats Projector: бесплатный'), doc.querySelector('#lang option[value=en]').textContent];"),
        [True, "Настройка", "Отменить (Ctrl+Z / ⌘Z)", "ru", True, "English"]),
    ("placeholders and Russian plurals", step(
        "return [I.t('Page {i} of {n}', { i: 2, n: 5 }, 'ru'), ...[1, 3, 5, 11, 21, 22].map((n) => I.t('{n} pieces', { n }, 'ru')), I.t('Page {i} of {n}', { i: 2, n: 5 }), I.tn(1, '{n} piece', '{n} pieces'), I.tn(3, '{n} piece', '{n} pieces')];"),
        ["Страница 2 из 5", "1 деталь", "3 детали", "5 деталей", "11 деталей", "21 деталь", "22 детали", "Page 2 of 5", "1 piece", "3 pieces"]),
    ("a missing entry shows the English", step("return I.t('Not in the dictionary {x}', { x: 1 }, 'ru');"), "Not in the dictionary 1"),
]
results = cdp.run((root / "index.html").as_uri(), [(n, e) for n, e, _ in checks])
ok = True
for (name, _, want), got in zip(checks, results):
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
sys.exit(0 if ok else 1)
