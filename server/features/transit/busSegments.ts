/**
 * GET /api/transit-bus-segments?route=M15[&dow=1-7&hour=0-23]: learned median
 * stop-to-stop travel seconds and stop dwell seconds for one bus route at one
 * New York hour of the week, from raw.transit_bus_segment_samples (a bounded
 * reservoir of per-run medians). dow/hour default to now. The client bus
 * estimator turns travel seconds into speeds with the route shape's stop spacing.
 */
import { z } from "zod";
import { octoQuery } from "../../../api/_lib/octo";
import { fail, json, parseQuery } from "../../../api/_lib/http";
import {
  boroughForBusRoute,
  conditionKey,
  loadLiveConditions,
  type BoroughCode,
  type ConditionKey,
} from "./liveConditions";
import { bandHours, nyHourOfWeek, scheduleDows } from "./segments";

const ConditionEnum = z.enum(["normal", "wet", "alert", "wet_alert"]);
const BoroughEnum = z.enum(["MN", "BK", "QN", "BX", "SI"]);

export const Query = z.object({
  route: z.string().regex(/^[A-Za-z]{1,3}\d{1,3}[A-Za-z+]{0,2}$/),
  dow: z.coerce.number().int().min(1).max(7).optional(),
  hour: z.coerce.number().int().min(0).max(23).optional(),
  weather: z.enum(["dry", "wet"]).optional(),
  alert: z.enum(["0", "1"]).optional(),
});

export const BusSegment = z.object({
  dir: z.number().int(),
  from: z.string(),
  to: z.string(),
  kind: z.enum(["travel", "dwell"]),
  n: z.number().int(),
  median: z.number(),
  rawMedian: z.number().optional(),
  delta: z.number().optional(),
});
export const Response_ = z.object({
  route: z.string(),
  dow: z.number().int(),
  hour: z.number().int(),
  modelVersion: z.string().nullable().optional(),
  condition: ConditionEnum.optional(),
  borough: BoroughEnum.optional(),
  floodActive: z.boolean().optional(),
  segments: z.array(BusSegment),
});
export type BusSegmentsResponse = z.infer<typeof Response_>;

type BusSegmentRow = {
  dir: number;
  from_stop: string;
  to_stop: string;
  kind: "travel" | "dwell";
  n: number;
  median_s: number;
  model_version?: string | null;
  delta_s?: number | null;
};

const clampDelta = (x: number) => Math.max(-15, Math.min(15, x));

function toBusSegment(r: BusSegmentRow): z.infer<typeof BusSegment> {
  const raw = Number(r.median_s);
  const hasDelta = r.kind === "travel" && typeof r.delta_s === "number" && Number.isFinite(r.delta_s);
  if (!hasDelta) {
    return { dir: Number(r.dir), from: r.from_stop, to: r.to_stop, kind: r.kind, n: Number(r.n), median: raw };
  }
  const delta = Math.round(clampDelta(Number(r.delta_s)) * 100) / 100;
  return {
    dir: Number(r.dir),
    from: r.from_stop,
    to: r.to_stop,
    kind: r.kind,
    n: Number(r.n),
    median: Math.round(Math.max(8, raw + delta) * 100) / 100,
    rawMedian: raw,
    delta,
  };
}

async function resolveBusCondition(
  route: string,
  q: z.infer<typeof Query>,
  isLiveHour: boolean,
): Promise<{ cond: ConditionKey; borough: BoroughCode | null; floodActive: boolean }> {
  const borough = boroughForBusRoute(route);
  const hasExplicit = q.weather !== undefined || q.alert !== undefined;
  if (!hasExplicit && !isLiveHour) return { cond: "normal", borough, floodActive: false };
  const live = !hasExplicit || q.weather === undefined || q.alert === undefined ? await loadLiveConditions() : null;
  const localWet = borough && live?.wetBoroughs && live.wetBoroughs.size > 0
    ? live.wetBoroughs.has(borough)
    : Boolean(live?.wet);
  const wet = q.weather !== undefined ? q.weather === "wet" : localWet;
  const alert = q.alert !== undefined ? q.alert === "1" : Boolean(live?.alertRoutes.has(route));
  const floodActive = Boolean(isLiveHour && live?.floodBoroughs && (borough ? live.floodBoroughs.has(borough) : live.floodBoroughs.size > 0));
  return { cond: conditionKey(wet, alert), borough, floodActive };
}

