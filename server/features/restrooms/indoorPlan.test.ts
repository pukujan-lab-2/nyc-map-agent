import { describe, expect, it } from "vitest";
import { planResponse, savePlans } from "./indoorPlan";

const plan = {
  building: { id: "osm:way/246241924", name: null },
  levels: [0, 1],
  features: [{ kind: "room" as const, level: 1, name: "Restrooms", toilets: true, ring: [[0, 0], [1, 0], [1, 1], [0, 0]] as Array<[number, number]> }],
};

describe("indoor plan route", () => {
  it("serves each room as a polygon with its floor", () => {
    const r = planResponse(plan, "2026-11-28T09:20:00.000Z");
    expect(r).toMatchObject({ type: "FeatureCollection", levels: [0, 1], fetchedAt: "2026-11-28T09:20:00.000Z" });
    expect(r.features[0]).toEqual({ type: "Feature", geometry: { type: "Polygon", coordinates: [plan.features[0].ring] }, properties: { kind: "room", level: 1, name: "Restrooms", toilets: true } });
  });
  it("replaces every plan, and keeps the old ones when Overpass gave none", async () => {
    const sql: string[] = [];
    await savePlans([plan], (q) => {
      sql.push(q.split(" ")[0]);
      return Promise.resolve();
    });
    expect(sql).toEqual(["DELETE", "INSERT"]);
    await expect(savePlans([], () => Promise.resolve())).rejects.toThrow(/keeping the previous/);
  });
});
