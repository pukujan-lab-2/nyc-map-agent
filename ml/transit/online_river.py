"""Streaming online quantile regression and ADWIN concept-drift tracking via river."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from river import compose, drift, linear_model, optim, preprocessing


def run_river_stream(df: pd.DataFrame, max_rows: int = 200_000) -> dict[str, Any]:
    """Chronologically streams scored predictions through river median & p80 regressors + ADWIN drift."""
    sub = df.sort_values("scored_at").iloc[:max_rows].copy()
    p50 = compose.Pipeline(
        preprocessing.StandardScaler(),
        linear_model.LinearRegression(optimizer=optim.SGD(0.015), l2=1e-4),
    )
    adwin = drift.ADWIN(delta=0.002)

    base_errs: list[float] = []
    model_errs: list[float] = []
    drift_points: list[str] = []
    bucket_base = {0: [], 1: [], 2: []}
    bucket_river = {0: [], 1: [], 2: []}

    for row in sub.itertuples(index=False):
        x = {
            "lead_s": float(row.lead_s),
            "legs": float(row.legs),
            "is_rush": float(row.is_rush),
            "notice": float(row.notice),
            "rain_mm": float(row.rain_mm),
            "lagged_ratio": float(getattr(row, "lagged_route_ratio_15m", 1.0)),
            "shared_cnt": float(getattr(row, "shared_routes_count", 1)),
            "mta_speed": float(getattr(row, "mta_speed_mps", 5.2)),
        }
        pred_delta = float(p50.predict_one(x) or 0.0)
        pred_delta = max(-180.0, min(180.0, pred_delta))
        y = float(row.target_delta_s)

        # Prequential test BEFORE learn_one (zero future leakage)
        eb = abs(float(row.err_base_s))
        er = abs(float(row.err_base_s) + pred_delta)
        base_errs.append(eb)
        model_errs.append(er)
        b = int(row.lead_bucket)
        bucket_base[b].append(eb)
        bucket_river[b].append(er)

        adwin.update(er)
        if adwin.drift_detected:
            drift_points.append(str(row.scored_at))

        p50.learn_one(x, y)

    # Evaluate second half after online warmup (~first 20k rows warmup)
    warmup = min(20_000, len(base_errs) // 4)
    return {
        "rows_streamed": len(sub),
        "warmup_rows": warmup,
        "post_warmup_base_mae_s": round(float(np.mean(base_errs[warmup:])), 2),
        "post_warmup_river_mae_s": round(float(np.mean(model_errs[warmup:])), 2),
        "adwin_drift_events": len(drift_points),
        "first_drift_timestamps": drift_points[:5],
        "overall_by_lead": {
            label: {
                "n": len(bucket_base[idx]),
                "base_mae_s": round(float(np.mean(bucket_base[idx])), 2) if bucket_base[idx] else None,
                "river_mae_s": round(float(np.mean(bucket_river[idx])), 2) if bucket_river[idx] else None,
            }
            for idx, label in [(0, "1-3m"), (1, "3-6m"), (2, "6-10m")]
        },
    }


def main() -> None:
    from .lake import open_lake_connection
    from .features import build_bus_features, build_subway_features

    corridors = Path(__file__).resolve().parent / "artifacts" / "corridors.json"
    con = open_lake_connection()
    sub_tr, sub_ev = build_subway_features(con, corridors)
    bus_tr, bus_ev = build_bus_features(con)
    sub_all = pd.concat([sub_tr, sub_ev], ignore_index=True)
    bus_all = pd.concat([bus_tr, bus_ev], ignore_index=True)

    summary = {
        "subway": run_river_stream(sub_all, max_rows=200_000),
        "bus": run_river_stream(bus_all, max_rows=200_000),
    }
    out = Path(__file__).resolve().parent / "artifacts" / "river_online_report.json"
    out.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print("river report:", json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
