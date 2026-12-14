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
    promoted_systems = [
        s for s in ("subway", "bus")
        if (report.get("systems") or {}).get(s, {}).get("promoted")
    ]
    if not promoted_systems:
        raise RuntimeError("Refusing to publish unverified model: eval_report.json has no promoted systems")

    adjustments = [
        r for r in json.loads((artifacts_dir / "learned_adjustments.json").read_text(encoding="utf-8"))
        if r.get("system") in promoted_systems
    ]
    corridors_status = json.loads((artifacts_dir / "corridor_status.json").read_text(encoding="utf-8"))
    elevator_risk = json.loads((artifacts_dir / "elevator_risk.json").read_text(encoding="utf-8"))

    scores_snap = latest_snapshot(cfg, "transit-prediction-scores")["id"]
    obs_snap = latest_snapshot(cfg, "transit-segment-obs")["id"]
    version_id = f"lgbm-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}"

    # Demote prior active versions, register replacements, and clear stale adjustments only for promoted systems
    for system in promoted_systems:
        sys_metrics = report["systems"][system]
        sql_query(cfg, "UPDATE core.transit_model_versions SET status = 'rolled_back' WHERE system = $1 AND status = 'active'", [system])
        sql_query(
            cfg,
            """INSERT INTO core.transit_model_versions (version_id, system, status, train_snapshot_id, eval_snapshot_id, metrics, promoted_at)
               VALUES ($1, $2, 'active', $3, $4, $5::jsonb, now())
               ON CONFLICT (version_id, system) DO UPDATE SET status = 'active', metrics = excluded.metrics, promoted_at = now()""",
            [version_id, system, obs_snap, scores_snap, json.dumps(sys_metrics)],
        )
        sql_query(
            cfg,
            "DELETE FROM marts.transit_learned_adjustments WHERE system = $1 AND version_id <> $2",
            [system, version_id],
        )

    chunk_size = 350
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
                str(r.get("condition") or "normal"),
                float(r["weight_live"]),
                float(r["delta_s"]),
                float(r["p80_spread_s"]),
            ])
            placeholders = ",".join(f"${b + k + 1}" for k in range(13))
            values.append(f"({placeholders})")
        sql_query(
            cfg,
            f"""INSERT INTO marts.transit_learned_adjustments
                (version_id, system, route, dir, from_stop, to_stop, sched, band, lead_bucket, condition, weight_live, delta_s, p80_spread_s)
                VALUES {','.join(values)}
                ON CONFLICT (version_id, system, route, dir, from_stop, to_stop, sched, band, lead_bucket, condition)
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
        "promoted_systems": promoted_systems,
        "adjustments_rows": len(adjustments),
        "corridors_rows": len(corridors_status.get("corridors", [])),
        "elevator_rows": len(eq_rows),
    }


def record_retrain_run(
    cfg: OctoConfig,
    run_id: str,
    train_end_utc: str,
    eval_report: dict[str, Any],
    promoted: bool,
    version_id: str | None = None,
    seasonal_sources: dict[str, Any] | None = None,
    notes: str | None = None,
) -> None:
    """Persists an immutable run-by-run audit record into core.transit_retrain_runs."""
    systems = eval_report.get("systems") or {}
    sub = systems.get("subway") or {}
    bus = systems.get("bus") or {}
    sql_query(
        cfg,
        """INSERT INTO core.transit_retrain_runs
           (run_id, train_end_utc, promoted, version_id, subway_eval, bus_eval, seasonal_sources, notes)
           VALUES ($1, $2::timestamptz, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8)
           ON CONFLICT (run_id) DO UPDATE SET
             promoted = excluded.promoted,
             version_id = excluded.version_id,
             subway_eval = excluded.subway_eval,
             bus_eval = excluded.bus_eval,
             seasonal_sources = excluded.seasonal_sources,
             notes = excluded.notes""",
        [
            run_id,
            train_end_utc,
            bool(promoted),
            version_id,
            json.dumps(sub),
            json.dumps(bus),
            json.dumps(seasonal_sources or {}),
            notes,
        ],
    )


def main() -> None:
    artifacts = Path(__file__).resolve().parent / "artifacts"
    res = publish_all(artifacts)
    print("Published:", json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
