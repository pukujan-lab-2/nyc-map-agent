/**
 * The phone app (#342) serves the page from the phone itself (capacitor://localhost on iPhone,
 * https://localhost on Android), so a request for "/api/..." would ask the phone, not our server.
 * The app build sets VITE_API_BASE to the live site; most callers already prefix it, and this
 * catches the rest (the typed API client, the walk and notice helpers, the map's tile reader) by
 * sending every same-origin /api/ request there. The website leaves VITE_API_BASE unset, so there
 * this does nothing. Images and the map's own worker requests are not covered: see docs/APP_RELEASE.md.
 */
const BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");

/** The API URL for a path such as "/api/v1/agent", absolute in the app and unchanged on the website. */
export function apiUrl(path: string): string {
  return BASE && path.startsWith("/api/") ? `${BASE}${path}` : path;
}

/** The URL to send `url` to instead, or null when it is not one of our same-origin /api/ requests. */
export function rewriteApi(url: string, origin: string, base = BASE): string | null {
  if (!base || base === origin) return null;
  if (url.startsWith("/api/")) return `${base}${url}`;
  if (url.startsWith(`${origin}/api/`)) return `${base}${url.slice(origin.length)}`;
  return null;
}

/** Wraps window.fetch once, before anything else captures it (main.tsx imports this first). */
export function installApiFetch(): void {
  if (!BASE || typeof window === "undefined" || BASE === window.location.origin) return;
  // protocol + host rather than location.origin, which a custom scheme (capacitor://) may report as "null".
  const origin = `${window.location.protocol}//${window.location.host}`;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string" || input instanceof URL) {
      const to = rewriteApi(String(input), origin);
      return original(to ?? input, init);
    }
    const to = rewriteApi(input.url, origin);
    return original(to ? new Request(to, input) : input, init);
  };
}
