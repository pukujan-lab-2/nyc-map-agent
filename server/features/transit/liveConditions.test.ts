import { describe, expect, it } from "vitest";
import {
  boroughForBusRoute,
  boroughForCoord,
  boroughForNwsZone,
  boroughForSubwayRoute,
  conditionKey,
  isWetWeather,
} from "./liveConditions";

describe("live transit conditions helper", () => {
  it("maps dry/wet and alert flags to the four canonical condition keys", () => {
    expect(conditionKey(false, false)).toBe("normal");
    expect(conditionKey(true, false)).toBe("wet");
    expect(conditionKey(false, true)).toBe("alert");
    expect(conditionKey(true, true)).toBe("wet_alert");
  });

  it("identifies rain, snow, and measurable precipitation as wet weather", () => {
    expect(isWetWeather(0, 0)).toBe(false);
    expect(isWetWeather(2, 0.1)).toBe(false);
    expect(isWetWeather(61, 0)).toBe(true);
    expect(isWetWeather(73, 0)).toBe(true);
    expect(isWetWeather(1, 0.5)).toBe(true);
  });

  it("maps NYC coordinates, bus routes, single-borough subways, and NWS zones to boroughs", () => {
    expect(boroughForCoord(40.7831, -73.9712)).toBe("MN");
    expect(boroughForCoord(40.6858, -73.9817)).toBe("BK");
    expect(boroughForCoord(40.7282, -73.7949)).toBe("QN");
    expect(boroughForCoord(40.8448, -73.8648)).toBe("BX");
    expect(boroughForCoord(40.5795, -74.1502)).toBe("SI");

    expect(boroughForBusRoute("M15+")).toBe("MN");
    expect(boroughForBusRoute("B44")).toBe("BK");
    expect(boroughForBusRoute("BM2")).toBe("BK");
    expect(boroughForBusRoute("Q58")).toBe("QN");
    expect(boroughForBusRoute("BX12")).toBe("BX");
    expect(boroughForBusRoute("SIM1C")).toBe("SI");

    expect(boroughForSubwayRoute("SI")).toBe("SI");
    expect(boroughForSubwayRoute("H")).toBe("QN");
    expect(boroughForSubwayRoute("A")).toBeNull();

    expect(boroughForNwsZone("NYZ075")).toBe("BK");
    expect(boroughForNwsZone("NYZ176")).toBe("QN");
  });
});
