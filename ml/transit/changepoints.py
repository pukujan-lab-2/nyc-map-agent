"""Structural corridor changepoint detection using ruptures (PELT with RBF kernel)."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any

import duckdb
import numpy as np
import pandas as pd
import ruptures as rpt

from .corridors import TRUNK_PREFIXES


def detect_series_changepoints(ratios: np.ndarray, penalty: float = 3.0, min_size: int = 4) -> list[int]:
    """Runs ruptures PELT over a 1D travel-ratio series and returns interior changepoint indices."""
    if len(ratios) < min_size * 3:
        return []
    sig = ratios.reshape(-1, 1)
    algo = rpt.Pelt(model="rbf", min_size=min_size).fit(sig)
    bkps = algo.predict(pen=penalty)
    return [int(idx) for idx in bkps[:-1] if 0 < idx < len(ratios)]


def analyze_corridors(con: duckdb.DuckDBPyConnection, hours_window: int = 168) -> dict[str, Any]:
    """Computes hourly corridor travel-time ratios over 6.67M obs and flags active regime shifts."""
    latest_ts = con.execute("SELECT max(observed_at) FROM obs WHERE system = 'subway'").fetchone()[0]
    df_hourly = con.execute(f"""
    WITH base AS (
      SELECT
        route,
        date_trunc('hour', observed_at) AS hr_utc,
        avg(seconds)::FLOAT AS avg_s
      FROM obs
      WHERE system = 'subway'
        AND kind = 'travel'
        AND seconds BETWEEN 20 AND 1800
        AND observed_at >= TIMESTAMPTZ '{latest_ts}' - INTERVAL '{hours_window} hours'
      GROUP BY 1, 2
      HAVING count(*) >= 20
    ),
    route_ref AS (
      SELECT
        route,
        median(seconds)::FLOAT AS ref_s
      FROM obs
      WHERE system = 'subway' AND kind = 'travel' AND seconds BETWEEN 20 AND 1800
      GROUP BY 1
    )
    SELECT b.route, b.hr_utc, (b.avg_s / GREATEST(r.ref_s, 1.0))::FLOAT AS ratio
    FROM base b
    JOIN route_ref r USING (route)
    ORDER BY b.route, b.hr_utc
    """).df()

    notice_df = con.execute(f"""
    SELECT
      route,
      date_trunc('hour', scored_at) AS hr_utc,
      avg(CASE WHEN notice THEN 1.0 ELSE 0.0 END)::FLOAT AS notice_frac
    FROM scores
    WHERE system = 'subway' AND notice IS NOT NULL
    GROUP BY 1, 2
    """).df()
    notice_lookup = {
        (r.route, str(pd.Timestamp(r.hr_utc).tz_convert("UTC") if pd.Timestamp(r.hr_utc).tzinfo else pd.Timestamp(r.hr_utc).tz_localize("UTC"))): r.notice_frac
        for r in notice_df.itertuples(index=False)
    }

    corridors_out: list[dict[str, Any]] = []
    for corridor_id, routes in TRUNK_PREFIXES:
        sub = df_hourly[df_hourly["route"].isin(routes)]
        if sub.empty:
            continue
        series = sub.groupby("hr_utc", as_index=False)["ratio"].mean().sort_values("hr_utc")
        vals = series["ratio"].to_numpy(dtype=float)
        hrs = list(series["hr_utc"])
        bkps = detect_series_changepoints(vals, penalty=2.5, min_size=4)
        baseline_ratio = float(np.median(vals)) if len(vals) else 1.0
        tail_vals = vals[-6:] if len(vals) >= 6 else vals
        recent_ratio = float(np.mean(tail_vals)) if len(tail_vals) else 1.0
        last_bkp_hr = str(hrs[bkps[-1]]) if bkps else None

        # Compare latest changepoint / tail ratio against active MTA notice rate
        tail_notice_rates = []
        for h in hrs[-6:]:
            hts = pd.Timestamp(h)
            h_utc = str(hts.tz_convert("UTC") if hts.tzinfo else hts.tz_localize("UTC"))
            vals_n = [notice_lookup.get((rt, h_utc)) for rt in routes if (rt, h_utc) in notice_lookup]
            if vals_n:
                tail_notice_rates.append(float(np.mean(vals_n)))
        active_notice_share = float(np.mean(tail_notice_rates)) if tail_notice_rates else 0.0

        if recent_ratio >= 1.15:
            status = "slow"
        elif recent_ratio >= 1.07:
            status = "elevated"
        else:
            status = "normal"

        corridors_out.append({
            "corridor_id": corridor_id,
            "routes": sorted(routes),
            "status": status,
            "changepoint_count": len(bkps),
            "last_changepoint_at": last_bkp_hr,
            "changepoint_ratio": round(recent_ratio, 3),
            "baseline_ratio": round(baseline_ratio, 3),
            "active_notice_share": round(active_notice_share, 3),
            "detected_at": datetime.now(timezone.utc).isoformat(),
        })

    return {
        "window_hours": hours_window,
        "latest_obs_utc": str(latest_ts),
        "corridors": corridors_out,
    }


def main() -> None:
    from .lake import open_lake_connection

    con = open_lake_connection()
    out_obj = analyze_corridors(con)
    out_path = Path(__file__).resolve().parent / "artifacts" / "corridor_status.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out_obj, indent=2) + "\n", encoding="utf-8")
    print(f"ruptures: evaluated {len(out_obj['corridors'])} corridors -> {out_path}")


if __name__ == "__main__":
    main()
