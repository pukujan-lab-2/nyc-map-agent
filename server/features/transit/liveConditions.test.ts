import { describe, expect, it } from "vitest";
import { conditionKey, isWetWeather } from "./liveConditions";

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
});
