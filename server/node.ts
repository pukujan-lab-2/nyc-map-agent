/**
 * Node entry: the API plus the built SPA from dist/, on one port.
 *
 *   pnpm build && pnpm start        (PORT, default 8080; OCTO_* in the environment)
 */
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { app as api, noticeDeps } from "./app";
import { startNoticeReport } from "./features/transit/noticeRoutes";
import { startSharedRefresh } from "./features/place-toilets/shared";

/** Exported so tests can exercise routing without binding a port. */
export function createRoot(site = process.env.NYC_PUBLIC_SITE): Hono {
  const root = new Hono();
  // Before the SPA fallback, so a health check never receives index.html.
  root.get("/healthz", (c) => c.json({ ok: true }));
  // The tunnel already sends /about, /_next and /_site to the public site.
  // Forward only its three entry pages. No map cookies or authorization leave this service.
  if (site) root.on("GET", ["/", "/events", "/stories", "/events/", "/stories/"], async (c, next) => {
    const url = new URL(site);
    url.pathname = c.req.path;
    url.search = new URL(c.req.url).search;
    const headers = new Headers({ "accept-encoding": "identity" });
    for (const key of ["accept", "rsc", "next-router-state-tree", "next-router-prefetch", "next-url", "next-router-segment-prefetch"]) {
      const value = c.req.header(key);
      if (value) headers.set(key, value);
    }
    try {
      const response = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(10000) });
      if (response.ok || (response.status >= 300 && response.status < 400)) return response;
      await response.body?.cancel();
    } catch {
      // During the cutover or a site outage the original map is still available.
    }
    if (c.req.path === "/") return next();
    return c.text("The feed is temporarily unavailable.", 503);
  });
  root.route("/", api);
  // Build files carry a content hash in their name, so a phone can keep them until the name changes.
  root.use("/assets/*", async (c, next) => {
    await next();
    if (c.res.status === 200) c.res.headers.set("cache-control", "public, max-age=31536000, immutable");
  });
  // The offline worker must reach phones as soon as it changes (#132): no copy kept by the browser or Cloudflare's edge
  // without asking again. Without this header Cloudflare kept it four hours.
  root.use("/sw.js", async (c, next) => {
    await next();
    if (c.res.status === 200) c.res.headers.set("cache-control", "no-cache");
  });
  root.use("/*", serveStatic({ root: "./dist" }));
  // A build file that is not there (an older build's chunk) is a 404, not the SPA shell served as script.
  root.get("/assets/*", (c) => c.notFound());
  // Client-side routes fall back to the SPA shell.
  root.get("*", serveStatic({ path: "./dist/index.html" }));
  return root;
}

if (process.env.NODE_ENV !== "test") {
  const port = Number(process.env.PORT ?? 8080);
  serve({ fetch: createRoot().fetch, port }, () => console.log(`nyc-map-agent on :${port}`));
  // The nightly notice coverage report (docs/PLAN-notice-walks.md step 8), read at /api/transit-health/notices.
  startNoticeReport(noticeDeps);
  // The shared restroom places, kept fresh on a timer rather than when someone asks (place-toilets/shared.ts).
  startSharedRefresh();
}
