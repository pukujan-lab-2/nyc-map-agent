import { api } from "@/lib/api/client";
import { stateAt, type OpenState } from "@/lib/openHours";

/**
 * The restroom the street-view mini map's chip points to outside a walk (#249,
 * owner's rule of 2026-11-27): the closest open one, public or business, the
 * same default the restroom pick makes; when none nearby is known to be open,
 * the closest. Straight-line, like the chip's own distance.
 */
export interface DefaultRestroom {
  business: boolean;
  feature: GeoJSON.Feature;
  name: string;
  lon: number;
  lat: number;
  open: OpenState;
  metres: number;
}

/** Further than this is not "nearby" for the chip (about a 25-minute walk). */
const NEAR_M = 1600;

const metresBetween = (a: [number, number], b: [number, number]) => {
  const k = Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180));
  return Math.hypot((a[0] - b[0]) * k * 111_320, (a[1] - b[1]) * 110_540);
};

export function defaultRestroom(publicList: GeoJSON.Feature[], businessList: GeoJSON.Feature[], here: [number, number], now = new Date()): DefaultRestroom | null {
  let open: DefaultRestroom | null = null;
  let any: DefaultRestroom | null = null;
  for (const [list, business] of [[publicList, false], [businessList, true]] as const) {
    for (const f of list) {
      if (f.geometry?.type !== "Point") continue;
      const [lon, lat] = f.geometry.coordinates as [number, number];
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      const metres = metresBetween(here, [lon, lat]);
      if (metres > NEAR_M) continue;
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const state = stateAt(p.open as OpenState | undefined, now);
      const c: DefaultRestroom = { business, feature: f, name: typeof p.name === "string" && p.name ? p.name : business ? "Restroom" : "Public restroom", lon, lat, open: state, metres };
      if (!any || metres < any.metres) any = c;
      if (state.status === "open" && (!open || metres < open.metres)) open = c;
    }
  }
  return open ?? any;
}

let businesses: { at: number; list: Promise<GeoJSON.Feature[]> } | null = null;
/** Businesses with a restroom (/api/v1/place-toilets), fetched again after five minutes so open now stays current. */
export function loadBusinessRestrooms(): Promise<GeoJSON.Feature[]> {
  if (!businesses || Date.now() - businesses.at > 300_000) {
    businesses = {
      at: Date.now(),
      list: api
        .GET("/api/v1/place-toilets")
        .then(({ data }) => (data?.features as GeoJSON.Feature[] | undefined) ?? [])
        .catch(() => []),
    };
  }
  return businesses.list;
}
