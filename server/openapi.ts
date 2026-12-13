/**
 * OpenAPI route table for the API. Each route reuses the handler's own zod
 * Query schema, so the spec (openapi.json, `pnpm openapi`) cannot drift from
 * validation. CI fails if openapi.json is stale and runs oasdiff against main.
 */
import { createRoute, z } from "@hono/zod-openapi";
import pkg from "../package.json";
import { APP_LANGS } from "../src/lib/voice/langPref";
import { Query as AggregateQuery } from "../api/aggregate";
import { Query as AreasQuery } from "../api/areas";
import { Query as BlocksQuery } from "../api/blocks";
import { Query as StreetQuery } from "../api/street";
import { Query as HazardsQuery } from "./features/hazards/routes";
import { NearQuery as ParkingNearQuery } from "./features/parking/routes";
import { BrandsBox as StorefrontBrandsQuery, LogoQuery as StorefrontLogoQuery } from "./features/storefronts/routes";
import { AlongQuery as TrafficAlongQuery } from "./features/traffic/routes";
import { HourQuery as WeatherHourQuery, Query as WeatherQuery } from "./features/weather/routes";
import { AllQuery as AllSegmentsQuery, AllResponse as AllSegmentsResponse, Query as SegmentsQuery, Response_ as SegmentsResponse } from "./features/transit/segments";
import { Query as LiveQuery } from "./features/transit/live";
import { Query as BusSegmentsQuery, Response_ as BusSegmentsResponse } from "./features/transit/busSegments";
import { AccuracyResponse as HealthAccuracyResponse, CoverageResponse as HealthCoverageResponse, HoursQuery as HealthHoursQuery, HoursResponse as HealthHoursResponse } from "./features/transit/health";
import { LearningHealthResponse as HealthLearningResponse } from "./features/transit/learningHealth";
import { Query as HealthBusSpeedsQuery, Response_ as HealthBusSpeedsResponse } from "./features/transit/busSpeeds";
import { EventsResponse, Query as EventsQuery } from "./features/events/schema";
import { PlaceToiletsResponse, SharedPlacesResponse } from "./features/place-toilets/schema";
import { PhotoQuery as PlacePhotoQuery, PlacePhoto } from "./features/place-toilets/photo";
import { IndoorPlanQuery } from "./features/restrooms/indoorPlan";
import { IndoorPlanResponse } from "./lib/indoorFloor";
import { RestroomsResponse, StationRestroomsResponse } from "./features/restrooms/schema";
import { AnswerBody as RestroomAnswerBody, SummaryQuery as RestroomAnswerQuery, SummaryResponse as RestroomAnswerSummaries } from "./features/restrooms/answers";

const Json = z.record(z.string(), z.unknown()).openapi("Json");
const ApiError = z.object({ error: z.string(), issues: z.array(z.string()).optional() }).openapi("ApiError");

const errors = {
  400: { description: "Invalid query", content: { "application/json": { schema: ApiError } } },
  502: { description: "Upstream (Octo / R2) error", content: { "application/json": { schema: ApiError } } },
};

const jsonRoute = (path: string, summary: string, query?: z.ZodObject, params?: z.ZodObject) =>
  createRoute({
    method: "get",
    path,
    summary,
    request: { ...(query ? { query } : {}), ...(params ? { params } : {}) },
    responses: { 200: { description: "OK", content: { "application/json": { schema: Json } } }, ...errors },
  });

const binary = z.string().openapi({ format: "binary" });

/** octet-stream stays listed beside the real type so older clients keep matching. */
const binaryRoute = (path: string, summary: string, contentType: string) => {
  const content = { "application/octet-stream": { schema: binary }, [contentType]: { schema: binary } };
  return createRoute({
    method: "get",
    path,
    summary,
    responses: {
      200: { description: "Whole file", content },
      206: { description: "Byte range (Range header)", content },
      ...errors,
    },
  });
};

/**
 * POST /api/stt: speech-to-text for browsers without a working recognizer.
 * multipart/form-data with `audio` (one short recording, at most 2 MB) and an
 * optional `lang` (BCP 47). The body is read by the handler, not validated here.
 */
