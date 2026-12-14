import { beforeEach, describe, expect, it, vi } from "vitest";
import { LearningHealthResponse } from "./learningHealth";

const octoQuery = vi.fn<(sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>>();
vi.mock("../../../api/_lib/octo", () => ({
  octoQuery: (sql: string, params?: unknown[]) => octoQuery(sql, params),
  OctoError: class extends Error {},
}));
vi.mock("./liveConditions", () => ({
  loadLiveConditions: vi.fn(() =>
    Promise.resolve({
      wet: false,
      wetBoroughs: new Set(),
      floodBoroughs: new Set(),
      floodSensorCount: 0,
      alertRoutes: new Set(),
    }),
  ),
}));
vi.mock("./liveTelemetry", () => ({
  emptyLiveTelemetry: () => ({
    terminalHolds: { count: 0, routes: [], maxOverdueSec: 0, top: [] },
    busBunching: { activeBuses: 0, bunchedPairs: 0, bunchedRoutes: [], top: [] },
  }),
  loadLiveTelemetry: vi.fn(() =>
    Promise.resolve({
      terminalHolds: { count: 1, routes: ["A"], maxOverdueSec: 210, top: [{ route: "A", stopId: "A02S", overdueSec: 210 }] },
      busBunching: { activeBuses: 12, bunchedPairs: 1, bunchedRoutes: ["Q58"], top: [{ route: "Q58", dir: 0, bunchedPairs: 1 }] },
    }),
  ),
}));

const { GET } = await import("./learningHealth");

describe("/api/transit-health/learning", () => {
  beforeEach(() => {
    octoQuery.mockReset();
  });

  it("returns promoted models, fresh stream status, corridors, and elevator reliability when tables exist", async () => {
    const nowIso = new Date().toISOString();
    octoQuery
      .mockResolvedValueOnce({
        rows: [
          {
            version_id: "lgbm-1",
            system: "subway",
            promoted_at: nowIso,
            train_snapshot_id: "snap-1",
            eval_snapshot_id: "snap-2",
            metrics: { promoted: true },
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ sub_max: nowIso, bus_max: nowIso, score_max: nowIso }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            corridor_id: "eighth_ave",
            routes: ["A", "C", "E"],
            status: "slow",
            changepoint_ratio: 1.2,
            baseline_ratio: 1.0,
            detected_at: nowIso,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            equipment_id: "EL1",
            station: "Fulton St",
            ada: true,
            median_repair_h: 8,
            p80_repair_h: 11,
            risk_24h: 0.65,
            updated_at: nowIso,
            total_cnt: 1,
            high_cnt: 1,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            run_id: "run-1",
            ran_at: nowIso,
            train_end_utc: nowIso,
            promoted: true,
            version_id: "lgbm-1",
            notes: "ok",
          },
        ],
      });

    const res = await GET();
    expect(res.status).toBe(200);
    const body = LearningHealthResponse.parse(await res.json());
    expect(body.ready).toBe(true);
    expect(body.freshness.stale).toBe(false);
    expect(body.activeModels).toHaveLength(1);
    expect(body.corridors[0].corridorId).toBe("eighth_ave");
    expect(body.elevatorRisk.highRiskCount).toBe(1);
    expect(body.recentRuns?.[0]?.runId).toBe("run-1");
    expect(body.liveTelemetry?.terminalHolds.count).toBe(1);
    expect(body.liveTelemetry?.busBunching.bunchedRoutes).toEqual(["Q58"]);
  });

  it("flags stale: true when telemetry timestamps lag past 45 minutes", async () => {
    const oldIso = new Date(Date.now() - 90 * 60_000).toISOString();
    const nowIso = new Date().toISOString();
    octoQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ sub_max: nowIso, bus_max: oldIso, score_max: oldIso }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const body = LearningHealthResponse.parse(await (await GET()).json());
    expect(body.freshness.stale).toBe(true);
    expect(body.freshness.busSamples.lagMinutes).toBeGreaterThan(45);
  });

  it("falls back cleanly with ready: false when tables are not yet migrated", async () => {
    octoQuery.mockRejectedValue(new Error('relation "core.transit_model_versions" does not exist'));
    const res = await GET();
    expect(res.status).toBe(200);
    const body = LearningHealthResponse.parse(await res.json());
    expect(body.ready).toBe(false);
    expect(body.freshness.stale).toBe(true);
  });
});
