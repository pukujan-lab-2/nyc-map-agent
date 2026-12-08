/**
 * Public Google Maps and Apple Maps directions URLs shared by trip answers and live walking guidance (#380).
 * Coordinates go as "lat,lng" so labels like "your location" are never misinterpreted by external map apps.
 */
type LngLatPair = readonly [number, number];
type Endpoints = { origin: { at: LngLatPair }; destination: { at: LngLatPair } };

const point = ([lng, lat]: LngLatPair) => `${lat.toFixed(6)},${lng.toFixed(6)}`;

/** Google Maps transit directions URL. */
export function googleMapsUrl(trip: Endpoints): string {
  const q = new URLSearchParams({ api: "1", origin: point(trip.origin.at), destination: point(trip.destination.at), travelmode: "transit" });
  return `https://www.google.com/maps/dir/?${q.toString()}`;
}

/** Apple Maps transit directions URL. */
export function appleMapsUrl(trip: Endpoints): string {
  const q = new URLSearchParams({ saddr: point(trip.origin.at), daddr: point(trip.destination.at), dirflg: "r" });
  return `https://maps.apple.com/?${q.toString()}`;
}

/** Walking directions URL for live GPS fallback (Google Maps walking mode, or Apple Maps on iOS). */
export function walkingMapsUrl(
  from: { lon: number; lat: number } | null,
  to: { lon: number; lat: number },
  useApple = typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent),
): string {
  const daddr = point([to.lon, to.lat]);
  if (useApple) {
    const q = new URLSearchParams({ ...(from ? { saddr: point([from.lon, from.lat]) } : {}), daddr, dirflg: "w" });
    return `https://maps.apple.com/?${q.toString()}`;
  }
  const q = new URLSearchParams({ api: "1", ...(from ? { origin: point([from.lon, from.lat]) } : {}), destination: daddr, travelmode: "walking" });
  return `https://www.google.com/maps/dir/?${q.toString()}`;
}
