import { describe, expect, it } from "vitest";
import { pickFacingImage } from "./mapillary";

// Joju, Broadway near Dongan Ave.
const store = { lon: -73.879222, lat: 40.7407803 };
const row = (id: string, dLon: number, dLat: number, angle: number | null, over: Record<string, unknown> = {}) => ({
  id,
  geometry: { type: "Point" as const, coordinates: [store.lon + dLon, store.lat + dLat] as [number, number] },
  compass_angle: angle,
  thumb_1024_url: `https://img/${id}`,
  is_pano: false,
  ...over,
});

describe("pickFacingImage", () => {
  it("picks a photo taken nearby by a camera pointed at the store", () => {
    // About 22 m south of the store, looking north.
    expect(pickFacingImage([row("a", 0, -0.0002, 2)], store)?.id).toBe("a");
  });
  it("never picks one pointed away, a panorama, one too far, or one with no direction", () => {
    expect(pickFacingImage([row("away", 0, -0.0002, 180)], store)).toBeNull();
    expect(pickFacingImage([row("pano", 0, -0.0002, 0, { is_pano: true })], store)).toBeNull();
    expect(pickFacingImage([row("far", 0, -0.0009, 0)], store)).toBeNull();
    expect(pickFacingImage([row("blind", 0, -0.0002, null)], store)).toBeNull();
  });
  it("prefers the nearer, squarer shot", () => {
    const pick = pickFacingImage([row("oblique", 0, -0.0003, 30), row("square", 0, -0.0002, 0)], store);
    expect(pick?.id).toBe("square");
  });
});
