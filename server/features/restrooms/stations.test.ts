import { afterEach, describe, expect, it, vi } from "vitest";
import { resetStations, stationRestrooms, stationsFrom, toFeature } from "./stations";

// Rows as data.ny.gov had them for October 2026.
const rows = [
  { station_mrn: "611", station_name: "Times Sq-42 St/Port Authority Bus Terminal", lines: "1 2 3 7 A C E N Q R W S", borough: "MANHATTAN", latitude: "40.755746", longitude: "-73.9875808", month: "2026-10-01T00:00:00.000" },
  { station_mrn: "611", station_name: "Times Sq-42 St/Port Authority Bus Terminal", lines: "1 2 3 7 A C E N Q R W S", borough: "MANHATTAN", latitude: "40.755746", longitude: "-73.9875808", month: "2026-10-01T00:00:00.000" },
  { station_mrn: "226", station_name: "42 St-Bryant Pk/5 Av", lines: "7 B D F M", borough: "MANHATTAN", latitude: "40.7540215", longitude: "-73.983266", month: "2026-10-01T00:00:00.000" },
];

describe("restrooms inside subway stations", () => {
  afterEach(() => {
    resetStations();
    vi.unstubAllGlobals();
  });
  it("keeps one per station", () => {
    expect(stationsFrom(rows).map((s) => s.id)).toEqual(["mta:226", "mta:611"]);
  });
  it("is open by the MTA's rule, closed for cleaning at noon and after 7 PM", () => {
    const [, times] = stationsFrom(rows);
    const at = (iso: string) => toFeature(times, iso, new Date(iso)).properties.open.status;
    expect(at("2026-11-30T15:00:00Z")).toBe("open"); // 10 AM
    expect(at("2026-11-30T17:30:00Z")).toBe("closed"); // 12:30 PM
    expect(at("2026-12-01T04:15:00Z")).toBe("closed"); // 11:15 PM
    expect(toFeature(times, null, new Date()).properties).toMatchObject({ name: "Times Sq-42 St/Port Authority Bus Terminal station", source: "mta", fee: false });
  });
  it("reads the latest month once and keeps it", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([{ month: "2026-10-01T00:00:00.000" }])))
      .mockResolvedValueOnce(new Response(JSON.stringify(rows)));
    vi.stubGlobal("fetch", fetchMock);
    expect((await stationRestrooms(1_000)).stations).toHaveLength(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain("month%3D%272026-10-01T00%3A00%3A00.000%27");
    expect((await stationRestrooms(2_000)).stations).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
