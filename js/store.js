// Small storage wrapper. Every access can fail (private windows, blocked site data,
// file:// in some browsers), so failures are swallowed and the app keeps working.
"use strict";
window.PP = window.PP || {};

PP.store = (() => {
  const PREFIX = "pleats-projector:";
  return {
    get(key, fallback = null) {
      try { const v = localStorage.getItem(PREFIX + key); return v == null ? fallback : JSON.parse(v); }
      catch (_) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; }
      catch (_) { return false; }
    },
  };
})();
