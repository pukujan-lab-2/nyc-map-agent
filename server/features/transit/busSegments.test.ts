import { beforeEach, describe, expect, it, vi } from "vitest";

const octoQuery = vi.fn<(sql: string, params: unknown[]) => Promise<{ rows: unknown[] }>>();
vi.mock("../../../api/_lib/octo", () => ({
  octoQuery: (sql: string, params: unknown[]) => octoQuery(sql, params),
  OctoError: class extends Error {},
}));
vi.mock("./liveConditions", async () => {
  const actual = await vi.importActual<typeof import("./liveConditions")>("./liveConditions");
  return {
    ...actual,
    loadLiveConditions: vi.fn(() => Promise.resolve({ wet: false, alertRoutes: new Set<string>() })),
  };
});

const { GET } = await import("./busSegments");

describe("/api/transit-bus-segments", () => {
  beforeEach(() => {
    octoQuery.mockReset();
  });

  it("falls back to clean raw travel medians when no active bus ML model exists", async () => {
    octoQuery.mockResolvedValue({
      rows: [{ dir: 0, from_stop: "400101", to_stop: "400102", kind: "travel", n: 12, median_s: 54.5, model_version: null, delta_s: null }],
    });
    const res = await GET(new Request("http://x/api/transit-bus-segments?route=M15&dow=2&hour=8"));
    expect(res.status).toBe(200);
    expect(octoQuery).toHaveBeenCalledTimes(1);
    expect(octoQuery.mock.calls[0][1]).toEqual(["M15", [1, 2, 3, 4, 5], 7, 9]);
    const body = (await res.json()) as { modelVersion?: string | null; segments: Array<Record<string, unknown>> };
    expect(body.modelVersion).toBeUndefined();
    expect(body.segments).toEqual([{ dir: 0, from: "400101", to: "400102", kind: "travel", n: 12, median: 54.5 }]);
  });

  it("applies clamped per-leg learned deltas and preserves rawMedian + modelVersion when active", async () => {
    octoQuery.mockResolvedValue({
      rows: [
        { dir: 0, from_stop: "400101", to_stop: "400102", kind: "travel", n: 20, median_s: 50, model_version: "lgbm-v2", delta_s: 6.25 },
        { dir: 0, from_stop: "400102", to_stop: "400103", kind: "travel", n: 18, median_s: 19, model_version: "lgbm-v2", delta_s: -30 },
      ],
    });
    const res = await GET(new Request("http://x/api/transit-bus-segments?route=m15&dow=6&hour=12"));
    expect(res.status).toBe(200);
    expect(octoQuery.mock.calls[0][1]).toEqual(["M15", [6], 10, 15]);
    const body = (await res.json()) as { modelVersion?: string; segments: Array<Record<string, unknown>> };
    expect(body.modelVersion).toBe("lgbm-v2");
    expect(body.segments).toEqual([
      { dir: 0, from: "400101", to: "400102", kind: "travel", n: 20, median: 56.25, rawMedian: 50, delta: 6.25 },
      { dir: 0, from: "400102", to: "400103", kind: "travel", n: 18, median: 8, rawMedian: 19, delta: -15 },
    ]);
  });

  it("passes live wet_alert condition key when explicit weather and alert params are provided", async () => {
    octoQuery.mockResolvedValue({
      rows: [{ dir: 0, from_stop: "400101", to_stop: "400102", kind: "travel", n: 20, median_s: 52, model_version: "lgbm-v3", delta_s: 8.5 }],
    });
    const res = await GET(new Request("http://x/api/transit-bus-segments?route=M15&dow=2&hour=8&weather=wet&alert=1"));
    expect(res.status).toBe(200);
    expect(octoQuery.mock.calls[0][1]).toEqual(["M15", [1, 2, 3, 4, 5], 7, 9, "wet_alert"]);
    const body = (await res.json()) as { condition?: string; modelVersion?: string; segments: Array<{ median: number; delta?: number }> };
    expect(body.condition).toBe("wet_alert");
    expect(body.segments[0].median).toBe(60.5);
    expect(body.segments[0].delta).toBe(8.5);
  });

  it("uses local borough weather and flags active FloodNet/NWS flood state for routes in wet/flooded boroughs", async () => {
    const liveMod = await import("./liveConditions");
    vi.mocked(liveMod.loadLiveConditions).mockResolvedValueOnce({
      wet: true,
      wetBoroughs: new Set(["QN"]),
      floodBoroughs: new Set(["QN"]),
      floodSensorCount: 2,
      alertRoutes: new Set(),
    });
    octoQuery.mockResolvedValue({
      rows: [{ dir: 0, from_stop: "500101", to_stop: "500102", kind: "travel", n: 15, median_s: 60, model_version: "lgbm-v3", delta_s: 5 }],
    });
    const qRes = await GET(new Request("http://x/api/transit-bus-segments?route=Q58"));
    const qBody = (await qRes.json()) as { condition?: string; borough?: string; floodActive?: boolean };
    expect(qBody.condition).toBe("wet");
    expect(qBody.borough).toBe("QN");
    expect(qBody.floodActive).toBe(true);
  });
});
