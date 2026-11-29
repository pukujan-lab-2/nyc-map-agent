import { describe, expect, it } from "vitest";
import { floorOf, levelLabel, parseIndoor, singleLevel, type IndoorContext } from "./indoorFloor";

const box = (x0: number, y0: number, x1: number, y1: number): Array<[number, number]> => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];

/** A two-floor mall with a department store at one end and a food court upstairs. */
const MALL: IndoorContext = {
  buildings: [
    { id: "osm:way/1", name: "Staten Island Mall", floors: 2, rings: [box(-74.168, 40.579, -74.162, 40.584)] },
    { id: "osm:way/2", name: "Macy's", floors: 3, rings: [box(-74.1675, 40.5795, -74.1665, 40.5805)] },
  ],
  foodCourts: [{ lon: -74.1650, lat: 40.5820, level: 1 }],
};

describe("singleLevel", () => {
  it("reads one whole level only", () => {
    expect(singleLevel("1")).toBe(1);
    expect(singleLevel("-2")).toBe(-2);
    expect(singleLevel("0;1")).toBeNull();
    expect(singleLevel("1-2")).toBeNull();
    expect(singleLevel(undefined)).toBeNull();
  });
});

describe("levelLabel", () => {
  it("numbers floors as US malls do: OSM level 1 is Level 2", () => {
    expect(levelLabel(0, undefined)).toBe("Level 1");
    expect(levelLabel(1, undefined)).toBe("Level 2");
    expect(levelLabel(-1, undefined)).toBe("Lower level");
    expect(levelLabel(-2, undefined)).toBe("Lower level 2");
  });
  it("prefers the place's own floor name", () => {
    expect(levelLabel(1, "2F")).toBe("Level 2");
    expect(levelLabel(1, "2")).toBe("Level 2");
    expect(levelLabel(null, "Mezzanine")).toBe("Mezzanine");
    expect(levelLabel(null, "M")).toBe("Level M");
  });
  it("is null when the level is unknown", () => {
    expect(levelLabel(null, undefined)).toBeNull();
  });
});

describe("floorOf", () => {
  it("says the floor, the food court on that floor, and the building's floors and outline", () => {
    const f = floorOf({ lon: -74.1652, lat: 40.5821 }, { amenity: "toilets", level: "1", "level:ref": "2F" }, MALL)!;
    expect(f).toMatchObject({ level: 1, label: "Level 2", inside: "Staten Island Mall", near: "the food court" });
    expect(f.building?.levels).toEqual([0, 1]);
    expect(f.building?.outline.length).toBeGreaterThanOrEqual(4);
  });
  it("names the smallest building around it: Inside Macy's, Level 3", () => {
    expect(floorOf({ lon: -74.167, lat: 40.58 }, { level: "2" }, MALL)).toMatchObject({ inside: "Macy's", label: "Level 3", near: null });
  });
  it("never puts a department store inside itself", () => {
    expect(floorOf({ lon: -74.167, lat: 40.58, selfId: "osm:way/2" }, { shop: "department_store" }, MALL)).toMatchObject({ inside: "Staten Island Mall", label: null, level: null });
  });
  it("keeps an unknown floor unknown, and says nothing about a lone ground floor", () => {
    expect(floorOf({ lon: -73.98, lat: 40.75 }, { level: "0" }, MALL)).toBeNull();
    expect(floorOf({ lon: -73.98, lat: 40.75 }, {}, MALL)).toBeNull();
    expect(floorOf({ lon: -73.98, lat: 40.75 }, { level: "0;1" }, MALL)).toBeNull();
    expect(floorOf({ lon: -73.98, lat: 40.75 }, { level: "2" }, MALL)).toMatchObject({ label: "Level 3", inside: null, building: null });
  });
  it("is not near a food court on another floor", () => {
    expect(floorOf({ lon: -74.1652, lat: 40.5821 }, { level: "0" }, MALL)?.near).toBeNull();
  });
});

describe("parseIndoor", () => {
  it("reads ways, joins a relation's outer ways into one ring, and keeps food courts", () => {
    const ctx = parseIndoor({
      elements: [
        { type: "way", id: 1, tags: { shop: "mall", name: "A", "building:levels": "2" }, geometry: box(0, 0, 1, 1).map(([lon, lat]) => ({ lon, lat })) },
        {
          type: "relation", id: 9, tags: { shop: "mall", name: "B" },
          members: [
            { type: "way", role: "outer", geometry: [{ lon: 0, lat: 0 }, { lon: 1, lat: 0 }, { lon: 1, lat: 1 }] },
            { type: "way", role: "outer", geometry: [{ lon: 0, lat: 0 }, { lon: 0, lat: 1 }, { lon: 1, lat: 1 }] },
            { type: "way", role: "inner", geometry: [{ lon: 0.4, lat: 0.4 }, { lon: 0.6, lat: 0.4 }, { lon: 0.4, lat: 0.4 }] },
          ],
        },
        { type: "node", id: 5, lat: 0.5, lon: 0.5, tags: { amenity: "food_court", level: "1" } },
      ],
    });
    expect(ctx.buildings.map((b) => [b.id, b.name, b.floors, b.rings.length])).toEqual([["osm:way/1", "A", 2, 1], ["osm:relation/9", "B", null, 1]]);
    expect(ctx.buildings[1].rings[0]).toHaveLength(5);
    expect(ctx.foodCourts).toEqual([{ lon: 0.5, lat: 0.5, level: 1 }]);
  });
});
