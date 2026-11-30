// Saved patterns in IndexedDB: the PDF itself plus how it was set up (page or join,
// layers, position). Pattern Projector users lose all of this on reload or the next
// day (PP #272, #215, #327, #436). IndexedDB can be missing or hang (some browsers
// on file://, private windows), so every call has a timeout and failures just turn
// the feature off.
"use strict";
window.PP = window.PP || {};

PP.projects = (() => {
  let dbp = null;
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);

  function db() {
    if (!dbp) {
      dbp = withTimeout(new Promise((ok, no) => {
        const r = indexedDB.open("pleats-projector", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("projects", { keyPath: "id" });
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
      }), 2000).catch((e) => { dbp = Promise.reject(e); dbp.catch(() => {}); throw e; });
    }
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return withTimeout(new Promise((ok, no) => {
      const t = d.transaction("projects", mode), s = t.objectStore("projects");
      const r = fn(s);
      t.oncomplete = () => ok(r && r.result);
      t.onerror = () => no(t.error);
    }), 4000);
  }

  return {
    async available() { try { await db(); return true; } catch (_) { return false; } },
    idFor: (file) => `${file.name}|${file.size}`,
    get: (id) => tx("readonly", (s) => s.get(id)).catch(() => null),
    put: (p) => tx("readwrite", (s) => s.put(p)).catch(() => null),
    remove: (id) => tx("readwrite", (s) => s.delete(id)).catch(() => null),
    // newest first, without the PDF bytes
    async list() {
      try {
        const all = await tx("readonly", (s) => s.getAll());
        return (all || []).map(({ pdf, ...rest }) => rest).sort((a, b) => (b.openedAt || "").localeCompare(a.openedAt || ""));
      } catch (_) { return []; }
    },
    // Only the settings change: read, merge, write (keeps the stored PDF)
    async saveState(id, state) {
      const p = await this.get(id);
      if (p) { p.state = state; await this.put(p); }
    },
  };
})();
