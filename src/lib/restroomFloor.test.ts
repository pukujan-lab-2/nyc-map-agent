import { describe, expect, it } from "vitest";
import { floorLine, floorProp, floorStep, levelName, shouldAskFloor, type RestroomFloor } from "./restroomFloor";

const OUTLINE: Array<[number, number]> = [[-74.168, 40.579], [-74.162, 40.579], [-74.162, 40.584], [-74.168, 40.584], [-74.168, 40.579]];
const MALL: RestroomFloor = { level: 1, label: "Level 2", inside: "Staten Island Mall", near: "the food court", building: { id: "osm:way/246241924", name: "Staten Island Mall", levels: [0, 1], outline: OUTLINE, plan: true } };

describe("floorLine", () => {
  it("says the floor and the landmark", () => {
    expect(floorLine({ ...MALL, inside: null })).toBe("Level 2, near the food court");
    expect(floorLine({ level: 2, label: "Level 3", inside: "Macy's", near: null, building: null })).toBe("Inside Macy's, Level 3");
    expect(floorLine({ level: null, label: null, inside: "Queens Center", near: null, building: null })).toBe("Inside Queens Center");
  });
  it("says nothing when nothing is known, and never puts a store inside itself", () => {
    expect(floorLine(null)).toBeNull();
    expect(floorLine({ level: null, label: null, inside: null, near: null, building: null })).toBeNull();
    expect(floorLine({ level: null, label: null, inside: "Macy's", near: null, building: null }, { business: "Macy's" })).toBeNull();
  });
});

describe("floorStep", () => {
  it("says which floor to go to from the street entrance", () => {
    expect(floorStep(MALL)).toBe("Go up one level to Level 2");
    expect(floorStep({ ...MALL, level: 2, label: null })).toBe("Go up two levels to Level 3");
    expect(floorStep({ ...MALL, level: -1, label: null })).toBe("Go down one level to Lower level");
  });
  it("counts from the floor the rider said", () => {
    expect(floorStep(MALL, 1)).toBeNull();
    expect(floorStep({ ...MALL, level: 0, label: "Level 1" }, 1)).toBe("Go down one level to Level 1");
  });
  it("never guesses: no step without a known floor, or on the street floor", () => {
    expect(floorStep({ ...MALL, level: null })).toBeNull();
    expect(floorStep({ ...MALL, level: 0 })).toBeNull();
    expect(floorStep(null)).toBeNull();
  });
});

describe("shouldAskFloor", () => {
  it("asks only inside a building with more than one floor, for a restroom on a known floor", () => {
    expect(shouldAskFloor(MALL, { lon: -74.165, lat: 40.581 })).toBe(true);
    expect(shouldAskFloor(MALL, { lon: -74.17, lat: 40.581 })).toBe(false);
    expect(shouldAskFloor(MALL, null)).toBe(false);
    expect(shouldAskFloor({ ...MALL, level: null }, { lon: -74.165, lat: 40.581 })).toBe(false);
    expect(shouldAskFloor({ ...MALL, building: { ...MALL.building!, levels: [0] } }, { lon: -74.165, lat: 40.581 })).toBe(false);
    expect(shouldAskFloor({ ...MALL, building: null }, { lon: -74.165, lat: 40.581 })).toBe(false);
  });
});

describe("floorProp", () => {
  it("reads the object or its JSON text, and drops what is malformed", () => {
    expect(floorProp(JSON.stringify(MALL))).toEqual(MALL);
    expect(floorProp({ level: "1", label: 3 })).toEqual({ level: null, label: null, inside: null, near: null, building: null });
    expect(floorProp("not json")).toBeNull();
    // A plan needs the building's id to fetch it.
    expect(floorProp({ ...MALL, building: { ...MALL.building, id: null } })?.building?.plan).toBe(false);
    expect(floorProp(null)).toBeNull();
  });
});

describe("levelName", () => {
  it("names OpenStreetMap levels as US floors", () => {
    expect([0, 1, -1, -2].map(levelName)).toEqual(["Level 1", "Level 2", "Lower level", "Lower level 2"]);
  });
});
