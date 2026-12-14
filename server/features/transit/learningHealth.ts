/**
 * GET /api/transit-health/learning: live operational telemetry for the transit
 * learning loop — active promoted ML models, telemetry freshness watchdog
 * (> 45 minute lag flags stale), ruptures structural corridor alerts, and
 * lifelines elevator repair-duration risk estimates.
 */
import { z } from "zod";
import { octoQuery } from "../../../api/_lib/octo";
import { fail, json } from "../../../api/_lib/http";
import { loadLiveConditions, type BoroughCode, type LiveConditions } from "./liveConditions";
import { emptyLiveTelemetry, loadLiveTelemetry } from "./liveTelemetry";

const ActiveModel = z.object({
  versionId: z.string(),
  system: z.enum(["subway", "bus"]),
  promotedAt: z.string(),
  trainSnapshotId: z.string(),
  evalSnapshotId: z.string(),
  metrics: z.record(z.string(), z.unknown()),
});

const StreamFreshness = z.object({
  latestAt: z.string().nullable(),
  lagMinutes: z.number().nullable(),
});

const CorridorStatus = z.object({
  corridorId: z.string(),
  routes: z.array(z.string()),
  status: z.enum(["normal", "elevated", "slow"]),
  changepointRatio: z.number(),
  baselineRatio: z.number(),
  detectedAt: z.string(),
});

const ElevatorRiskItem = z.object({
  equipmentId: z.string(),
  station: z.string(),
  ada: z.boolean(),
  medianRepairH: z.number(),
  p80RepairH: z.number(),
  risk24h: z.number(),
  updatedAt: z.string(),
});

const RetrainRun = z.object({
  runId: z.string(),
  ranAt: z.string(),
  trainEndUtc: z.string().nullable(),
  promoted: z.boolean(),
  versionId: z.string().nullable(),
  notes: z.string().nullable(),
});

export const LearningHealthResponse = z.object({
  ready: z.boolean(),
  activeModels: z.array(ActiveModel),
  freshness: z.object({
    stale: z.boolean(),
    thresholdMinutes: z.number().int(),
    subwayObs: StreamFreshness,
    busSamples: StreamFreshness,
    predictionScores: StreamFreshness,
  }),
  corridors: z.array(CorridorStatus),
  elevatorRisk: z.object({
    total: z.number().int(),
    highRiskCount: z.number().int(),
    top: z.array(ElevatorRiskItem),
  }),
  recentRuns: z.array(RetrainRun).optional(),
  liveHazards: z
    .object({
      wetBoroughs: z.array(z.string()),
      floodBoroughs: z.array(z.string()),
      activeFloodSensors: z.number().int(),
    })
    .optional(),
  liveTelemetry: z
    .object({
      terminalHolds: z.object({
        count: z.number().int(),
        routes: z.array(z.string()),
        maxOverdueSec: z.number(),
        top: z.array(
          z.object({
            route: z.string(),
            stopId: z.string(),
            overdueSec: z.number(),
          }),
        ),
      }),
      busBunching: z.object({
        activeBuses: z.number().int(),
        bunchedPairs: z.number().int(),
        bunchedRoutes: z.array(z.string()),
        top: z.array(
          z.object({
            route: z.string(),
            dir: z.number().int(),
            bunchedPairs: z.number().int(),
          }),
        ),
      }),
    })
    .optional(),
});
export type LearningHealth = z.infer<typeof LearningHealthResponse>;

const STALE_THRESHOLD_MIN = 45;
const missing = (err: unknown) => /does not exist|has not been populated/i.test(err instanceof Error ? err.message : String(err));

function streamFreshness(iso: string | null | undefined, nowMs: number): z.infer<typeof StreamFreshness> {
  if (!iso) return { latestAt: null, lagMinutes: null };
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return { latestAt: null, lagMinutes: null };
  return {
    latestAt: t.toISOString(),
    lagMinutes: Math.max(0, Math.round(((nowMs - t.getTime()) / 60_000) * 10) / 10),
  };
}