export async function GET(request: Request): Promise<Response> {
  const q = parseQuery(Query, request.url);
  if (q instanceof Response) return q;
  const now = nyHourOfWeek(new Date());
  const dow = q.dow ?? now.dow, hour = q.hour ?? now.hour;
  const route = q.route.toUpperCase();
  const isLiveHour = (q.dow == null && q.hour == null) || (dow === now.dow && hour === now.hour);
  try {
    const { cond, borough, floodActive } = await resolveBusCondition(route, q, isLiveHour);
    const joinSql =
      cond === "normal"
        ? `COALESCE(a_seg.delta_s, a_rt.delta_s) AS delta_s
         FROM base b
         LEFT JOIN marts.transit_learned_adjustments a_seg
           ON a_seg.version_id = (SELECT version_id FROM active)
          AND a_seg.system = 'bus' AND a_seg.route = $1 AND a_seg.dir = b.dir
          AND a_seg.from_stop = b.from_stop AND a_seg.to_stop = b.to_stop
          AND a_seg.sched = ($2::int[])[1] AND a_seg.band = $3 AND a_seg.lead_bucket = 1
          AND a_seg.condition = 'normal'
         LEFT JOIN marts.transit_learned_adjustments a_rt
           ON a_seg.version_id IS NULL
          AND a_rt.version_id = (SELECT version_id FROM active)
          AND a_rt.system = 'bus' AND a_rt.route = $1 AND a_rt.dir = -1
          AND a_rt.from_stop = '*' AND a_rt.to_stop = '*'
          AND a_rt.sched = ($2::int[])[1] AND a_rt.band = $3 AND a_rt.lead_bucket = 1
          AND a_rt.condition = 'normal'`
        : `COALESCE(a_seg_c.delta_s, a_seg_n.delta_s, a_rt_c.delta_s, a_rt_n.delta_s) AS delta_s
         FROM base b
         LEFT JOIN marts.transit_learned_adjustments a_seg_c
           ON a_seg_c.version_id = (SELECT version_id FROM active)
          AND a_seg_c.system = 'bus' AND a_seg_c.route = $1 AND a_seg_c.dir = b.dir
          AND a_seg_c.from_stop = b.from_stop AND a_seg_c.to_stop = b.to_stop
          AND a_seg_c.sched = ($2::int[])[1] AND a_seg_c.band = $3 AND a_seg_c.lead_bucket = 1
          AND a_seg_c.condition = $5
         LEFT JOIN marts.transit_learned_adjustments a_seg_n
           ON a_seg_c.version_id IS NULL
          AND a_seg_n.version_id = (SELECT version_id FROM active)
          AND a_seg_n.system = 'bus' AND a_seg_n.route = $1 AND a_seg_n.dir = b.dir
          AND a_seg_n.from_stop = b.from_stop AND a_seg_n.to_stop = b.to_stop
          AND a_seg_n.sched = ($2::int[])[1] AND a_seg_n.band = $3 AND a_seg_n.lead_bucket = 1
          AND a_seg_n.condition = 'normal'
         LEFT JOIN marts.transit_learned_adjustments a_rt_c
           ON COALESCE(a_seg_c.version_id, a_seg_n.version_id) IS NULL
          AND a_rt_c.version_id = (SELECT version_id FROM active)
          AND a_rt_c.system = 'bus' AND a_rt_c.route = $1 AND a_rt_c.dir = -1
          AND a_rt_c.from_stop = '*' AND a_rt_c.to_stop = '*'
          AND a_rt_c.sched = ($2::int[])[1] AND a_rt_c.band = $3 AND a_rt_c.lead_bucket = 1
          AND a_rt_c.condition = $5
         LEFT JOIN marts.transit_learned_adjustments a_rt_n
           ON COALESCE(a_seg_c.version_id, a_seg_n.version_id, a_rt_c.version_id) IS NULL
          AND a_rt_n.version_id = (SELECT version_id FROM active)
          AND a_rt_n.system = 'bus' AND a_rt_n.route = $1 AND a_rt_n.dir = -1
          AND a_rt_n.from_stop = '*' AND a_rt_n.to_stop = '*'
          AND a_rt_n.sched = ($2::int[])[1] AND a_rt_n.band = $3 AND a_rt_n.lead_bucket = 1
          AND a_rt_n.condition = 'normal'`;
    const params = cond === "normal"
      ? [route, scheduleDows(dow), ...bandHours(hour)]
      : [route, scheduleDows(dow), ...bandHours(hour), cond];
    const { rows } = await octoQuery<BusSegmentRow>(
      // Pooled over the schedule and time-of-day band (see segments.ts): the median of every sample in the pool.
      // Only kind = 'travel' is served: stored kind = 'dwell' rows are right-tail censored by 30s GPS polling.
      `WITH active AS (
         SELECT version_id FROM core.transit_model_versions
         WHERE system = 'bus' AND status = 'active'
         ORDER BY promoted_at DESC LIMIT 1
       ),
       base AS (
         SELECT dir, from_stop, to_stop, kind, count(*)::int AS n,
                percentile_cont(0.5) WITHIN GROUP (ORDER BY x)::real AS median_s
         FROM raw.transit_bus_segment_samples, unnest(samples) AS x
         WHERE route = $1 AND dow = ANY($2::int[]) AND hour BETWEEN $3 AND $4 AND kind = 'travel'
         GROUP BY dir, from_stop, to_stop, kind HAVING count(*) >= 2
       )
       SELECT b.dir, b.from_stop, b.to_stop, b.kind, b.n, b.median_s,
         (SELECT version_id FROM active) AS model_version,
         ${joinSql}`,
      params,
      { rowLimit: 5000 },
    );
    const modelVersion = rows.find((r) => typeof r.model_version === "string")?.model_version;
    const body: BusSegmentsResponse = {
      route,
      dow,
      hour,
      ...(modelVersion !== undefined ? { modelVersion } : {}),
      ...(cond !== "normal" ? { condition: cond } : {}),
      ...(borough && (cond !== "normal" || floodActive) ? { borough } : {}),
      ...(floodActive ? { floodActive: true } : {}),
      segments: rows.map(toBusSegment),
    };
    return json(body, cond !== "normal" ? { maxAge: 300, browserMaxAge: 180 } : { maxAge: 900, browserMaxAge: 600 });
  } catch (err) {
    return fail(err);
  }
}
