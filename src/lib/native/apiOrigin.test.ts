import { describe, expect, it } from "vitest";
import { rewriteApi } from "./apiOrigin";

const LIVE = "https://nyc.design-bakery.com";

describe("rewriteApi (phone app, #342)", () => {
  it("sends relative and same-origin /api/ requests to the live server", () => {
    expect(rewriteApi("/api/v1/agent", "capacitor://localhost", LIVE)).toBe(`${LIVE}/api/v1/agent`);
    expect(rewriteApi("capacitor://localhost/api/city-tiles", "capacitor://localhost", LIVE)).toBe(`${LIVE}/api/city-tiles`);
    expect(rewriteApi("https://localhost/api/transit?x=1", "https://localhost", LIVE)).toBe(`${LIVE}/api/transit?x=1`);
  });
  it("leaves the app's own files and other sites alone", () => {
    expect(rewriteApi("/transit/subway.json", "capacitor://localhost", LIVE)).toBeNull();
    expect(rewriteApi("https://tiles.example.org/api/x", "capacitor://localhost", LIVE)).toBeNull();
    expect(rewriteApi("/apiary", "capacitor://localhost", LIVE)).toBeNull();
  });
  it("does nothing on the website, where no base is set or the base is the page itself", () => {
    expect(rewriteApi("/api/v1/agent", "https://nyc.design-bakery.com", "")).toBeNull();
    expect(rewriteApi("/api/v1/agent", LIVE, LIVE)).toBeNull();
  });
});
