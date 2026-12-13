/**
 * Automated live accuracy guardrail & rollback check (#closed-loop).
 * Queries raw.transit_prediction_scores for predictions scored after each
 * active model's promotion (+ 15 min settle margin) and automatically marks
 * a model 'rolled_back' in core.transit_model_versions if live accuracy or
 * multi-stop error regresses beyond strict thresholds.
 *
 *   pnpm transit:guardrail [--dry-run]
 */
import { pathToFileURL } from "node:url";
import { octoQuery } from "../api/_lib/octo";
import { loadEnv } from "./env";

export type ActiveModel = {
  versionId: string;
  system: "subway" | "bus";
  promotedAt: string;
};

export type LiveScoreStats = {
  n: number;
  baseMae: number;
  modelMae: number;
  modelSigned: number;
  legs4PlusN: number;
  legs4PlusBaseMae: number;
  legs4PlusModelMae: number;
  latestScoredAt: string | null;
};

export type GuardrailVerdict = {
  action: "keep" | "rollback";
  reason: "insufficient_samples" | "healthy" | "overall_mae_regression" | "multileg_stacking_regression";
  versionId: string;
  system: "subway" | "bus";
  stats: LiveScoreStats;
};

export const MIN_LIVE_SAMPLES = 600;
export const MAX_OVERALL_REGRESSION_S = 2.5;
export const MIN_MULTILEG_SAMPLES = 150;
export const MAX_MULTILEG_REGRESSION_S = 10.0;
export const STALE_SCORE_MINUTES = 45;

export function evaluateLiveGuardrail(active: ActiveModel, stats: LiveScoreStats): GuardrailVerdict {
  if (stats.n < MIN_LIVE_SAMPLES) {
    return { action: "keep", reason: "insufficient_samples", versionId: active.versionId, system: active.system, stats };
  }
  if (stats.modelMae > stats.baseMae + MAX_OVERALL_REGRESSION_S) {
    return { action: "rollback", reason: "overall_mae_regression", versionId: active.versionId, system: active.system, stats };
  }
  if (stats.legs4PlusN >= MIN_MULTILEG_SAMPLES && stats.legs4PlusModelMae > stats.legs4PlusBaseMae + MAX_MULTILEG_REGRESSION_S) {
    return { action: "rollback", reason: "multileg_stacking_regression", versionId: active.versionId, system: active.system, stats };
  }
  return { action: "keep", reason: "healthy", versionId: active.versionId, system: active.system, stats };
}

type ActiveRow = { version_id: string; system: "subway" | "bus"; promoted_at: string };
type StatsRow = {
  n: number;
  base_mae: number | null;
  model_mae: number | null;
  model_signed: number | null;
  legs4_n: number;
  legs4_base_mae: number | null;
  legs4_model_mae: number | null;
  latest_scored_at: string | null;
};

async function runGuardrail(dryRun: boolean): Promise<void> {
  loadEnv();
  const { rows: activeRows } = await octoQuery<ActiveRow>(
    `SELECT DISTINCT ON (system) version_id, system, promoted_at::text
     FROM core.transit_model_versions
     WHERE status = 'active' AND system IN ('subway', 'bus')
     ORDER BY system, promoted_at DESC`,
  );

  if (activeRows.length === 0) {
    console.log("guardrail: no active subway or bus models; nothing to check");
    return;
  }

  for (const row of activeRows) {
    const active: ActiveModel = { versionId: row.version_id, system: row.system, promotedAt: row.promoted_at };
    const { rows: statRows } = await octoQuery<StatsRow>(
      `SELECT
         count(*)::int AS n,
         round(avg(abs(err_base_s))::numeric, 2)::real AS base_mae,
         round(avg(abs(err_model_s))::numeric, 2)::real AS model_mae,
         round(avg(err_model_s)::numeric, 2)::real AS model_signed,
         count(*) FILTER (WHERE legs >= 4)::int AS legs4_n,
         round((avg(abs(err_base_s)) FILTER (WHERE legs >= 4))::numeric, 2)::real AS legs4_base_mae,
         round((avg(abs(err_model_s)) FILTER (WHERE legs >= 4))::numeric, 2)::real AS legs4_model_mae,
         max(scored_at)::text AS latest_scored_at
       FROM raw.transit_prediction_scores
       WHERE system = $1
         AND scored_at >= GREATEST($2::timestamptz + interval '15 minutes', now() - interval '6 hours')`,
      [active.system, active.promotedAt],
    );
    const s = statRows[0];
    const stats: LiveScoreStats = {
      n: Number(s?.n ?? 0),
      baseMae: Number(s?.base_mae ?? 0),
      modelMae: Number(s?.model_mae ?? 0),
      modelSigned: Number(s?.model_signed ?? 0),
      legs4PlusN: Number(s?.legs4_n ?? 0),
      legs4PlusBaseMae: Number(s?.legs4_base_mae ?? 0),
      legs4PlusModelMae: Number(s?.legs4_model_mae ?? 0),
      latestScoredAt: s?.latest_scored_at ?? null,
    };

    const verdict = evaluateLiveGuardrail(active, stats);
    const lagMin = stats.latestScoredAt ? (Date.now() - Date.parse(stats.latestScoredAt)) / 60_000 : null;
    if (lagMin !== null && lagMin > STALE_SCORE_MINUTES) {
      console.warn(`guardrail WARNING [${active.system}]: latest live score is ${lagMin.toFixed(1)} min old (> ${STALE_SCORE_MINUTES} min)`);
    }

    console.log(JSON.stringify({ dryRun, ...verdict, lagMinutes: lagMin !== null ? Number(lagMin.toFixed(1)) : null }));

    if (verdict.action === "rollback" && !dryRun) {
      const rollbackMeta = {
        reason: verdict.reason,
        triggeredAt: new Date().toISOString(),
        stats,
      };
      await octoQuery(
        `UPDATE core.transit_model_versions
         SET status = 'rolled_back',
             metrics = metrics || jsonb_build_object('rollback', $3::jsonb)
         WHERE version_id = $1 AND system = $2 AND status = 'active'`,
        [active.versionId, active.system, JSON.stringify(rollbackMeta)],
      );
      console.warn(`guardrail ROLLED BACK ${active.system} model ${active.versionId}: ${verdict.reason}`);
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dryRun = process.argv.includes("--dry-run");
  runGuardrail(dryRun).catch((err) => {
    console.error("guardrail failed:", err);
    process.exit(1);
  });
}
