import { describe, expect, it } from "vitest";
import { projectEyePoint, type StreetCameraView } from "./StreetRestroomPointer";

const baseView: StreetCameraView = {
  eyeLng: -73.8794,
  eyeLat: 40.7408,
  eyeAlt: 1.7,
  bearingDeg: 0,
  pitchDeg: 85,
  fovDeg: 36.87,
  width: 800,
  height: 600,
  padLeft: 0,
  padRight: 0,
  padTop: 0,
  padBottom: 0,
};

const M_LAT = 110_540;
const M_LON = 111_320 * Math.cos((baseView.eyeLat * Math.PI) / 180);

describe("projectEyePoint", () => {
  it("centers a target 16 m straight ahead and lifts it above mid-screen", () => {
    const pos = projectEyePoint(baseView, baseView.eyeLng, baseView.eyeLat + 16 / M_LAT, 4.2);
    expect(pos).not.toBeNull();
    expect(pos!.x).toBeCloseTo(400, 1);
    expect(pos!.y).toBeLessThan(300);
    expect(pos!.y).toBeGreaterThanOrEqual(76);
  });

  it("returns null for a target behind the camera", () => {
    const pos = projectEyePoint(baseView, baseView.eyeLng, baseView.eyeLat - 16 / M_LAT, 4.2);
    expect(pos).toBeNull();
  });

  it("projects a target east of the camera to the right of center", () => {
    const pos = projectEyePoint(baseView, baseView.eyeLng + 4 / M_LON, baseView.eyeLat + 16 / M_LAT, 4.2);
    expect(pos).not.toBeNull();
    expect(pos!.x).toBeGreaterThan(450);
  });

  it("clamps a very close overhead target below the street header", () => {
    const pos = projectEyePoint(baseView, baseView.eyeLng, baseView.eyeLat + 10 / M_LAT, 4.2);
    expect(pos).not.toBeNull();
    expect(pos!.y).toBe(76);
  });
});
