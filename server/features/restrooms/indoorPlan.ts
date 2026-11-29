import { z } from "@hono/zod-openapi";
import { octoQuery } from "../../../api/_lib/octo";
import { fail, json, parseQuery } from "../../../api/_lib/http";
import type { IndoorPlan, IndoorPlanResponse } from "../../lib/indoorFloor";

/**
 * GET /api/v1/indoor-plan?building=osm:way/246241924: one building's indoor
 * plan (rooms, corridors and areas by floor) from OpenStreetMap, for the
 * restroom pick's floor map (#249). Only buildings OpenStreetMap maps room by
 * room have one; any other building is a 404, and the app draws nothing.
 * Data © OpenStreetMap contributors, ODbL 1.0.
 */
export const IndoorPlanQuery = z.object({
  building: z.string().regex(/^osm:(way|relation)\/\d+$/).openapi({ param: { name: "building", in: "query" }, example: "osm:way/246241924" }),
});

type Query = (sql: string, params?: unknown[]) => Promise<unknown>;

/** The plan as the route serves it. */
export function planResponse(p: IndoorPlan, fetchedAt: string | null): IndoorPlanResponse {
  return {
    type: "FeatureCollection",
    building: p.building,
    levels: p.levels,
    fetchedAt,
    features: p.features.map((f) => ({
      type: "Feature" as const,
      geometry: { type: "Polygon" as const, coordinates: [f.ring] },
      properties: { kind: f.kind, level: f.level, name: f.name, toilets: f.toilets },
    })),
  };
}

/** Replaces every plan; an empty list keeps the old ones, as a bad Overpass day should. */
export async function savePlans(plans: IndoorPlan[], query: Query): Promise<void> {
  if (!plans.length) throw new Error("no indoor plans; keeping the previous ones");
  await query("DELETE FROM core.indoor_plans");
  for (const p of plans) {
    await query("INSERT INTO core.indoor_plans (building_id, name, levels, plan, refreshed_at) VALUES ($1, $2, $3::int[], $4::jsonb, now())", [
      p.building.id,
      p.building.name,
      `{${p.levels.join(",")}}`,
      JSON.stringify(planResponse(p, null)),
    ]);
  }
}

export async function GET(req: Request): Promise<Response> {
  try {
    const q = parseQuery(IndoorPlanQuery, req.url);
    if (q instanceof Response) return q;
    const { rows } = await octoQuery<{ plan: unknown; refreshed_at: string | Date | null }>(
      "SELECT plan, refreshed_at FROM core.indoor_plans WHERE building_id = $1",
      [q.building],
      { rowLimit: 1 },
    );
    const row = rows[0];
    if (!row) return json({ error: "no_plan" }, { status: 404, maxAge: 3600 });
    const plan = (typeof row.plan === "string" ? JSON.parse(row.plan) : row.plan) as IndoorPlanResponse;
    const at = row.refreshed_at instanceof Date ? row.refreshed_at.toISOString() : row.refreshed_at ? new Date(String(row.refreshed_at).replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")).toISOString() : null;
    return json({ ...plan, fetchedAt: at }, { maxAge: 3600 });
  } catch (err) {
    return fail(err);
  }
}
