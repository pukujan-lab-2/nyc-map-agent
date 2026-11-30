import type { LngLatTuple, TripCore } from "./schema";

/**
 * The same trip in Google Maps or Apple Maps, by transit (owner, 2026-11-29), through their public
 * directions URLs. Points go as "lat,lng": the planner's labels can be "your location", which the other
 * app would read as its own idea of where you are. Neither URL scheme documents a departure or arrival
 * time, so the other app plans for now.
 */
const point = ([lng, lat]: LngLatTuple) => `${lat.toFixed(6)},${lng.toFixed(6)}`;

/** Google Maps URLs, api=1: https://developers.google.com/maps/documentation/urls/get-started#directions-action */
export function googleMapsUrl(trip: Pick<TripCore, "origin" | "destination">): string {
  const q = new URLSearchParams({ api: "1", origin: point(trip.origin.at), destination: point(trip.destination.at), travelmode: "transit" });
  return `https://www.google.com/maps/dir/?${q.toString()}`;
}

/** Apple Maps links: saddr, daddr, and dirflg=r for transit. */
export function appleMapsUrl(trip: Pick<TripCore, "origin" | "destination">): string {
  const q = new URLSearchParams({ saddr: point(trip.origin.at), daddr: point(trip.destination.at), dirflg: "r" });
  return `https://maps.apple.com/?${q.toString()}`;
}
