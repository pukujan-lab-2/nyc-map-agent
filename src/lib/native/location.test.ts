import { describe, expect, it } from "vitest";
import { toPosition, toPositionError } from "./location";

describe("native location as the browser's (phone app, #342)", () => {
  it("maps a native fix onto GeolocationPosition, keeping course and speed", () => {
    const p = toPosition({ latitude: 40.74, longitude: -73.88, accuracy: 6, altitude: 20, altitudeAccuracy: 3, simulated: false, bearing: 91, speed: 1.4, time: 1_700_000_000_000 });
    expect(p.coords.latitude).toBe(40.74);
    expect(p.coords.longitude).toBe(-73.88);
    expect(p.coords.accuracy).toBe(6);
    expect(p.coords.heading).toBe(91);
    expect(p.coords.speed).toBe(1.4);
    expect(p.timestamp).toBe(1_700_000_000_000);
  });
  it("reports a refused permission the way RouteGuide checks for it", () => {
    const e = toPositionError({ name: "Error", message: "no", code: "NOT_AUTHORIZED" });
    expect(e.code).toBe(e.PERMISSION_DENIED);
    expect(toPositionError({ name: "Error", message: "lost" }).code).toBe(e.POSITION_UNAVAILABLE);
  });
});
