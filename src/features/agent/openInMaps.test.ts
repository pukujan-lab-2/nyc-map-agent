import { describe, expect, it } from "vitest";
import { appleMapsUrl, googleMapsUrl } from "./openInMaps";
import type { LngLatTuple } from "./schema";

// Elmhurst Hospital to Luna Park, as the planner gives them: [lng, lat].
const trip = { origin: { label: "your location", at: [-73.885, 40.7448] as LngLatTuple }, destination: { label: "Luna Park, Coney Island", at: [-73.9787, 40.5755] as LngLatTuple } };

describe("open the trip in another maps app", () => {
  it("sends Google Maps the same trip by transit, as lat,lng", () => {
    const u = new URL(googleMapsUrl(trip));
    expect(`${u.origin}${u.pathname}`).toBe("https://www.google.com/maps/dir/");
    expect(Object.fromEntries(u.searchParams)).toEqual({ api: "1", origin: "40.744800,-73.885000", destination: "40.575500,-73.978700", travelmode: "transit" });
    expect(googleMapsUrl(trip)).toBe("https://www.google.com/maps/dir/?api=1&origin=40.744800%2C-73.885000&destination=40.575500%2C-73.978700&travelmode=transit");
  });

  it("sends Apple Maps the same trip by transit", () => {
    expect(appleMapsUrl(trip)).toBe("https://maps.apple.com/?saddr=40.744800%2C-73.885000&daddr=40.575500%2C-73.978700&dirflg=r");
  });

  it("never sends a label such as \"your location\", which the other app would read as its own", () => {
    for (const u of [googleMapsUrl(trip), appleMapsUrl(trip)]) expect(decodeURIComponent(u)).not.toContain("your location");
  });
});
