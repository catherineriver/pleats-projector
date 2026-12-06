// plts.app/projector* -> the "pleats-projector" Pages project (deployed by CI from this repo).
// The rest of plts.app stays on its own Pages project. CI deploys this (.github/workflows/ci.yml).
const ORIGIN = "https://pleats-projector.pages.dev";
const BASE = "/projector";
const NAME = /^[A-Za-z][\w:.+-]{0,39}$/;

// POST /projector/e from js/stats.js: {lang, ev: {controlName: count}}. Each name becomes one
// data point in Workers Analytics Engine (binding STATS). Nothing else is stored: no IP, no
// user agent, no id. Bad input is dropped quietly; the answer is always 204.
async function countClicks(request, env) {
  try {
    const body = await request.text();
    if (body.length > 8000 || !env.STATS) return new Response(null, { status: 204 });
    const d = JSON.parse(body);
    const lang = typeof d.lang === "string" && /^[a-z]{2}$/.test(d.lang) ? d.lang : "";
    let n = 0;
    for (const [name, c] of Object.entries(d.ev || {})) {
      if (!NAME.test(name) || ++n > 100) continue;
      const times = Math.min(1000, Math.max(1, Math.floor(Number(c)) || 1));
      env.STATS.writeDataPoint({ indexes: [name], blobs: [name, lang], doubles: [times] });
    }
  } catch (_) { /* not JSON: ignore */ }
  return new Response(null, { status: 204 });
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    if (url.pathname === BASE + "/e") {
      return request.method === "POST" ? countClicks(request, env) : new Response(null, { status: 405 });
    }
    // the app uses relative paths (js/app.js), so it must be served from a folder
    if (url.pathname === BASE) return Response.redirect(`${url.origin}${BASE}/${url.search}`, 301);
    // the route pattern also matches e.g. /projectors: not ours, pass it on unchanged
    if (!url.pathname.startsWith(BASE + "/")) return fetch(request);

    const target = new URL(url.pathname.slice(BASE.length) + url.search, ORIGIN);
    const res = await fetch(new Request(target, request), { redirect: "manual" });
    // Pages redirects (e.g. /index.html -> /) are site-relative: keep them under /projector
    const loc = res.headers.get("location");
    if (loc && loc.startsWith("/") && !loc.startsWith("//")) {
      const out = new Response(res.body, res);
      out.headers.set("location", BASE + loc);
      return out;
    }
    return res;
  },
};
