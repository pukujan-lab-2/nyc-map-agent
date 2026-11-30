import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import type { LngLat } from "@/lib/api/routing";

/** NYC Planning GeoSearch (Pelias) — keyless, CORS-enabled, NYC addresses only. */
const GEOSEARCH_URL = "https://geosearch.planninglabs.nyc/v2/autocomplete";

export interface AddressHit extends LngLat {
  id: string;
  label: string;
}

const schema = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
      properties: z.object({ id: z.string().optional(), gid: z.string().optional(), label: z.string() }),
    }),
  ),
});

export async function fetchAddressSuggestions(text: string, signal?: AbortSignal): Promise<AddressHit[]> {
  const response = await fetch(`${GEOSEARCH_URL}?${new URLSearchParams({ text }).toString()}`, { signal });
  if (!response.ok) throw new Error(`Address search returned ${response.status}.`);
  const parsed = schema.safeParse(await response.json());
  if (!parsed.success) return [];
  const seen = new Set<string>();
  return parsed.data.features.flatMap((f) => {
    const [lon, lat] = f.geometry.coordinates;
    const key = `${lon},${lat}`;
    if (seen.has(key)) return []; // GeoSearch returns aliases (B'WAY) at the same point
    seen.add(key);
    return [{ id: f.properties.gid ?? f.properties.id ?? key, label: f.properties.label.replace(/, USA$/, ""), lon, lat }];
  });
}

export function useAddressSuggestions(text: string) {
  const q = text.trim();
  return useQuery({
    queryKey: ["geosearch", q],
    enabled: q.length >= 3,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => fetchAddressSuggestions(q, signal),
  });
}

/** NYC Planning GeoSearch's reverse lookup: the address at a point. */
const REVERSE_URL = "https://geosearch.planninglabs.nyc/v2/reverse";
/** An address further than this from the point is the building next door or across the street. */
const REVERSE_NEAR_KM = 0.03;

const reverseSchema = z.object({
  features: z.array(
    z.object({
      properties: z.object({
        housenumber: z.string().optional(),
        street: z.string().optional(),
        postalcode: z.string().optional(),
        borough: z.string().optional(),
        neighbourhood: z.string().optional(),
        distance: z.number().optional(),
      }),
    }),
  ),
});

const title = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());
const TOWN: Record<string, string> = { Manhattan: "New York", Brooklyn: "Brooklyn", Bronx: "Bronx", "Staten Island": "Staten Island" };

/**
 * One reverse result as people write the address: "83-25 Broadway, Elmhurst, NY 11373".
 * Queens house numbers carry their hyphen (GeoSearch gives "8325"); Queens addresses
 * use the neighbourhood, the other boroughs their own name ("New York" for Manhattan).
 */
export function formatReverseAddress(p: z.infer<typeof reverseSchema>["features"][number]["properties"]): string | null {
  if (!p.housenumber || !p.street) return null;
  const queens = p.borough === "Queens";
  const number = queens && /^\d{3,}$/.test(p.housenumber) ? `${p.housenumber.slice(0, -2)}-${p.housenumber.slice(-2)}` : p.housenumber;
  const town = queens ? (p.neighbourhood ?? "Queens") : (TOWN[p.borough ?? ""] ?? p.borough ?? "");
  return [`${number} ${title(p.street)}`, town, `NY${p.postalcode ? ` ${p.postalcode}` : ""}`].filter(Boolean).join(", ");
}

/** The street address at a point, when one is within 30 m of it; null otherwise. Keyless; the point is all it sends. */
export async function reverseAddress(lon: number, lat: number, signal?: AbortSignal): Promise<string | null> {
  const params = new URLSearchParams({ "point.lat": lat.toFixed(6), "point.lon": lon.toFixed(6), size: "1" });
  const response = await fetch(`${REVERSE_URL}?${params.toString()}`, { signal });
  if (!response.ok) return null;
  const parsed = reverseSchema.safeParse(await response.json());
  const p = parsed.success ? parsed.data.features[0]?.properties : undefined;
  if (!p || (p.distance ?? 0) > REVERSE_NEAR_KM) return null;
  return formatReverseAddress(p);
}
