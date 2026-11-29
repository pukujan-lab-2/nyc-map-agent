import { z } from "@hono/zod-openapi";
import { octoQuery } from "../../../api/_lib/octo";
import { fail, json } from "../../../api/_lib/http";
import { cached } from "../../lib/ttlCache";
import { searchRequest } from "./google";

/**
 * GET /api/v1/place-toilets/photo?id=osm:node/…: what a business looks like,
 * for the restroom card and the arrival card (owner, 2026-11-29). The first
 * Google Places photo of the place the nightly ingest matched it to
 * (core.place_toilet_google), with its author's attribution, which Google
 * requires next to it. 404 when the server has no GOOGLE_PLACES_KEY, the
 * place has no Google match, or Google has no photo: the app then shows a
 * street photo facing the storefront, or nothing.
 */
export const PhotoQuery = z.object({
  id: z.string().max(160).regex(/^osm:(node|way|relation)\/\d+$/).openapi({ example: "osm:node/5102246388" }),
});

export const PlacePhoto = z
  .object({
    url: z.string().openapi({ description: "A short-lived image address from Google; fetch it, do not store it" }),
    author: z.string().nullable().openapi({ description: "Who took the photo, shown beside it as Google requires" }),
    authorUrl: z.string().nullable(),
    source: z.literal("google"),
  })
  .openapi("PlacePhoto");
export type PlacePhoto = z.infer<typeof PlacePhoto>;

const DETAILS_URL = "https://places.googleapis.com/v1/places/";
const MEDIA_URL = "https://places.googleapis.com/v1/";
/** Google's photo addresses last a while; asking again sooner only costs. */
const KEEP_MS = 6 * 3_600_000;

type Get = (url: string, headers: Record<string, string>) => Promise<unknown>;

interface GPhotos {
  photos?: Array<{ name?: string; authorAttributions?: Array<{ displayName?: string; uri?: string }> }>;
}

/** The first photo of a Google place, or null. Two Places calls: the place's photos, then the first one's address. */
export async function fetchPlacePhoto(placeId: string, key: string, get: Get, env: Record<string, string | undefined> = process.env): Promise<PlacePhoto | null> {
  const details = searchRequest(key, env, `${DETAILS_URL}${encodeURIComponent(placeId)}`, "photos");
  const place = (await get(details.url, details.headers)) as GPhotos | null;
  const photo = place?.photos?.find((p) => p.name && /^places\/[^/]+\/photos\/[^/]+$/.test(p.name));
  if (!photo?.name) return null;
  const media = searchRequest(key, env, `${MEDIA_URL}${photo.name}/media?maxWidthPx=800&skipHttpRedirect=true`, "*");
  const res = (await get(media.url, media.headers)) as { photoUri?: string } | null;
  const url = res?.photoUri;
  if (!url || !/^https:\/\//.test(url)) return null;
  const by = photo.authorAttributions?.[0];
  return { url, author: by?.displayName ?? null, authorUrl: by?.uri && /^https:\/\//.test(by.uri) ? by.uri : null, source: "google" };
}

const get: Get = async (url, headers) => {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`google places ${res.status}`);
  return res.json();
};

const none = () => json({ error: "no_photo" }, { status: 404 });

export async function GET(request: Request): Promise<Response> {
  const q = PhotoQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!q.success) return json({ error: "invalid_query", issues: ["id: an OpenStreetMap place id"] }, { status: 400 });
  const key = process.env.GOOGLE_PLACES_KEY?.trim();
  if (!key) return none();
  try {
    const { rows } = await octoQuery<{ place_id: string | null }>("SELECT place_id FROM core.place_toilet_google WHERE id = $1", [q.data.id]);
    const placeId = rows[0]?.place_id;
    if (!placeId) return none();
    const photo = await cached(`place-photo:${placeId}`, KEEP_MS, () => fetchPlacePhoto(placeId, key, get));
    return photo ? json(photo, { maxAge: 3600, browserMaxAge: 3600 }) : none();
  } catch (err) {
    return fail(err);
  }
}
