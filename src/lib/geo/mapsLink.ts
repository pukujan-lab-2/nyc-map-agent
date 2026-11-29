/**
 * Links that open a place's own page in Google Maps (#249, owner 2026-11-29:
 * Joju's card opened bare coordinates, "40.740780,-73.879222 · P4RC+886").
 * Google's Maps URLs search by text: the name and street address find the
 * place, and its place id, when we have Google's match, pins the exact one.
 * With no address, the name with "near" and the point keeps the search on
 * that block. A place with no name falls back to the point.
 */
interface MapsPlace {
  name: string | null;
  address?: string | null;
  lon: number;
  lat: number;
  /** Google's place id, from the ingest's match (core.place_toilet_google). */
  placeId?: string | null;
}

const point = (p: MapsPlace) => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;

/** Generic names a search would send to some other "Public restroom". */
const GENERIC = /^(public )?(restroom|toilet)s?$/i;

export function googleMapsLink(p: MapsPlace): string {
  const name = p.name?.trim() && !GENERIC.test(p.name.trim()) ? p.name.trim() : null;
  const query = name ? (p.address?.trim() ? `${name}, ${p.address.trim()}` : `${name} near ${point(p)}`) : point(p);
  const params = new URLSearchParams({ api: "1", query });
  if (p.placeId && name) params.set("query_place_id", p.placeId);
  return `https://www.google.com/maps/search/?${params.toString()}`;
}