export const STT_ROUTE = createRoute({
  method: "post",
  path: "/api/stt",
  summary: "Transcribe one short voice turn (Whisper); the audio is not stored",
  responses: {
    200: { description: "The words heard", content: { "application/json": { schema: z.object({ text: z.string() }).openapi("SttResult") } } },
    400: { description: "No recording", content: { "application/json": { schema: ApiError } } },
    413: { description: "Recording too long", content: { "application/json": { schema: ApiError } } },
    429: { description: "Too many requests", content: { "application/json": { schema: ApiError } } },
    502: { description: "Transcription failed", content: { "application/json": { schema: ApiError } } },
    503: { description: "Speech-to-text is not set up on this server", content: { "application/json": { schema: ApiError } } },
  },
});

export const TTS_ROUTE = createRoute({
  method: "post",
  path: "/api/tts",
  summary: "Read a short answer aloud with Kokoro (16-bit mono PCM); the text is not stored",
  responses: {
    200: { description: "Streamed speech; the sample rate is in X-Sample-Rate", content: { "audio/L16": { schema: z.string().openapi({ format: "binary" }) } } },
    400: { description: "No text, or too long", content: { "application/json": { schema: ApiError } } },
    415: { description: "No Kokoro voice for this language; the browser speaks it", content: { "application/json": { schema: ApiError } } },
    429: { description: "Too many requests", content: { "application/json": { schema: ApiError } } },
    502: { description: "The voice server failed", content: { "application/json": { schema: ApiError } } },
    503: { description: "No voice server is set up", content: { "application/json": { schema: ApiError } } },
  },
});

/** GET /api/tts/clip/{key}: a notice walk's step made ahead (server/features/agent/noticeClips.ts). */
export const TTS_CLIP_ROUTE = createRoute({
  method: "get",
  path: "/api/tts/clip/{key}",
  summary: "A notice walk's spoken step, made ahead and kept (16-bit mono PCM); the key names the words, language and voice, so it never changes",
  request: { params: z.object({ key: z.string().regex(/^[0-9a-f]{64}$/).openapi({ param: { name: "key", in: "path" }, example: "0".repeat(64) }) }) },
  responses: {
    200: { description: "The clip; the sample rate is in X-Sample-Rate. Cached for a year", content: { "audio/L16": { schema: z.string().openapi({ format: "binary" }) } } },
    400: { description: "Not a clip key", content: { "application/json": { schema: ApiError } } },
    404: { description: "Not made yet: speak the line with POST /api/tts", content: { "application/json": { schema: ApiError } } },
  },
});

/** GET /api/tts/voice: what the phone needs to compute a clip's key. */
export const TTS_VOICE_ROUTE = createRoute({
  method: "get",
  path: "/api/tts/voice",
  summary: "The voice notice-walk clips are made with, and the languages they are made in (empty when clips are off)",
  responses: {
    200: { description: "The voice and languages", content: { "application/json": { schema: z.object({ voice: z.string(), langs: z.array(z.string()) }) } } },
  },
});

/** POST /api/voice/token: a LiveKit token for one live voice call, for the map's hands-free call or the presenter's (#299). */
export const VOICE_TOKEN_ROUTE = createRoute({
  method: "post",
  path: "/api/voice/token",
  summary: "A token for one live voice call in a new room, with the app's voice worker asked to join; no secret is returned",
  request: {
    body: { required: true, content: { "application/json": { schema: z.object({ use: z.enum(["map", "present"]) }) } } },
  },
  responses: {
    200: {
      description: "The LiveKit server, the new room and a token that joins only it",
      content: { "application/json": { schema: z.object({ url: z.string(), room: z.string(), token: z.string() }).openapi("VoiceGrant") } },
    },
    400: { description: "No use, or not map or present", content: { "application/json": { schema: ApiError } } },
    429: { description: "Too many requests", content: { "application/json": { schema: ApiError } } },
    503: { description: "Live calls are not set up on this server", content: { "application/json": { schema: ApiError } } },
  },
});

