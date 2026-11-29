import { describe, expect, it } from "vitest";
import { defaultRestroom } from "./defaultRestroom";

const now = new Date("2026-11-29T18:00:00Z"); // Sunday 1 PM in New York
const OPEN = { status: "open", until: "2026-11-30T02:00:00Z", opensAt: null, reason: null };
const UNKNOWN = { status: "unknown", until: null, opensAt: null, reason: "missing" };
const pt = (name: string, lon: number, lat: number, open: unknown): GeoJSON.Feature => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { id: name, name, open } });

// Elmhurst, 2026-11-29: at Joju the chip said "320 m" and pointed to a park.
const JOJU = pt("Joju", -73.879222, 40.7407803, OPEN);
const PARKS = [pt("Moore Homestead Playground", -73.8824, 40.74234, OPEN), pt("Elmhurst Library, QPL", -73.876823, 40.738563, OPEN)];

describe("defaultRestroom", () => {
  it("standing at Joju, points to Joju, not a park restroom 320 m away", () => {
    const pick = defaultRestroom(PARKS, [JOJU], [-73.87925, 40.74072], now);
    expect(pick?.name).toBe("Joju");
    expect(pick?.business).toBe(true);
    expect(pick?.metres).toBeLessThan(15);
  });
  it("prefers the closest open one over a closer one not known to be open", () => {
    const shut = pt("Joju", -73.879222, 40.7407803, UNKNOWN);
    expect(defaultRestroom(PARKS, [shut], [-73.87925, 40.74072], now)?.name).toBe("Elmhurst Library, QPL");
  });
  it("with none known to be open, the closest", () => {
    const closed = [pt("A", -73.8792, 40.7408, UNKNOWN), pt("B", -73.8824, 40.74234, UNKNOWN)];
    expect(defaultRestroom(closed, [], [-73.87925, 40.74072], now)?.name).toBe("A");
  });
  it("an open place whose closing time has passed is not open", () => {
    const past = pt("Joju", -73.879222, 40.7407803, { ...OPEN, until: "2026-11-29T17:00:00Z" });
    expect(defaultRestroom(PARKS, [past], [-73.87925, 40.74072], now)?.name).toBe("Elmhurst Library, QPL");
  });
  it("nothing within a 25-minute walk is nothing", () => {
    expect(defaultRestroom([pt("Far", -73.99, 40.75, OPEN)], [], [-73.87925, 40.74072], now)).toBeNull();
  });
});
