"""Publishes verified model artifacts, corridor changepoints, and elevator risk tables into Octo Postgres."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any

from .lake import OctoConfig, latest_snapshot, octo_request


def sql_query(cfg: OctoConfig, sql: str, params: list[Any] | None = None, row_limit: int = 50_000) -> dict[str, Any]:
    return octo_request(
        cfg,
        f"/api/workspaces/{cfg.workspace_id}/query",
        method="POST",
        body={"sql": sql, "params": params or [], "rowLimit": row_limit},
    )


def publish_all(artifacts_dir: Path, cfg: OctoConfig | None = None) -> dict[str, Any]:
    cfg = cfg or OctoConfig.from_env()
    report = json.loads((artifacts_dir / "eval_report.json").read_text(encoding="utf-8"))
    if not report.get("promoted"):
        raise RuntimeError("Refusing to publish unverified model: eval_report.json has promoted != true")

    adjustments = json.loads((artifacts_dir / "learned_adjustments.json").read_text(encoding="utf-8"))
    corridors_status = json.loads((artifacts_dir / "corridor_status.json").read_text(encoding="utf-8"))
    elevator_risk = json.loads((artifacts_dir / "elevator_risk.json").read_text(encoding="utf-8"))

    scores_snap = latest_snapshot(cfg, "transit-prediction-scores")["id"]
    obs_snap = latest_snapshot(cfg, "transit-segment-obs")["id"]
    version_id = f"lgbm-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}"

    # Demote prior active versions and insert promoted versions inside verified guard
    for system in ("subway", "bus"):
        sys_metrics = report["systems"][system]
        if not sys_metrics.get("promoted"):
            raise RuntimeError(f"System {system} did not pass promotion gate")
        sql_query(cfg, "UPDATE core.transit_model_versions SET status = 'rolled_back' WHERE system = $1 AND status = 'active'", [system])
        sql_query(
            cfg,
            """INSERT INTO core.transit_model_versions (version_id, system, status, train_snapshot_id, eval_snapshot_id, metrics, promoted_at)
               VALUES ($1, $2, 'active', $3, $4, $5::jsonb, now())
               ON CONFLICT (version_id, system) DO UPDATE SET status = 'active', metrics = excluded.metrics, promoted_at = now()""",
            [version_id, system, obs_snap, scores_snap, json.dumps(sys_metrics)],
        )

    # Refresh learned adjustments table cleanly
    sql_query(cfg, "DELETE FROM marts.transit_learned_adjustments WHERE version_id <> $1", [version_id])
    chunk_size = 400
    for i in range(0, len(adjustments), chunk_size):
        chunk = adjustments[i : i + chunk_size]
        params: list[Any] = []
        values: list[str] = []
        for r in chunk:
            b = len(params)
            params.extend([
                version_id,
                r["system"],
                r["route"],
                int(r["dir"]),
                r["from_stop"],
                r["to_stop"],
                int(r["sched"]),
                int(r["band"]),
                int(r["lead_bucket"]),
                float(r["weight_live"]),
                float(r["delta_s"]),
                float(r["p80_spread_s"]),
            ])
            placeholders = ",".join(f"${b + k + 1}" for k in range(12))
            values.append(f"({placeholders})")
        sql_query(
            cfg,
            f"""INSERT INTO marts.transit_learned_adjustments
                (version_id, system, route, dir, from_stop, to_stop, sched, band, lead_bucket, weight_live, delta_s, p80_spread_s)
                VALUES {','.join(values)}
                ON CONFLICT (version_id, system, route, dir, from_stop, to_stop, sched, band, lead_bucket)
                DO UPDATE SET weight_live = excluded.weight_live, delta_s = excluded.delta_s, p80_spread_s = excluded.p80_spread_s""",
            params,
        )

    # Publish ruptures corridor status
    sql_query(cfg, "TRUNCATE TABLE marts.transit_corridor_status")
    for c in corridors_status.get("corridors", []):
        sql_query(
            cfg,
            """INSERT INTO marts.transit_corridor_status (corridor_id, routes, status, changepoint_ratio, baseline_ratio, detected_at)
               VALUES ($1, $2::text[], $3, $4, $5, $6::timestamptz)""",
            [
                c["corridor_id"],
                c["routes"],
                c["status"],
                float(c["changepoint_ratio"]),
                float(c["baseline_ratio"]),
                c["detected_at"],
            ],
        )

    # Publish lifelines elevator reliability estimates
    sql_query(cfg, "TRUNCATE TABLE marts.transit_elevator_risk")
    eq_rows = elevator_risk.get("equipment", [])
    for i in range(0, len(eq_rows), 200):
        chunk = eq_rows[i : i + 200]
        params = []
        values = []
        for e in chunk:
            b = len(params)
            params.extend([
                e["equipment_id"],
                e["station"],
                bool(e["ada"]),
                float(e["median_repair_h"]),
                float(e["p80_repair_h"]),
                float(e["risk_24h"]),
                e["updated_at"],
            ])
            placeholders = ",".join(f"${b + k + 1}" for k in range(7))
            values.append(f"({placeholders})")
        sql_query(
            cfg,
            f"""INSERT INTO marts.transit_elevator_risk (equipment_id, station, ada, median_repair_h, p80_repair_h, risk_24h, updated_at)
                VALUES {','.join(values)}""",
            params,
        )

    return {
        "version_id": version_id,
        "adjustments_rows": len(adjustments),
        "corridors_rows": len(corridors_status.get("corridors", [])),
        "elevator_rows": len(eq_rows),
    }


def main() -> None:
    artifacts = Path(__file__).resolve().parent / "artifacts"
    res = publish_all(artifacts)
    print("Published:", json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