export const TRANSLATE_ROUTE = createRoute({
  method: "post",
  path: "/api/agent/translate",
  summary: "A service notice's short steps in the rider's language; station, street and line names stay as written",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: z.object({ lang: z.enum(["es", "zh", "ru", "bn", "ht", "fr", "ko"]), lines: z.array(z.string().max(400)).min(1).max(24) }) } },
    },
  },
  responses: {
    200: { description: "The lines, translated, in the same order", content: { "application/json": { schema: z.object({ lines: z.array(z.string()) }) } } },
    400: { description: "No lines, too many, or not one of the app's other languages", content: { "application/json": { schema: ApiError } } },
    429: { description: "Too many requests", content: { "application/json": { schema: ApiError } } },
    502: { description: "The model failed", content: { "application/json": { schema: ApiError } } },
  },
});

/** A place for POST /api/agent/plan: a label and a point (a picked suggestion, or the rider's position), or words to look up. */
const PlanPlace = z.union([
  z.object({ label: z.string().min(1).max(120), at: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]) }),
  z.object({ text: z.string().min(2).max(120) }),
]);

/** POST /api/agent/plan: a transit trip planned without the chat, for the trip sheet's time control and the Plan trip form. */
export const PLAN_ROUTE = createRoute({
  method: "post",
  path: "/api/agent/plan",
  summary: "A transit trip between two places, leaving now, leaving at a New York time or arriving by one, with up to two alternatives; no model is asked",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: z.object({
        from: PlanPlace,
        to: PlanPlace,
        when: z.object({ kind: z.enum(["now", "depart", "arrive"]), at: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/).optional() }),
        stepFree: z.boolean().optional(),
      }) } },
    },
  },
  responses: {
    200: { description: "The trip, its legs and its alternatives, as the agent's transit_plan draws them", content: { "application/json": { schema: z.object({ id: z.string() }).passthrough().openapi("PlannedTrip") } } },
    400: { description: "A missing place, or a time in the past or more than two months ahead", content: { "application/json": { schema: ApiError } } },
    404: { description: "A typed place was not found in New York City", content: { "application/json": { schema: ApiError } } },
    429: { description: "Too many requests", content: { "application/json": { schema: ApiError } } },
    502: { description: "The trip planner did not answer", content: { "application/json": { schema: ApiError } } },
  },
});

/** POST /api/agent/see-sign: which of a walk's signs a rider's photo shows (#88). */
export const SEE_SIGN_ROUTE = createRoute({
  method: "post",
  path: "/api/agent/see-sign",
  summary: "Which one of a short list of station signs a photo shows, by the words read off it; the photo is passed to a vision model and not kept",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: z.object({ image: z.string().max(800_100), signs: z.array(z.object({ id: z.string().max(60), sign: z.string().max(160) })).min(1).max(30) }) } },
    },
  },
  responses: {
    200: { description: "The id of the sign whose words were read in the photo, or null, and the words read", content: { "application/json": { schema: z.object({ id: z.string().nullable(), read: z.string() }) } } },
    400: { description: "Not a JPEG, too big, or no signs to choose from", content: { "application/json": { schema: ApiError } } },
    429: { description: "Too many requests", content: { "application/json": { schema: ApiError } } },
    502: { description: "The model failed", content: { "application/json": { schema: ApiError } } },
    503: { description: "No model that can look at a photo is set up", content: { "application/json": { schema: ApiError } } },
  },
});

/** POST /api/restroom-answers: what a rider found when a walk ended at a restroom (#249). */
export const RESTROOM_ANSWER_ROUTE = createRoute({
  method: "post",
  path: "/api/restroom-answers",
  summary: "Store one anonymous answer to Did you get to use the restroom?, asked once after a restroom walk (restroom id, answers and a timestamp; no account, device or position)",
  request: { body: { required: true, content: { "application/json": { schema: RestroomAnswerBody } } } },
  responses: {
    204: { description: "Stored" },
    400: { description: "Not a restroom id, or an answer of the wrong kind", content: { "application/json": { schema: ApiError } } },
    502: errors[502],
  },
});

const LiveCode = z.object({ code: z.string().regex(/^[A-HJ-NP-Z2-9]{4,8}$/).openapi({ description: "The code the phone page shows: 4 to 8 capital letters and digits", example: "K7QF" }) });

