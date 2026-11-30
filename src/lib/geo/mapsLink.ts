/**
 * Links that open a place's own page in Google Maps (#249). Joju's card first
 * opened bare coordinates, then "Joju near 40.740780,-73.879222", which Google
 * read as a search for every JoJu and routed to one in Manhattan (owner,
 * 2026-11-29). In order: Google's place id when the ingest matched the place,
 * which pins the exact one; else its street address, the name and address in
 * the query; else a search for the name centred on its door at street zoom.
 */
interface MapsPlace {
  name: string | null;
  address?: string | null;
  lon: number;
  lat: number;
  /** Google's place id, from the ingest's match (core.place_toilet_google). */
  placeId?: string | null;
}

const r6 = (v: number) => v.toFixed(6);

/** Generic names a search would send to some other "Public restroom". */
const GENERIC = /^(public )?(restroom|toilet)s?$/i;

export function googleMapsLink(p: MapsPlace): string {
  const name = p.name?.trim() && !GENERIC.test(p.name.trim()) ? p.name.trim() : null;
  const address = p.address?.trim() || null;
  const search = (query: string, placeId?: string | null) => {
    const params = new URLSearchParams({ api: "1", query });
    if (placeId) params.set("query_place_id", placeId);
    return `https://www.google.com/maps/search/?${params.toString()}`;
  };
  if (p.placeId) return search([name, address].filter(Boolean).join(", ") || `${r6(p.lat)},${r6(p.lon)}`, p.placeId);
  if (name && address) return search(`${name}, ${address}`);
  if (name) return `https://www.google.com/maps/search/${encodeURIComponent(name)}/@${r6(p.lat)},${r6(p.lon)},19z`;
  return search(address ?? `${r6(p.lat)},${r6(p.lon)}`);
}
