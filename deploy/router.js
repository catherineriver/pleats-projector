// plts.app/projector* -> the "pleats-projector" Pages project (deployed by CI from this repo).
// The rest of plts.app stays on its own Pages project. CI deploys this (.github/workflows/ci.yml).
const ORIGIN = "https://pleats-projector.pages.dev";
const BASE = "/projector";

export default {
  async fetch(request) {
    const url = new URL(request.url);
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