/** POST /api/live/{code}/state: where a phone in the live demo thinks it is (#186). */
export const LIVE_STATE_ROUTE = createRoute({
  method: "post",
  path: "/api/live/{code}/state",
  summary: "Live phone demo: the phone's newest position by steps and compass, kept in memory for the screens watching its code",
  request: {
    params: LiveCode,
    body: { required: true, content: { "application/json": { schema: z.object({}).passthrough() } } },
  },
  responses: {
    200: { description: "Kept and handed to the watchers", content: { "application/json": { schema: z.object({ ok: z.boolean() }) } } },
    400: { description: "Not a code, or not a JSON object under 200 KB", content: { "application/json": { schema: ApiError } } },
    429: { description: "Too many requests", content: { "application/json": { schema: ApiError } } },
    503: { description: "Too many phones are being followed at once", content: { "application/json": { schema: ApiError } } },
  },
});

/** GET /api/live/{code}/watch: the stream a second screen reads. */
export const LIVE_WATCH_ROUTE = createRoute({
  method: "get",
  path: "/api/live/{code}/watch",
  summary: "Live phone demo: the phone's state now and then each change, as server-sent events",
  request: { params: LiveCode },
  responses: {
    200: { description: "One `data:` line of JSON per update", content: { "text/event-stream": { schema: z.string() } } },
    400: { description: "Not a code", content: { "application/json": { schema: ApiError } } },
    429: { description: "Too many screens are watching this phone", content: { "application/json": { schema: ApiError } } },
    503: { description: "Too many phones are being followed at once", content: { "application/json": { schema: ApiError } } },
  },
});

/** POST /api/agent: the smart-mode trip agent. Body mirrors src/features/agent/schema.ts `requestBody`. */
export const AGENT_ROUTE = createRoute({
  method: "post",
  path: "/api/agent",
  summary: "Smart-mode trip agent (NDJSON stream of text, tool and map-command events)",
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z
            .object({
              messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string() })).min(1).max(30),
              location: z.object({ lon: z.number(), lat: z.number() }).nullable().optional(),
              mode: z.enum(["walk", "transit", "drive"]).optional(),
              now: z.string().optional(),
              context: z
                .object({
                  source: z.literal("street-view"),
                  lon: z.number(),
                  lat: z.number(),
                  heading: z.number().nullable().optional(),
                  nearestStation: z.string().nullable().optional(),
                  nearestEntrance: z.string().nullable().optional(),
                  followedTrain: z.string().nullable().optional(),
                })
                .optional(),
              lang: z.string().max(35).optional(),
              memory: z.string().max(240).optional(),
            })
            .openapi("AgentRequest"),
        },
      },
    },
  },
  responses: {
    200: { description: "One JSON StreamEvent per line", content: { "application/x-ndjson": { schema: z.string() } } },
    400: { description: "Invalid body", content: { "application/json": { schema: ApiError } } },
    429: {
      description: "Fair-use limit for this client; Retry-After says when the next question frees up",
      headers: { "Retry-After": { description: "Seconds until the next question is allowed", schema: { type: "integer" } } },
      content: {
        "application/json": {
          schema: z
            .object({ error: z.literal("rate_limited"), message: z.string(), retryAfterSeconds: z.number().int(), retryAt: z.string() })
            .openapi("AgentRateLimited"),
        },
      },
    },
  },
});

/** The recording's own JSON, as src/features/recorder/format.ts reads it; the handler validates it with parseRecording. */
const RecordingJson = z.record(z.string(), z.unknown()).openapi({ description: "The walk's JSON (docs/RECORDING_FORMAT.md). It must parse as a recording." });
const RecordingId = z.object({ id: z.string().min(1).openapi({ param: { name: "id", in: "path" }, example: "6c1e2b3a-0f4d-4d7a-9e2c-1a2b3c4d5e6f" }) });

/**
 * A station walk sent from a phone in parts (#223): one call to start, one per byte range of the
 * video, one to finish. Nothing here serves a recording back.
 */
