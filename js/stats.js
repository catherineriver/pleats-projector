// Anonymous usage counts: how often each button or setting is used, so we can see what's used.
// Sends only control names with a count, plus the interface language. No file names, no
// pattern, no positions, no cookies, no id of any kind. Only on plts.app, only while online,
// and never when the browser asks not to be tracked or the user turns it off in About.
"use strict";
window.PP = window.PP || {};

PP.stats = (() => {
  const NAME = /^[A-Za-z][\w:.+-]{0,39}$/;
  const counts = new Map();
  const S = {
    force: false,                       // tests turn sending on outside plts.app
    untrusted: false,                   // tests count script clicks too; the app clicks some buttons itself
    send: (body) => navigator.sendBeacon && navigator.sendBeacon("e", new Blob([body], { type: "text/plain" })),
  };

  function allowed() {
    if (PP.store && PP.store.get("stats", true) === false) return false;
    if (navigator.globalPrivacyControl || navigator.doNotTrack === "1") return false;
    return S.force || location.hostname === "plts.app";
  }

  // the name a control is counted under, or null for controls we don't count
  function nameOf(el) {
    const c = el && el.closest && el.closest("button, select, input, [data-fly], [data-ar]");
    if (!c) return null;
    let n = null;
    if (c.dataset.stat) n = c.dataset.stat;
    else if (c.id) n = c.id;
    else if (c.dataset.fly) n = "fly:" + c.dataset.fly;
    else if (c.dataset.ar) n = "ar:" + c.dataset.ar.split(":")[0];
    if (!n || !NAME.test(n)) return null;
    if (c.type === "checkbox") n += c.checked ? ":on" : ":off";
    return n;
  }

  function count(n) {
    if (!n || !allowed()) return;
    counts.set(n, (counts.get(n) || 0) + 1);
  }

  function flush() {
    if (!counts.size || !allowed()) { counts.clear(); return null; }
    const body = JSON.stringify({ lang: (PP.i18n && PP.i18n.lang) || "", ev: Object.fromEntries(counts) });
    counts.clear();
    try { S.send(body); } catch (_) {}
    return body;
  }

  // buttons count on click; selects, checkboxes and fields on change (a click on them isn't a choice)
  document.addEventListener("click", (e) => {
    if (!e.isTrusted && !S.untrusted) return;
    const c = e.target.closest && e.target.closest("button, [data-fly], [data-ar]");
    if (c) count(nameOf(c));
  }, true);
  document.addEventListener("change", (e) => { if (e.isTrusted || S.untrusted) count(nameOf(e.target)); }, true);
  // keyboard shortcuts: single keys only, with or without modifiers, never text typed in a field
  document.addEventListener("keydown", (e) => {
    const t = e.target;
    if (!e.isTrusted && !S.untrusted) return;
    if (t && (t.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName))) return;
    if (!/^([A-Za-z]|Escape|Delete|Backspace|Arrow\w+)$/.test(e.key)) return;
    const mod = (e.ctrlKey || e.metaKey ? "mod+" : "") + (e.shiftKey ? "shift+" : "");
    count("key:" + mod + (e.key.length === 1 ? e.key.toLowerCase() : e.key));
  }, true);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  addEventListener("pagehide", flush);
  setInterval(flush, 5 * 60 * 1000);

  return Object.assign(S, { allowed, nameOf, count, flush, counts });
})();
