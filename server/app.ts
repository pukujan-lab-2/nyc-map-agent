/**
 * The app's HTTP API as one portable Hono app. Handlers in api/ are plain
 * Web-standard `GET(Request): Promise<Response>` functions, so this runs
 * unchanged on Node (server/node.ts, Docker), Cloudflare Workers, Bun or Deno,
 * and inside the Vite dev server (vite.config.ts). No host-specific code.
 */
import { OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { apiRateLimit } from "./lib/apiRateLimit";
import { AGENT_ROUTE, FINISH_ROUTE, PLAN_ROUTE, LIVE_STATE_ROUTE, LIVE_WATCH_ROUTE, PART_ROUTE, RESTROOM_ANSWER_ROUTE, SEE_SIGN_ROUTE, START_ROUTE, STT_ROUTE, TRANSLATE_ROUTE, TTS_CLIP_ROUTE, TTS_ROUTE, TTS_VOICE_ROUTE, VOICE_TOKEN_ROUTE, API_INFO, ROUTES, legacyAlias, toV1, toV1Route } from "./openapi";
import * as aggregate from "../api/aggregate";
import * as area from "../api/area/[block]";
import * as areas from "../api/areas";
import * as blockTiles from "../api/block-tiles";
import * as blocks from "../api/blocks";
import * as cityTiles from "../api/city-tiles";
import * as restrooms from "../api/restrooms";
import * as sources from "../api/sources";
import * as street from "../api/street";
import * as vehicleModels from "../api/vehicle-models/[mode]";
import * as weather from "./features/weather/routes";
import * as presenter from "./features/presenter/routes";
import * as hazards from "./features/hazards/routes";
import * as ferry from "./features/ferry/routes";
import * as traffic from "./features/traffic/routes";
import * as parking from "./features/parking/routes";
import * as agent from "./features/agent/routes";
import { transcribe } from "./features/agent/stt";
import { speak, startVoiceKeeper } from "./features/agent/tts";
import { getClip, getVoice, startNoticeClips } from "./features/agent/noticeClips";
import { voiceTokenAsync } from "./features/agent/voiceToken";
import { translate, translateLines } from "./features/agent/translate";
import { planDirect } from "./features/agent/planDirect";
import { pickProfile, smartProviders } from "./features/agent/providers";
import { seeSign } from "./features/agent/seeSign";
import { setBusStopFinder } from "./features/agent/busStops";
import * as transit from "./features/transit/routes";
import { setCornerFinder } from "./features/transit/outagePlaces";
import { setRestroomSources, type RestroomGroup, type RestroomPlace } from "./features/agent/services";
import { findCorner } from "./features/agent/corner";
import * as transitSegments from "./features/transit/segments";
import * as transitLive from "./features/transit/live";
import * as transitBusSegments from "./features/transit/busSegments";
import * as transitHealth from "./features/transit/health";
import * as transitLearningHealth from "./features/transit/learningHealth";
import * as transitBusSpeeds from "./features/transit/busSpeeds";
import * as transitNotices from "./features/transit/noticeRoutes";
import type { NoticeDeps } from "./features/transit/noticeHelper";
import * as events from "./features/events/routes";
import * as placeToilets from "./features/place-toilets/routes";
import * as placePhoto from "./features/place-toilets/photo";
import * as placeShared from "./features/place-toilets/shared";
import * as indoorPlan from "./features/restrooms/indoorPlan";
import * as restroomAnswers from "./features/restrooms/answers";
import * as stationRestrooms from "./features/restrooms/stations";
import * as storefronts from "./features/storefronts/routes";
import * as recording from "./features/recordings/upload";
import * as live from "./features/live/routes";

type Handler = { GET: (request: Request) => Promise<Response> };

/**
 * The notice helper (step 8 of docs/PLAN-notice-walks.md) borrows the agent's model and translate path. One server
 * feature may not import another, so they meet here.
 */
export const noticeDeps: NoticeDeps = {
  model: () => agent.defaultModel(undefined, undefined, pickProfile(undefined)),
  hasModel: () => smartProviders().length > 0 || Boolean(process.env.INFERHUB_API_KEY?.trim()),
  translate: (lang, lines, opts) => translateLines(lang, lines, opts),
};

// Elevator outages are placed on the map by the city's street corner table, which the agent feature owns.
setCornerFinder(findCorner);
// The chat's nearest_restroom sees what the app's restroom list shows (owner, 2026-11-30): each source's own route,
// read in process, so the chat and the list never disagree. A source that fails is left out.
async function featuresOf(group: RestroomGroup, res: Promise<Response>): Promise<RestroomPlace[]> {
  try {
    const r = await res;
    if (!r.ok) return [];
    const body = (await r.json()) as { features?: Array<{ geometry?: { coordinates?: [number, number] }; properties?: Record<string, unknown> }> };
    return (body.features ?? []).flatMap((f) => {
      const [lon, lat] = f.geometry?.coordinates ?? [NaN, NaN];
      return Number.isFinite(lon) && Number.isFinite(lat) ? [{ group, lon, lat, props: f.properties ?? {} }] : [];
    });
  } catch {
    return [];
  }
}
setRestroomSources(
  async () => {
    const [pub, stations, biz, shared] = await Promise.all([featuresOf("public", restrooms.GET()), featuresOf("station", stationRestrooms.GET()), featuresOf("business", placeToilets.GET()), featuresOf("shared", placeShared.GET())]);
    // A station the city list already has ("Fulton St (A-C) MTA Restroom") counts once, as the city's (as the app does).
    const transit = pub.filter((p) => /\b(MTA|LIRR)\b/.test(typeof p.props.name === "string" ? p.props.name : ""));
    const near = (a: RestroomPlace, b: RestroomPlace) => Math.hypot((a.lon - b.lon) * 84_400, (a.lat - b.lat) * 111_320) < 150;
    return [...pub, ...stations.filter((s) => !transit.some((t) => near(s, t))), ...biz, ...shared];
  },
  async (ids) => {
    const r = await restroomAnswers.GET(new Request(`http://local/api/restroom-answers?ids=${encodeURIComponent(ids.join(","))}`));
    return r.ok ? ((await r.json()) as { answers: Record<string, { confirmedAt: string | null; warn: boolean }> }).answers : {};
  },
);

const routes: Array<[string, Handler]> = [
  ["/api/aggregate", aggregate],
  ["/api/area/:block", area],
  ["/api/areas", areas],
  ["/api/block-tiles", blockTiles],
  ["/api/blocks", blocks],
  ["/api/city-tiles", cityTiles],
  ["/api/restrooms/stations", { GET: stationRestrooms.GET }],
  ["/api/restrooms", restrooms],
  ["/api/restroom-answers", restroomAnswers],
  ["/api/sources", sources],
  ["/api/street", street],
  ["/api/vehicle-models/:mode", vehicleModels],
  ["/api/weather/hour", { GET: weather.GET_HOUR }],
  ["/api/weather", weather],
  ["/api/hazards", hazards],
  ["/api/ferry", ferry],
  ["/api/traffic/along", { GET: traffic.GET_ALONG }],
  ["/api/traffic", traffic],
  ["/api/parking/near", { GET: parking.GET_NEAR }],
  ["/api/parking/rules", { GET: parking.GET_RULES }],
  ["/api/parking", parking],
  ["/api/transit-segments/all", { GET: transitSegments.GET_ALL }],
  ["/api/transit-segments", transitSegments],
  ["/api/transit-live", transitLive],
  ["/api/transit-bus-segments", transitBusSegments],
  ["/api/transit-health/coverage", { GET: transitHealth.GET_COVERAGE }],
  ["/api/transit-health/accuracy", { GET: transitHealth.GET_ACCURACY }],
  ["/api/transit-health/hours", { GET: transitHealth.GET_HOURS }],
  ["/api/transit-health/learning", { GET: transitLearningHealth.GET }],
  ["/api/transit-health/bus-speeds", transitBusSpeeds],
  ["/api/transit-health/notices", { GET: transitNotices.GET_REPORT }],
  ["/api/transit-notices", { GET: (r) => transitNotices.GET_FACTS(r, noticeDeps) }],
  ["/api/transit-notices/walk", { GET: (r) => transitNotices.GET_WALK(r, noticeDeps) }],
  ["/api/agent/health", agent.health],
  ["/api/agent/warm", agent.warm],
  ["/api/transit", transit],
  ["/api/transit/:system", transit],
  ["/api/events", events],
  ["/api/place-toilets/photo", placePhoto],
  ["/api/place-toilets/shared", { GET: placeShared.GET }],
  ["/api/place-toilets", placeToilets],
  ["/api/indoor-plan", indoorPlan],
  ["/api/storefronts/logo", { GET: storefronts.GET_LOGO }],
  ["/api/storefronts/brands", storefronts],
];

export const app = new OpenAPIHono({
  // Same 400 shape as api/_lib/http.ts parseQuery.
  defaultHook: (result, c) => {
    if (!result.success) {
      return c.json(
        { error: "invalid_query", issues: result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) },
        400,
        { "cache-control": "no-store" },
      );
    }
  },
});
// The phone app (#342) serves its page from the phone, so its requests come from another origin:
// capacitor://localhost on iPhone, https://localhost on Android. Only those two get CORS; no cookies are
// involved. First, so a refused (429) answer still reaches the app. The tile ranges need their headers exposed.
export const APP_ORIGINS = ["capacitor://localhost", "https://localhost"];
app.use("/api/*", cors({ origin: APP_ORIGINS, exposeHeaders: ["content-range", "accept-ranges", "content-length", "etag", "retry-after"], maxAge: 86_400 }));
// Refresh spam and scripts get a 429 before any handler runs (#369).
app.use("/api/*", apiRateLimit());
// Rollups and boundaries are 0.2-2 MB of JSON; gzip cuts them ~5x.
app.use("/api/*", async (c, next) => {
  // Tile ranges are already-compressed binary; gzip would break Content-Range.
  const p = c.req.path.replace(/^\/api\/v1\//, "/api/");
  if (p === "/api/city-tiles" || p === "/api/block-tiles" || p.startsWith("/api/vehicle-models/") || p === "/api/agent" || p === "/api/tts" || p.startsWith("/api/tts/clip/") || p.startsWith("/api/live/")) return next(); // streams
  return compress()(c, next);
});
// Canonical paths are /api/v1/*; /api/* stays as an alias (marked deprecated in the spec).
for (const [path, handler] of routes) {
  const spec = (ROUTES as Record<string, (typeof ROUTES)[keyof typeof ROUTES]>)[path];
  for (const [p, s] of [[toV1(path), spec && toV1Route(spec)], [path, spec && legacyAlias(spec)]] as const) {
    if (s) {
      // Handlers build their own Response; the route only adds validation + docs.
      app.openapi(s, ((c: Context) => handler.GET(c.req.raw)) as never);
    } else {
      app.get(p, (c) => handler.GET(c.req.raw));
    }
  }
}

/** Every mounted path; scripts/openapi.ts fails if one has no spec in server/openapi.ts. */
export const MOUNTED_PATHS = routes.map(([path]) => path);

// Smart-mode agent (POST, NDJSON stream; body validated by zod in the handler). Skips gzip above.
// The handler validates the body itself (zod) so it can stream; the route adds docs.
// The route's body validator has already read c.req.raw, so the handler gets a
// fresh Request rebuilt from Hono's cached JSON (reading c.req.raw again 400s).
const agentHandler = async (c: Context) => {
  const body: unknown = await c.req.json().catch(() => null);
  return agent.POST(new Request(c.req.url, { method: "POST", headers: c.req.raw.headers, body: JSON.stringify(body), signal: c.req.raw.signal }));
};
app.openapi(toV1Route(AGENT_ROUTE), agentHandler as never);
app.openapi(legacyAlias(AGENT_ROUTE), agentHandler as never);

// Speech-to-text fallback (multipart; the handler reads the form itself).
const sttHandler = async (c: Context) => transcribe(await c.req.formData(), c.req.raw.headers);
app.openapi(toV1Route(STT_ROUTE), sttHandler as never);
app.openapi(legacyAlias(STT_ROUTE), sttHandler as never);
const ttsHandler = (c: Context) => speak(c.req.raw);
app.openapi(toV1Route(TTS_ROUTE), ttsHandler as never);
app.openapi(legacyAlias(TTS_ROUTE), ttsHandler as never);
// A notice walk's steps, made ahead when the notice arrives (noticeClips.ts).
const clipHandler = (c: Context) => getClip(c.req.param("key") ?? "");
app.openapi(toV1Route(TTS_CLIP_ROUTE), clipHandler as never);
app.openapi(legacyAlias(TTS_CLIP_ROUTE), clipHandler as never);
const voiceHandler = () => getVoice();
app.openapi(toV1Route(TTS_VOICE_ROUTE), voiceHandler as never);
app.openapi(legacyAlias(TTS_VOICE_ROUTE), voiceHandler as never);
// A live voice call's token (#299): 503 until LIVEKIT_API_KEY and LIVEKIT_API_SECRET are set. The validator has read the body.
const voiceTokenHandler = async (c: Context) => voiceTokenAsync(await c.req.json().catch(() => null), c.req.raw.headers);
app.openapi(toV1Route(VOICE_TOKEN_ROUTE), voiceTokenHandler as never);
app.openapi(legacyAlias(VOICE_TOKEN_ROUTE), voiceTokenHandler as never);
// A notice's steps in the rider's language (#55). As for the agent, the validator has read the body already.
const translateHandler = async (c: Context) => {
  const body: unknown = await c.req.json().catch(() => null);
  return translate(new Request(c.req.url, { method: "POST", headers: c.req.raw.headers, body: JSON.stringify(body), signal: c.req.raw.signal }));
};
app.openapi(toV1Route(TRANSLATE_ROUTE), translateHandler as never);
app.openapi(legacyAlias(TRANSLATE_ROUTE), translateHandler as never);
// A trip planned from the trip sheet's time control or the Plan trip form, without the chat. The validator has read the body.
const planHandler = async (c: Context) => {
  const body: unknown = await c.req.json().catch(() => null);
  return planDirect(new Request(c.req.url, { method: "POST", headers: c.req.raw.headers, body: JSON.stringify(body), signal: c.req.raw.signal }));
};
app.openapi(toV1Route(PLAN_ROUTE), planHandler as never);
app.openapi(legacyAlias(PLAN_ROUTE), planHandler as never);
const seeSignHandler = async (c: Context) => {
  const body: unknown = await c.req.json().catch(() => null);
  return seeSign(new Request(c.req.url, { method: "POST", headers: c.req.raw.headers, body: JSON.stringify(body), signal: c.req.raw.signal }));
};
app.openapi(toV1Route(SEE_SIGN_ROUTE), seeSignHandler as never);
app.openapi(legacyAlias(SEE_SIGN_ROUTE), seeSignHandler as never);
// Presentation assistant requests keep credentials on the server.
app.get("/api/presenter/status", () => presenter.status());
for (const kind of ["ask", "chat", "weather"] as const) {
  app.post(`/api/presenter/${kind}`, (c) => presenter.post(kind, c.req.raw, undefined, undefined, weather.GET));
}
// A rider's answer after a walk ends at a restroom (#249). The validator has read the body already.
const restroomAnswerHandler = async (c: Context) => {
  const body: unknown = await c.req.json().catch(() => null);
  return restroomAnswers.POST(new Request(c.req.url, { method: "POST", headers: c.req.raw.headers, body: JSON.stringify(body) }));
};
app.openapi(toV1Route(RESTROOM_ANSWER_ROUTE), restroomAnswerHandler as never);
app.openapi(legacyAlias(RESTROOM_ANSWER_ROUTE), restroomAnswerHandler as never);
// The live phone demo (#186): a phone posts its state under a code, screens watch the code. A bad code is the handler's 400.
const liveStateHandler = async (c: Context) => {
  const body: unknown = await c.req.json().catch(() => null);
  return live.postState(c.req.param("code") ?? "", body, Number(c.req.header("content-length") ?? 0) || JSON.stringify(body ?? null).length);
};
const liveWatchHandler = (c: Context) => live.watch(c.req.param("code") ?? "", c.req.raw.signal);
app.openapi(toV1Route(LIVE_STATE_ROUTE), liveStateHandler as never);
app.openapi(legacyAlias(LIVE_STATE_ROUTE), liveStateHandler as never);
app.openapi(toV1Route(LIVE_WATCH_ROUTE), liveWatchHandler as never);
app.openapi(legacyAlias(LIVE_WATCH_ROUTE), liveWatchHandler as never);
// Keep the speech server on our stack so the first spoken answer is not the one that waits for a model swap.
startVoiceKeeper();
// Make each notice's walk speech when the notice arrives, and clean it up when the notice ends (noticeClips.ts).
if (process.env.NODE_ENV !== "test") startNoticeClips(transit.loadAlertsBetween, process.env, console.warn, transitNotices.cachedWalkLinesFor);
// The trip planner says which side of the street a bus stop is on, from where Bus Time puts it.
setBusStopFinder(transit.busStopsNear);

/**
 * Station-walk uploads (#223): start, part, finish. The part body is raw bytes, so Hono's JSON body
 * validator never reads it; each handler parses what it needs and answers with its own Response.
 */
// The route's body validator has read the body, so the handler gets a fresh Request rebuilt from Hono's cached JSON.
const startHandler = async (c: Context) => {
  const body: unknown = await c.req.json().catch(() => null);
  return recording.POST(new Request(c.req.url, { method: "POST", headers: c.req.raw.headers, body: JSON.stringify(body) }));
};
const partHandler = (c: Context) => recording.PUT(c);
const finishHandler = (c: Context) => recording.FINISH(c);
for (const [, s, h] of [
  ["/api/recordings", START_ROUTE, startHandler],
  ["/api/recordings/:id/part", PART_ROUTE, partHandler],
  ["/api/recordings/:id/finish", FINISH_ROUTE, finishHandler],
] as const) {
  app.openapi(toV1Route(s), h as never);
  app.openapi(legacyAlias(s), h as never);
}

const docConfig = { openapi: "3.1.0", info: API_INFO };
app.doc31("/api/v1/openapi.json", docConfig);
app.doc31("/api/openapi.json", docConfig);
app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));

export default app;
export type AppType = typeof app;
