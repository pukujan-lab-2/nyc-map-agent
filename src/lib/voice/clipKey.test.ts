import { describe, expect, it } from "vitest";
import { spokenText } from "./clipKey";

describe("spokenText", () => {
  it("normalizes abbreviations, numeric ranges, Select Bus routes, and line slashes for TTS", () => {
    expect(spokenText("8 St-NYU")).toBe("8 Street-NYU");
    expect(spokenText("Trains are running 10-15 minutes late.")).toBe("Trains are running 10 to 15 minutes late.");
    expect(spokenText("Take the M15-SBS or Q70-SBS.")).toBe("Take the M15 Select Bus or Q70 Select Bus.");
    expect(spokenText("Downtown A/D trains run local.")).toBe("Downtown A and D trains run local.");
    expect(spokenText("5 Av/53 St")).toBe("5 Avenue/53 Street");
  });
});