export const START_ROUTE = createRoute({
  method: "post",
  path: "/api/recordings",
  summary: "Start sending a station-walk recording: its JSON is read and checked, and the part size to send the video in comes back",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: z.object({ device: z.string().min(1), json: RecordingJson, bytes: z.number().int().nonnegative().optional() }) } },
    },
  },
  responses: {
    200: { description: "Where to send the parts, and how big to make them", content: { "application/json": { schema: z.object({ uploadId: z.string(), received: z.number().int(), chunk: z.number().int() }) } } },
    400: { description: "The JSON does not parse as a recording", content: { "application/json": { schema: ApiError } } },
    413: { description: "The video is over the size this server takes", content: { "application/json": { schema: ApiError } } },
    429: { description: "This device has sent its allowance of recordings today", content: { "application/json": { schema: ApiError } } },
  },
});

export const PART_ROUTE = createRoute({
  method: "put",
  path: "/api/recordings/{id}/part",
  summary: "One byte range of the video, as the raw bytes in the body; the answer is how many the server holds, so a phone that lost its signal resumes from there",
  request: {
    params: RecordingId,
    query: z.object({ from: z.string().regex(/^\d{1,12}$/).openapi({ param: { name: "from", in: "query" }, description: "The byte offset this part starts at", example: "0" }) }),
    body: { required: true, content: { "application/octet-stream": { schema: z.string().openapi({ format: "binary" }) } } },
  },
  responses: {
    200: { description: "Kept; `received` is the byte count the server now holds", content: { "application/json": { schema: z.object({ received: z.number().int() }) } } },
    400: { description: "No offset, or an empty part", content: { "application/json": { schema: ApiError } } },
    404: { description: "No such upload is waiting", content: { "application/json": { schema: ApiError } } },
    409: { description: "The offset is not where the server is; `received` says where that is", content: { "application/json": { schema: z.object({ received: z.number().int() }) } } },
    413: { description: "The part is over 16 MB", content: { "application/json": { schema: ApiError } } },
  },
});

export const FINISH_ROUTE = createRoute({
  method: "post",
  path: "/api/recordings/{id}/finish",
  summary: "The parts joined, and the recording's JSON, handed to Octo files as walk-<startedAt>.mp4 and walk-<startedAt>-json.json in the recordings workspace",
  request: { params: RecordingId },
  responses: {
    200: { description: "Stored", content: { "application/json": { schema: z.object({ ok: z.literal(true), file: z.string(), bytes: z.number().int() }) } } },
    404: { description: "No such upload is waiting", content: { "application/json": { schema: ApiError } } },
    409: { description: "The parts do not add up to the size the phone promised", content: { "application/json": { schema: ApiError } } },
    502: { description: "The recording store failed", content: { "application/json": { schema: ApiError } } },
    503: { description: "No recording store is set up", content: { "application/json": { schema: z.object({ error: z.literal("no recording store") }) } } },
  },
});

