import { z } from "@hono/zod-openapi";
import { FloorSchema } from "../../lib/indoorFloor";
import { OpenStateSchema } from "../../lib/openStateSchema";

/**
 * Shapes for "shops & cafés with toilets": the Overpass element we read, the
 * normalised place stored in core.place_toilets, and the /api/v1/place-toilets
 * response. The Overpass payload is parsed with zod at ingest.
 */
export const OverpassElement = z.object({
  type: z.enum(["node", "way", "relation"]),
  id: z.number(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  center: z.object({ lat: z.number(), lon: z.number() }).optional(),
  tags: z.record(z.string(), z.string()).default({}),
});
export type OverpassElement = z.infer<typeof OverpassElement>;
export const OverpassResponse = z.object({ elements: z.array(OverpassElement) });

export const ToiletAccess = z.enum(["anyone", "customers"]);
export type ToiletAccess = z.infer<typeof ToiletAccess>;

export const PlaceToilet = z
  .object({
    id: z.string().openapi({ example: "osm:node/123" }),
    name: z.string(),
    kind: z.string().openapi({ description: "OSM amenity (restaurant, cafe, fast_food, bar, pub) or 'shop'" }),
    access: ToiletAccess.openapi({ description: "anyone = toilets:access yes|permissive|public; customers = customers or untagged" }),
    accessTagged: z.boolean().openapi({ description: "false when OSM has no toilets:access tag" }),
    wheelchair: z.boolean().nullable(),
    changingTable: z.boolean().nullable(),
    fee: z.boolean().nullable(),
    source: z.literal("openstreetmap"),
    url: z.string(),
    openingHours: z.string().nullable().openapi({ description: "OSM opening_hours, as tagged" }),
    phone: z.string().nullable(),
    website: z.string().nullable(),
    address: z.string().nullable().openapi({ example: "120 Fulton St" }),
    brandWikidata: z.string().nullable().openapi({ description: "brand:wikidata; the storefront logo comes from /api/v1/storefronts/logo?qid=" }),
    checkDate: z.string().nullable().openapi({ description: "OSM check_date:opening_hours or check_date: when a mapper last confirmed it" }),
    fetchedAt: z.string().nullable().openapi({ description: "When we last fetched it from OpenStreetMap (ISO)" }),
    hoursSource: z.enum(["openstreetmap", "google"]).nullable().openapi({ description: "Whose hours `open` was worked out from; null when neither has any" }),
    google: z
      .object({
        placeId: z.string().nullable(),
        hours: z.string().nullable().openapi({ description: "Google's own weekday lines (\"Monday: 10:00 AM – 9:30 PM\"), one per line" }),
        fetchedAt: z.string().openapi({ description: "When we asked Google (ISO); open now is hidden once this is over 7 days old" }),
      })
      .nullable()
      .openapi({ description: "Google Places hours, kept apart from OpenStreetMap's; null when Google was not asked or matched nothing" }),
    floor: FloorSchema.nullable().openapi({ description: "Its floor and what it is inside or near (OpenStreetMap, or Google's located-in); null when unknown" }),
    open: OpenStateSchema,
  })
  .openapi("PlaceToilet");
export type PlaceToilet = z.infer<typeof PlaceToilet>;

/** A place as the nightly ingest stores it: everything but what is worked out at request time. */
export interface StoredPlaceToilet extends Omit<PlaceToilet, "fetchedAt" | "open" | "hoursSource" | "google" | "floor"> {
  floor?: PlaceToilet["floor"];
  lon: number;
  lat: number;
}

export const PlaceToiletsResponse = z
  .object({
    type: z.literal("FeatureCollection"),
    features: z.array(
      z.object({
        type: z.literal("Feature"),
        id: z.string(),
        geometry: z.object({ type: z.literal("Point"), coordinates: z.tuple([z.number(), z.number()]) }),
        properties: PlaceToilet,
      }),
    ),
  })
  .openapi("PlaceToiletsResponse");
export type PlaceToiletsResponse = z.infer<typeof PlaceToiletsResponse>;

/** A place from the shared Google Maps scrape (server/features/place-toilets/shared.ts) that we do not already have. */
export const SharedPlace = z
  .object({
    id: z.string().openapi({ example: "shared:jollibee|1500 broadway street, times sq" }),
    name: z.string(),
    kind: z.string().openapi({ description: "cafe, fast_food, bar, restaurant or shop, from Google's category" }),
    category: z.string().nullable().openapi({ description: "Google's category, as listed (\"Fast food restaurant\")" }),
    access: z.literal("customers"),
    restroom: z.enum(["confirmed", "likely"]).openapi({ description: "confirmed: Google lists a restroom; likely: only the kind of place suggests one" }),
    source: z.literal("shared"),
    address: z.string().nullable(),
    openingHours: z.string().nullable().openapi({ description: "Google's weekday hours as opening_hours; null until the scrape has read them" }),
    checkedAt: z.string().nullable().openapi({ description: "When the scrape last read the place's details (ISO); open now is hidden once this is over 7 days old" }),
    open: OpenStateSchema.optional().openapi({ description: "Left out when there are no hours" }),
  })
  .openapi("SharedPlace");
export type SharedPlace = z.infer<typeof SharedPlace>;

export const SharedPlacesResponse = z
  .object({
    type: z.literal("FeatureCollection"),
    features: z.array(
      z.object({
        type: z.literal("Feature"),
        id: z.string(),
        geometry: z.object({ type: z.literal("Point"), coordinates: z.tuple([z.number(), z.number()]) }),
        properties: SharedPlace,
      }),
    ),
  })
  .openapi("SharedPlacesResponse");
export type SharedPlacesResponse = z.infer<typeof SharedPlacesResponse>;
