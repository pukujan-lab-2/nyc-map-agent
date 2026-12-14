import { describe, expect, it } from "vitest";
import { buildStopSignGrid, matchRouteStopSigns, normStreet, nyStatePlaneToWgs84 } from "./stopSigns";

describe("stopSigns", () => {
  it("converts NYC EPSG:2263 state-plane feet into accurate WGS84 coordinates", () => {
    const bk = nyStatePlaneToWgs84(993832, 174891);
    expect(bk).not.toBeNull();
    expect(bk![0]).toBeCloseTo(-73.9655, 3);
    expect(bk![1]).toBeCloseTo(40.6467, 3);

    const si = nyStatePlaneToWgs84(944275, 143026);
    expect(si).not.toBeNull();
    expect(si![0]).toBeCloseTo(-74.1439, 3);
    expect(si![1]).toBeCloseTo(40.5592, 3);

    expect(nyStatePlaneToWgs84(0, 0)).toBeNull();
  });

  it("normalizes ordinal numbers and NYC street suffixes", () => {
    expect(normStreet("212TH STREET")).toBe("212 ST");
    expect(normStreet("MARLBOROUGH ROAD")).toBe("MARLBOROUGH RD");
    expect(normStreet("3RD AVENUE")).toBe("3 AV");
    expect(normStreet("QUEENS BOULEVARD")).toBe("QUEENS BLVD");
  });

  it("matches only stop signs facing the bus's own street, deduplicated and clear of bus stops", () => {
    const grid = buildStopSignGrid([
      { lon: -73.965, lat: 40.647, street: normStreet("ALBEMARLE ROAD") },
      // Duplicate sign at same corner 10 m away
      { lon: -73.96508, lat: 40.64703, street: normStreet("ALBEMARLE ROAD") },
      // Cross-street stop sign facing East 16 St (bus on Albemarle Rd does NOT stop for this!)
      { lon: -73.964, lat: 40.647, street: normStreet("EAST 16 STREET") },
      // Stop sign sitting right inside a bus stop (10 m away -> skipped so no double dwell)
      { lon: -73.963, lat: 40.64705, street: normStreet("ALBEMARLE ROAD") },
    ]);
    const lines: Array<Array<[number, number]>> = [
      [
        [-73.966, 40.647],
        [-73.965, 40.647],
        [-73.964, 40.647],
        [-73.963, 40.647],
      ],
    ];
    const streets = [["ALBEMARLE RD", "ALBEMARLE RD", "ALBEMARLE RD", "ALBEMARLE RD"]];
    const stops = [{ lon: -73.963, lat: 40.647 }];
    const matched = matchRouteStopSigns(lines, streets, grid, stops);
    expect(matched).toHaveLength(1);
    expect(matched[0][0]).toBeCloseTo(-73.965, 5);
  });
});