/** Hono path (":block") -> route. Order matches server/app.ts. */
export const ROUTES = {
  "/api/aggregate": jsonRoute("/api/aggregate", "Precomputed noise / crash rollup", AggregateQuery),
  "/api/area/:block": jsonRoute(
    "/api/area/{block}",
    "Every source for one block",
    undefined,
    z.object({ block: z.string().openapi({ param: { name: "block", in: "path" }, example: "120:340" }) }),
  ),
  "/api/areas": jsonRoute("/api/areas", "Simplified boundary GeoJSON", AreasQuery),
  "/api/block-tiles": binaryRoute("/api/block-tiles", "Real NYC tax-block PMTiles", "application/vnd.pmtiles"),
  "/api/blocks": jsonRoute("/api/blocks", "One row per area for a source", BlocksQuery),
  "/api/city-tiles": binaryRoute("/api/city-tiles", "Citywide 3D-city PMTiles", "application/vnd.pmtiles"),
  "/api/vehicle-models/:mode": binaryRoute("/api/vehicle-models/{mode}", "Live-vehicle glTF model (subway, bus, rail)", "model/gltf-binary"),
  "/api/restrooms/stations": createRoute({
    method: "get",
    path: "/api/restrooms/stations",
    summary: "Restrooms inside subway stations (GeoJSON, same shape as /api/restrooms): the MTA's monthly station amenities on data.ny.gov, one per station, with the MTA's stated hours",
    responses: { 200: { description: "OK", content: { "application/json": { schema: StationRestroomsResponse } } }, ...errors },
  }),
  "/api/restrooms": createRoute({
    method: "get",
    path: "/api/restrooms",
    summary: "Public restrooms GeoJSON: NYC Open Data merged with OpenStreetMap public toilets (ODbL); places within ~40 m are one record, each with its source and asOf",
    responses: { 200: { description: "OK", content: { "application/json": { schema: RestroomsResponse } } }, ...errors },
  }),
  "/api/indoor-plan": createRoute({
    method: "get",
    path: "/api/indoor-plan",
    summary: "One mall's or department store's indoor plan from OpenStreetMap (ODbL): rooms, corridors and areas by floor; 404 where OpenStreetMap has none",
    request: { query: IndoorPlanQuery },
    responses: { 200: { description: "OK", content: { "application/json": { schema: IndoorPlanResponse } } }, ...errors },
  }),
  "/api/restroom-answers": createRoute({
    method: "get",
    path: "/api/restroom-answers",
    summary: "Recent rider answers for up to 100 restrooms, summarised: the latest confirmation in 30 days, whether it was free, and No answers since",
    request: { query: RestroomAnswerQuery },
    responses: { 200: { description: "OK", content: { "application/json": { schema: RestroomAnswerSummaries } } }, ...errors },
  }),
  "/api/sources": jsonRoute("/api/sources", "Source registry metadata and freshness"),
  "/api/street": jsonRoute("/api/street", "Street noise / crash stats", StreetQuery),
  "/api/weather/hour": jsonRoute("/api/weather/hour", "One forecast hour (Open-Meteo) and active NWS alerts near a point, rounded to about 1 km", WeatherHourQuery),
  "/api/weather": jsonRoute("/api/weather", "Current weather near a point (Open-Meteo, NWS fallback)", WeatherQuery),
  "/api/hazards": jsonRoute("/api/hazards", "Active NWS alerts for NYC and flooded FloodNet sensors", HazardsQuery),
  "/api/ferry": jsonRoute("/api/ferry", "NYC Ferry and Staten Island Ferry routes, piers, and live or estimated vessels"),
  "/api/traffic/along": jsonRoute("/api/traffic/along", "NYC DOT traffic speeds along a line", TrafficAlongQuery),
  "/api/traffic": jsonRoute("/api/traffic", "NYC DOT real-time speed links and today's closures GeoJSON"),
  "/api/parking/near": jsonRoute("/api/parking/near", "Licensed garages and lots near a point", ParkingNearQuery),
  "/api/parking/rules": jsonRoute("/api/parking/rules", "Street parking sign and meter rules near a point", ParkingNearQuery),
  "/api/storefronts/brands": jsonRoute("/api/storefronts/brands", "OSM shops and amenities with brand:wikidata in a small bbox (ODbL)", StorefrontBrandsQuery),
  "/api/storefronts/logo": jsonRoute("/api/storefronts/logo", "A brand's freely licensed Wikidata P154 logo, re-hosted via Octo files (R2)", StorefrontLogoQuery),
  "/api/parking": jsonRoute("/api/parking", "Licensed garages and lots GeoJSON (DCWP + OSM)"),
  "/api/transit-segments/all": createRoute({
    method: "get",
    path: "/api/transit-segments/all",
    summary: "Historical subway segment travel and dwell times for many routes at once, keyed by route; cached for hours when dow and hour are given",
    request: { query: AllSegmentsQuery },
    responses: { 200: { description: "OK", content: { "application/json": { schema: AllSegmentsResponse } } }, ...errors },
  }),
  "/api/transit-segments": createRoute({
    method: "get",
    path: "/api/transit-segments",
    summary: "Historical subway segment travel and dwell times (median, p80) for a route at an hour of the week",
    request: { query: SegmentsQuery },
    responses: { 200: { description: "OK", content: { "application/json": { schema: SegmentsResponse } } }, ...errors },
  }),
  "/api/transit-bus-segments": createRoute({
    method: "get",
    path: "/api/transit-bus-segments",
    summary: "Learned bus stop-to-stop travel and stop dwell times (median seconds) for a route at an hour of the week",
    request: { query: BusSegmentsQuery },
    responses: { 200: { description: "OK", content: { "application/json": { schema: BusSegmentsResponse } } }, ...errors },
  }),
  "/api/transit-health/coverage": createRoute({
    method: "get",
    path: "/api/transit-health/coverage",
    summary: "How much the live tracker has learned: per subway line and bus route, schedule and time-of-day band, the stop-to-stop stretches with learned times and the samples behind them",
    responses: { 200: { description: "OK (ready: false until the observer has built the view)", content: { "application/json": { schema: HealthCoverageResponse } } }, ...errors },
  }),
  "/api/transit-health/accuracy": createRoute({
    method: "get",
    path: "/api/transit-health/accuracy",
    summary: "How far off the tracker's arrival predictions were: median absolute error and share within a minute, by line, time-of-day band, lead time and sample count, with learned times and without",
    responses: { 200: { description: "OK (ready: false until the observer has built the views)", content: { "application/json": { schema: HealthAccuracyResponse } } }, ...errors },
  }),
  "/api/transit-health/hours": createRoute({
    method: "get",
    path: "/api/transit-health/hours",
    summary: "Learned-time samples per single hour of each schedule, for one line or bus route or summed over the system",
    request: { query: HealthHoursQuery },
    responses: { 200: { description: "OK (ready: false until the observer has built the view)", content: { "application/json": { schema: HealthHoursResponse } } }, ...errors },
  }),
  "/api/transit-health/learning": createRoute({
    method: "get",
    path: "/api/transit-health/learning",
    summary: "Transit ML serving telemetry: active promoted models, stream freshness watchdog, ruptures corridor alerts, and lifelines elevator outage risk",
    responses: { 200: { description: "OK (ready: false before learning serving migration runs)", content: { "application/json": { schema: HealthLearningResponse } } }, ...errors },
  }),
  "/api/transit-health/bus-speeds": createRoute({
    method: "get",
    path: "/api/transit-health/bus-speeds",
    summary: "The MTA's published average bus travel times between timepoints (data.ny.gov kufs-yh3x) for a route at a schedule and hour, from a bounded import",
    request: { query: HealthBusSpeedsQuery },
    responses: { 200: { description: "OK (ready: false until the route has been imported)", content: { "application/json": { schema: HealthBusSpeedsResponse } } }, ...errors },
  }),
  "/api/transit-health/notices": jsonRoute(
    "/api/transit-health/notices",
    "The nightly notice coverage report: how many live subway notices became walk facts (by our rules, or by the model with every station, line and direction checked), which fell back to the MTA text and why; format=text gives it as plain text",
    z.object({ format: z.enum(["text"]).optional() }),
  ),
  "/api/transit-notices": jsonRoute(
    "/api/transit-notices",
    "One live subway notice as walk facts ({ id, source: rules | model | text, facts, flags }); a notice no rule or checked model answer reads also carries mta, the MTA text in lang",
    z.object({ id: z.string().max(80), lang: z.enum(APP_LANGS).optional() }),
  ),
  "/api/transit-notices/walk": jsonRoute(
    "/api/transit-notices/walk",
    "Cached and graph-verified AI notice or outage walkthrough ({ source: cache | model | disabled | cooldown | fallback, walk }); returns walk: null when disabled or fallback applies",
    z.object({ id: z.string().max(80).optional(), route: z.string().max(12).optional(), outages: z.string().max(240).optional() }),
  ),
  "/api/transit-live": createRoute({
    method: "get",
    path: "/api/transit-live",
    summary: "Live subway / LIRR / Metro-North trips and (alerts=1) service alerts in one response; ETag + If-None-Match (304), Cache-Control public, s-maxage=30, stale-while-revalidate=30",
    request: { query: LiveQuery },
    responses: {
      200: { description: "OK ({ at, systems: { subway?, lirr?, mnr? }, alerts?, failed? })", content: { "application/json": { schema: Json } } },
      304: { description: "Not modified (If-None-Match matched the ETag)" },
      ...errors,
    },
  }),
  "/api/agent/health": jsonRoute("/api/agent/health", "The default model profile and each smart provider's last health probe (no keys)"),
  "/api/agent/warm": jsonRoute("/api/agent/warm", "Wakes the trip planner and walking routes if they sleep, at most once a minute; the page sends it once on load"),
  "/api/transit": jsonRoute("/api/transit", "Live transit capabilities ({ bus })"),
  "/api/transit/:system": jsonRoute(
    "/api/transit/{system}",
    "Live MTA GTFS-rt (subway / lirr / mnr trips, bus positions, alerts + elevator outages), cached ~15 s; bus?routes=Q1,Q2 filters the cached fleet to at most 20 routes; bus-lines is the borough page catalog; bus-trip?vehicle= (one bus's headsign + upcoming stops), bus-route?route= (route shape + stops) and bus-stops?lat=&lon= (stops within ~300 m with the routes serving each) and bus-arrivals?stop= (next buses at one stop)",
    z.object({ vehicle: z.string().max(40).optional(), route: z.string().max(8).optional(), routes: z.string().max(240).optional(), stop: z.string().max(20).optional(), lat: z.string().max(12).optional(), lon: z.string().max(12).optional() }),
    z.object({ system: z.enum(["subway", "lirr", "mnr", "bus", "bus-lines", "alerts", "bus-trip", "bus-route", "bus-stops", "bus-arrivals"]).openapi({ param: { name: "system", in: "path" }, example: "subway" }) }),
  ),
  "/api/events": createRoute({
    method: "get",
    path: "/api/events",
    summary: "NYC pop-up events, street fairs, markets, outdoor shows, Parks events and event closures (GeoJSON), refreshed nightly",
    request: { query: EventsQuery },
    responses: { 200: { description: "OK", content: { "application/json": { schema: EventsResponse } } }, ...errors },
  }),
  "/api/place-toilets/photo": createRoute({
    method: "get",
    path: "/api/place-toilets/photo",
    summary: "What a business with a restroom looks like: its first Google Places photo and the author to credit; 404 when there is no Google key, match or photo",
    request: { query: PlacePhotoQuery },
    responses: {
      200: { description: "OK", content: { "application/json": { schema: PlacePhoto } } },
      404: { description: "No photo for this place", content: { "application/json": { schema: ApiError } } },
      ...errors,
    },
  }),
  "/api/place-toilets/shared": createRoute({
    method: "get",
    path: "/api/place-toilets/shared",
    summary: "Places likely to have a restroom from a shared Google Maps scrape, refreshed every 15 minutes, without the ones /api/v1/place-toilets already lists (GeoJSON)",
    responses: { 200: { description: "OK", content: { "application/json": { schema: SharedPlacesResponse } } }, ...errors },
  }),
  "/api/place-toilets": createRoute({
    method: "get",
    path: "/api/place-toilets",
    summary: "Restaurants, cafés, bars and shops with a toilet, labelled anyone / customers only (OpenStreetMap, ODbL; GeoJSON, refreshed nightly)",
    responses: { 200: { description: "OK", content: { "application/json": { schema: PlaceToiletsResponse } } }, ...errors },
  }),
  "/api/recordings": START_ROUTE,
  "/api/recordings/:id/part": PART_ROUTE,
  "/api/recordings/:id/finish": FINISH_ROUTE,
} as const;

/**
 * OpenAPI info. `version` is the package version (release-please bumps it), so
 * the spec says which release it describes; CI (oasdiff) requires a major bump
 * for any breaking change.
 */
export const API_INFO = { title: "NYC Map Agent API", version: pkg.version };

/** "/api/x" -> "/api/v1/x" (the canonical, versioned path). */
export const toV1 = (path: string): string => path.replace(/^\/api\//, "/api/v1/");

type AnyRoute = ReturnType<typeof createRoute>;

/** The same route at its /api/v1 path. */
export function toV1Route<R extends AnyRoute>(route: R): R {
  return { ...route, path: toV1(route.path) };
}

/** The unversioned /api/* alias: identical behaviour, flagged deprecated in the spec. */
export function legacyAlias<R extends AnyRoute>(route: R): R {
  return { ...route, deprecated: true, summary: `${route.summary ?? ""} (alias of ${toV1(route.path)})`.trim() };
}
