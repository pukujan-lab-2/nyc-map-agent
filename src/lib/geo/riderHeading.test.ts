import { describe, expect, it } from "vitest";
import { pickRiderHeading } from "./riderHeading";

describe("which way the rider faces", () => {
  it("takes the compass first", () => {
    expect(pickRiderHeading({ heading: 120, source: "compass" }, 30)).toEqual({ heading: 120, from: "compass" });
  });

  it("takes the way they walk when there is no compass reading", () => {
    expect(pickRiderHeading({ heading: 200, source: "movement" }, 30)).toEqual({ heading: 200, from: "movement" });
  });

  it("takes a subway stair's way up when coming out of a station", () => {
    expect(pickRiderHeading({ heading: 45, source: "stair" }, 30)).toEqual({ heading: 45, from: "stair" });
  });

  it("falls back to the route's direction on a walk", () => {
    expect(pickRiderHeading({ heading: null, source: "none" }, 30)).toEqual({ heading: 30, from: "route" });
  });

  it("has no heading off a walk with no compass and no movement", () => {
    expect(pickRiderHeading({ heading: null, source: "none" }, null)).toEqual({ heading: null, from: "none" });
  });
});