export async function GET(): Promise<Response> {
  const nowMs = Date.now();
  try {
    const [models, fresh, corridors, elevators, runs, liveCond, liveTel] = await Promise.all([
      octoQuery<{
        version_id: string;
        system: "subway" | "bus";
        promoted_at: string;
        train_snapshot_id: string;
        eval_snapshot_id: string;
        metrics: Record<string, unknown>;
      }>("SELECT version_id, system, promoted_at, train_snapshot_id, eval_snapshot_id, metrics FROM core.transit_model_versions WHERE status = 'active' ORDER BY system, promoted_at DESC"),
      octoQuery<{ sub_max: string | null; bus_max: string | null; score_max: string | null }>(
        `SELECT
          (SELECT max(observed_at) FROM raw.transit_segment_obs) AS sub_max,
          (SELECT max(updated_at) FROM raw.transit_bus_segment_samples) AS bus_max,
          (SELECT max(scored_at) FROM raw.transit_prediction_scores) AS score_max`,
      ),
      octoQuery<{
        corridor_id: string;
        routes: string[];
        status: "normal" | "elevated" | "slow";
        changepoint_ratio: number;
        baseline_ratio: number;
        detected_at: string;
      }>("SELECT corridor_id, routes, status, changepoint_ratio, baseline_ratio, detected_at FROM marts.transit_corridor_status ORDER BY changepoint_ratio DESC"),
      octoQuery<{
        equipment_id: string;
        station: string;
        ada: boolean;
        median_repair_h: number;
        p80_repair_h: number;
        risk_24h: number;
        updated_at: string;
        total_cnt: number;
        high_cnt: number;
      }>(
        `WITH stats AS (SELECT count(*)::int AS total_cnt, count(*) FILTER (WHERE risk_24h >= 0.5)::int AS high_cnt FROM marts.transit_elevator_risk)
         SELECT e.equipment_id, e.station, e.ada, e.median_repair_h, e.p80_repair_h, e.risk_24h, e.updated_at, s.total_cnt, s.high_cnt
         FROM marts.transit_elevator_risk e CROSS JOIN stats s
         ORDER BY e.ada DESC, e.risk_24h DESC, e.equipment_id
         LIMIT 15`,
      ),
      Promise.resolve(
        octoQuery<{
          run_id: string;
          ran_at: string;
          train_end_utc: string | null;
          promoted: boolean;
          version_id: string | null;
          notes: string | null;
        }>("SELECT run_id, ran_at, train_end_utc, promoted, version_id, notes FROM core.transit_retrain_runs ORDER BY ran_at DESC LIMIT 10"),
      ).catch(() => ({ rows: [] as Array<{ run_id: string; ran_at: string; train_end_utc: string | null; promoted: boolean; version_id: string | null; notes: string | null }> })),
      Promise.resolve(loadLiveConditions()).catch(
        (): LiveConditions => ({
          wet: false,
          wetBoroughs: new Set<BoroughCode>(),
          floodBoroughs: new Set<BoroughCode>(),
          floodSensorCount: 0,
          alertRoutes: new Set<string>(),
        }),
      ),
      Promise.resolve(loadLiveTelemetry()).catch(() => emptyLiveTelemetry()),
    ]);

    const f = fresh.rows[0] ?? { sub_max: null, bus_max: null, score_max: null };
    const subwayObs = streamFreshness(f.sub_max, nowMs);
    const busSamples = streamFreshness(f.bus_max, nowMs);
    const predictionScores = streamFreshness(f.score_max, nowMs);
    const stale = [subwayObs, busSamples, predictionScores].some(
      (s) => s.lagMinutes === null || s.lagMinutes > STALE_THRESHOLD_MIN,
    );

    const body: LearningHealth = {
      ready: true,
      activeModels: models.rows.map((r) => ({
        versionId: r.version_id,
        system: r.system,
        promotedAt: new Date(r.promoted_at).toISOString(),
        trainSnapshotId: r.train_snapshot_id,
        evalSnapshotId: r.eval_snapshot_id,
        metrics: typeof r.metrics === "string" ? (JSON.parse(r.metrics) as Record<string, unknown>) : (r.metrics ?? {}),
      })),
      freshness: {
        stale,
        thresholdMinutes: STALE_THRESHOLD_MIN,
        subwayObs,
        busSamples,
        predictionScores,
      },
      corridors: corridors.rows.map((r) => ({
        corridorId: r.corridor_id,
        routes: r.routes ?? [],
        status: r.status,
        changepointRatio: Number(r.changepoint_ratio),
        baselineRatio: Number(r.baseline_ratio),
        detectedAt: new Date(r.detected_at).toISOString(),
      })),
      elevatorRisk: {
        total: elevators.rows[0] ? Number(elevators.rows[0].total_cnt) : 0,
        highRiskCount: elevators.rows[0] ? Number(elevators.rows[0].high_cnt) : 0,
        top: elevators.rows.map((r) => ({
          equipmentId: r.equipment_id,
          station: r.station,
          ada: Boolean(r.ada),
          medianRepairH: Number(r.median_repair_h),
          p80RepairH: Number(r.p80_repair_h),
          risk24h: Number(r.risk_24h),
          updatedAt: new Date(r.updated_at).toISOString(),
        })),
      },
      recentRuns: (runs?.rows ?? []).map((r) => ({
        runId: r.run_id,
        ranAt: new Date(r.ran_at).toISOString(),
        trainEndUtc: r.train_end_utc ? new Date(r.train_end_utc).toISOString() : null,
        promoted: Boolean(r.promoted),
        versionId: r.version_id,
        notes: r.notes,
      })),
      liveHazards: {
        wetBoroughs: [...(liveCond?.wetBoroughs ?? [])].sort(),
        floodBoroughs: [...(liveCond?.floodBoroughs ?? [])].sort(),
        activeFloodSensors: liveCond?.floodSensorCount ?? 0,
      },
      liveTelemetry: liveTel,
    };
    return json(body, { maxAge: 120, browserMaxAge: 60 });
  } catch (err) {
    if (missing(err)) {
      return json(
        {
          ready: false,
          activeModels: [],
          freshness: {
            stale: true,
            thresholdMinutes: STALE_THRESHOLD_MIN,
            subwayObs: { latestAt: null, lagMinutes: null },
            busSamples: { latestAt: null, lagMinutes: null },
            predictionScores: { latestAt: null, lagMinutes: null },
          },
          corridors: [],
          elevatorRisk: { total: 0, highRiskCount: 0, top: [] },
        } satisfies LearningHealth,
        { maxAge: 60, browserMaxAge: 30 },
      );
    }
    return fail(err);
  }
}
