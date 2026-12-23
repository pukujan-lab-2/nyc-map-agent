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
  it("centers a target 22 m straight ahead and lifts it above mid-screen", () => {
    const pos = projectEyePoint(baseView, baseView.eyeLng, baseView.eyeLat + 22 / M_LAT, 3.8);
    expect(pos).not.toBeNull();
    expect(pos!.x).toBeCloseTo(400, 1);
    expect(pos!.y).toBeLessThan(300);
    expect(pos!.y).toBeGreaterThanOrEqual(122);
  });

  it("returns null for a target behind the camera", () => {
    const pos = projectEyePoint(baseView, baseView.eyeLng, baseView.eyeLat - 16 / M_LAT, 3.8);
    expect(pos).toBeNull();
  });

  it("projects a target east of the camera to the right of center", () => {
    const pos = projectEyePoint(baseView, baseView.eyeLng + 4 / M_LON, baseView.eyeLat + 22 / M_LAT, 3.8);
    expect(pos).not.toBeNull();
    expect(pos!.x).toBeGreaterThan(450);
  });

  it("clamps a very close overhead target cleanly below the street header", () => {
    const pos = projectEyePoint(baseView, baseView.eyeLng, baseView.eyeLat + 6 / M_LAT, 3.8);
    expect(pos).not.toBeNull();
    expect(pos!.y).toBe(122);
  });

  it("stays visible between header and bottom card on a 390x650 phone at 22 m and 12 m", () => {
    const phoneView: StreetCameraView = {
      ...baseView,
      width: 390,
      height: 650,
      padBottom: 240,
      pitchDeg: 92,
    };
    for (const distM of [22, 12]) {
      const pos = projectEyePoint(phoneView, phoneView.eyeLng, phoneView.eyeLat + distM / M_LAT, 3.8);
      expect(pos).not.toBeNull();
      expect(pos!.y).toBeGreaterThanOrEqual(122);
      expect(pos!.y).toBeLessThanOrEqual(394);
    }
  });
});
