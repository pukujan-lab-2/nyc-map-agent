"""DuckDB feature builder reading strictly from Octo DuckLake Parquet snapshots with temporal leakage guards."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import duckdb
import pandas as pd

from .corridors import classify_corridor

# Band bins matching server/features/transit/segments.ts
BAND_CASE_SQL = """
CASE
  WHEN EXTRACT(hour FROM ts_ny) <= 4 THEN 0
  WHEN EXTRACT(hour FROM ts_ny) <= 6 THEN 5
  WHEN EXTRACT(hour FROM ts_ny) <= 9 THEN 7
  WHEN EXTRACT(hour FROM ts_ny) <= 15 THEN 10
  WHEN EXTRACT(hour FROM ts_ny) <= 19 THEN 16
  ELSE 20
END::SMALLINT
"""

LEAD_BUCKET_SQL = """
CASE
  WHEN lead_s < 180 THEN 0
  WHEN lead_s < 360 THEN 1
  ELSE 2
END::SMALLINT
"""


def assert_temporal_split(train_df: pd.DataFrame, eval_df: pd.DataFrame, ts_col: str = "scored_at") -> None:
    if train_df.empty or eval_df.empty:
        raise ValueError("Train or eval dataframe is empty")
    tmax = pd.to_datetime(train_df[ts_col], utc=True).max()
    emin = pd.to_datetime(eval_df[ts_col], utc=True).min()
    if not (tmax < emin):
        raise AssertionError(f"Temporal leakage detected: train max {tmax} >= eval min {emin}")


def load_corridor_tables(con: duckdb.DuckDBPyConnection, corridors_json: Path) -> None:
    raw = json.loads(corridors_json.read_text(encoding="utf-8"))
    seg_rows = []
    for key, val in raw.get("segments", {}).items():
        a, b = key.split("|", 1)
        seg_rows.append((a, b, len(val["routes"]), val["corridor_id"], bool(val["is_interlocking"])))
    df_seg = pd.DataFrame(seg_rows, columns=["from_stop", "to_stop", "shared_count", "corridor_id", "is_interlocking"])
    con.register("_corridor_segs_df", df_seg)
    con.execute("CREATE OR REPLACE TEMP TABLE corridor_segs AS SELECT * FROM _corridor_segs_df")


def _load_weather_temp(con: duckdb.DuckDBPyConnection) -> None:
    con.execute("""
    CREATE OR REPLACE TEMP TABLE weather_ny AS
    SELECT
      CAST(ny_hour AS TIMESTAMP) AS ny_hour,
      temp_c, precip_mm, rain_mm, snow_cm, wind_kmh, weather_code
    FROM weather
    """)


def build_subway_features(
    con: duckdb.DuckDBPyConnection,
    corridors_json: Path,
    train_end_utc: str = "2026-11-27T00:00:00Z",
    eval_end_utc: str | None = None,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Builds leakage-free subway feature frames split strictly at train_end_utc."""
    load_corridor_tables(con, corridors_json)
    _load_weather_temp(con)

    # Strictly prior historical segment stats from obs BEFORE train_end_utc
    con.execute(f"""
    CREATE OR REPLACE TEMP TABLE sub_hist_prior AS
    WITH base AS (
      SELECT
        route,
        coalesce(dir, -1)::SMALLINT AS dir,
        from_stop,
        to_stop,
        (observed_at AT TIME ZONE 'America/New_York') AS ts_ny,
        seconds
      FROM obs
      WHERE system = 'subway'
        AND kind = 'travel'
        AND observed_at < TIMESTAMPTZ '{train_end_utc}'
    )
    SELECT
      route,
      dir,
      from_stop,
      to_stop,
      (CASE WHEN EXTRACT(isodow FROM ts_ny) <= 5 THEN 1 ELSE EXTRACT(isodow FROM ts_ny) END)::SMALLINT AS sched,
      ({BAND_CASE_SQL}) AS band,
      count(*)::INTEGER AS prior_n,
      quantile_cont(seconds, 0.5)::FLOAT AS prior_med_s,
      quantile_cont(seconds, 0.8)::FLOAT AS prior_p80_s
    FROM base
    GROUP BY 1, 2, 3, 4, 5, 6
    HAVING count(*) >= 3
    """)

    # Route-level baseline segment speed for causal 15-min rolling congestion ratio
    con.execute(f"""
    CREATE OR REPLACE TEMP TABLE route_15m_ratio AS
    WITH buckets AS (
      SELECT
        route,
        time_bucket(INTERVAL '15 minutes', observed_at) AS bkt,
        avg(seconds)::FLOAT AS avg_s
      FROM obs
      WHERE system = 'subway' AND kind = 'travel' AND seconds BETWEEN 15 AND 1800
      GROUP BY 1, 2
    ),
    base_avg AS (
      SELECT route, avg(seconds)::FLOAT AS base_s
      FROM obs
      WHERE system = 'subway' AND kind = 'travel' AND observed_at < TIMESTAMPTZ '{train_end_utc}' AND seconds BETWEEN 15 AND 1800
      GROUP BY 1
    )
    SELECT
      b.route,
      b.bkt,
      (b.avg_s / GREATEST(a.base_s, 1.0))::FLOAT AS obs_ratio
    FROM buckets b
    JOIN base_avg a USING (route)
    """)

    eval_filter = f"AND s.scored_at < TIMESTAMPTZ '{eval_end_utc}'" if eval_end_utc else ""
    sql = f"""
    WITH scored AS (
      SELECT
        s.*,
        (s.scored_at AT TIME ZONE 'America/New_York') AS ts_ny,
        time_bucket(INTERVAL '15 minutes', s.scored_at) - INTERVAL '15 minutes' AS prev_bkt
      FROM scores s
      WHERE s.system = 'subway'
        AND abs(s.err_base_s) <= 3600
        {eval_filter}
    ),
    enriched AS (
      SELECT
        s.scored_at,
        s.route,
        coalesce(s.dir, -1)::SMALLINT AS dir,
        s.from_stop,
        s.to_stop,
        s.legs,
        s.lead_s,
        ({LEAD_BUCKET_SQL.replace('lead_s', 's.lead_s')}) AS lead_bucket,
        s.actual_s,
        s.err_model_s,
        s.err_base_s,
        (-s.err_base_s)::FLOAT AS target_delta_s,
        coalesce(s.learned_n, 0)::INTEGER AS learned_n,
        coalesce(s.notice, false) AS notice,
        EXTRACT(hour FROM s.ts_ny)::SMALLINT AS hour,
        EXTRACT(isodow FROM s.ts_ny)::SMALLINT AS dow,
        (CASE WHEN EXTRACT(isodow FROM s.ts_ny) <= 5 THEN 1 ELSE EXTRACT(isodow FROM s.ts_ny) END)::SMALLINT AS sched,
        ({BAND_CASE_SQL.replace('ts_ny', 's.ts_ny')}) AS band,
        (EXTRACT(isodow FROM s.ts_ny) <= 5 AND (EXTRACT(hour FROM s.ts_ny) BETWEEN 7 AND 9 OR EXTRACT(hour FROM s.ts_ny) BETWEEN 16 AND 19))::INTEGER AS is_rush,
        coalesce(w.temp_c, 10.0)::FLOAT AS temp_c,
        coalesce(w.rain_mm, 0.0)::FLOAT AS rain_mm,
        coalesce(w.snow_cm, 0.0)::FLOAT AS snow_cm,
        coalesce(w.wind_kmh, 10.0)::FLOAT AS wind_kmh,
        coalesce(c.shared_count, 1)::INTEGER AS shared_routes_count,
        coalesce(c.is_interlocking, false)::INTEGER AS is_interlocking,
        coalesce(p.prior_n, 0)::INTEGER AS prior_n,
        coalesce(p.prior_med_s, 110.0)::FLOAT AS prior_med_s,
        coalesce(p.prior_p80_s - p.prior_med_s, 25.0)::FLOAT AS prior_spread_s,
        coalesce(r15.obs_ratio, 1.0)::FLOAT AS lagged_route_ratio_15m
      FROM scored s
      LEFT JOIN weather_ny w ON w.ny_hour = date_trunc('hour', s.ts_ny)
      LEFT JOIN corridor_segs c ON c.from_stop = s.from_stop AND c.to_stop = s.to_stop
      LEFT JOIN sub_hist_prior p
        ON p.route = s.route
        AND p.dir = coalesce(s.dir, -1)::SMALLINT
        AND p.from_stop = s.from_stop
        AND p.to_stop = s.to_stop
        AND p.sched = (CASE WHEN EXTRACT(isodow FROM s.ts_ny) <= 5 THEN 1 ELSE EXTRACT(isodow FROM s.ts_ny) END)::SMALLINT
        AND p.band = ({BAND_CASE_SQL.replace('ts_ny', 's.ts_ny')})
      LEFT JOIN route_15m_ratio r15 ON r15.route = s.route AND r15.bkt = s.prev_bkt
    )
    SELECT * FROM enriched ORDER BY scored_at
    """
    df = con.execute(sql).df()
    cutoff = pd.Timestamp(train_end_utc)
    ts = pd.to_datetime(df["scored_at"], utc=True)
    train_df = df[ts < cutoff].reset_index(drop=True)
    eval_df = df[ts >= cutoff].reset_index(drop=True)
    assert_temporal_split(train_df, eval_df)
    return train_df, eval_df


def build_bus_features(
    con: duckdb.DuckDBPyConnection,
    train_end_utc: str = "2026-11-27T00:00:00Z",
    eval_end_utc: str | None = None,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Builds leakage-free bus feature frames using ONLY unbiased kind='travel' samples and MTA route speeds."""
    _load_weather_temp(con)

    # Extract unbiased kind='travel' bus medians directly from archived DuckLake samples
    con.execute("""
    CREATE OR REPLACE TEMP TABLE bus_travel_priors AS
    WITH flat AS (
      SELECT
        route,
        coalesce(dir, -1)::SMALLINT AS dir,
        from_stop,
        to_stop,
        (CASE WHEN dow <= 5 THEN 1 ELSE dow END)::SMALLINT AS sched,
        (CASE
          WHEN hour <= 4 THEN 0 WHEN hour <= 6 THEN 5 WHEN hour <= 9 THEN 7
          WHEN hour <= 15 THEN 10 WHEN hour <= 19 THEN 16 ELSE 20
        END)::SMALLINT AS band,
        UNNEST(from_json(samples_json, '["FLOAT"]')) AS sec
      FROM bus_samples
      WHERE kind = 'travel'
    )
    SELECT
      route, dir, from_stop, to_stop, sched, band,
      count(*)::INTEGER AS bus_travel_n,
      quantile_cont(sec, 0.5)::FLOAT AS bus_travel_med_s
    FROM flat
    GROUP BY 1, 2, 3, 4, 5, 6
    """)

    con.execute("""
    CREATE OR REPLACE TEMP TABLE mta_bus_route_priors AS
    SELECT
      upper(route) AS route,
      (CASE WHEN sched <= 5 THEN 1 ELSE sched END)::SMALLINT AS sched,
      hour::SMALLINT AS hour,
      avg(avg_s)::FLOAT AS mta_avg_leg_s,
      avg(distance_m / GREATEST(avg_s, 1.0))::FLOAT AS mta_speed_mps
    FROM mta_bus_speeds
    WHERE avg_s > 0 AND distance_m > 0
    GROUP BY 1, 2, 3
    """)

    eval_filter = f"AND s.scored_at < TIMESTAMPTZ '{eval_end_utc}'" if eval_end_utc else ""
    sql = f"""
    WITH scored AS (
      SELECT
        s.*,
        (s.scored_at AT TIME ZONE 'America/New_York') AS ts_ny
      FROM scores s
      WHERE s.system = 'bus'
        AND abs(s.err_base_s) <= 3600
        {eval_filter}
    ),
    enriched AS (
      SELECT
        s.scored_at,
        upper(s.route) AS route,
        coalesce(s.dir, -1)::SMALLINT AS dir,
        s.from_stop,
        s.to_stop,
        s.legs,
        s.lead_s,
        ({LEAD_BUCKET_SQL.replace('lead_s', 's.lead_s')}) AS lead_bucket,
        s.actual_s,
        s.err_model_s,
        s.err_base_s,
        (-s.err_base_s)::FLOAT AS target_delta_s,
        coalesce(s.learned_n, 0)::INTEGER AS learned_n,
        coalesce(s.notice, false)::INTEGER AS notice,
        (s.traffic IS NOT NULL)::INTEGER AS traffic_known,
        coalesce(s.traffic, -1)::SMALLINT AS traffic_level,
        EXTRACT(hour FROM s.ts_ny)::SMALLINT AS hour,
        EXTRACT(isodow FROM s.ts_ny)::SMALLINT AS dow,
        (CASE WHEN EXTRACT(isodow FROM s.ts_ny) <= 5 THEN 1 ELSE EXTRACT(isodow FROM s.ts_ny) END)::SMALLINT AS sched,
        ({BAND_CASE_SQL.replace('ts_ny', 's.ts_ny')}) AS band,
        (EXTRACT(isodow FROM s.ts_ny) <= 5 AND (EXTRACT(hour FROM s.ts_ny) BETWEEN 7 AND 9 OR EXTRACT(hour FROM s.ts_ny) BETWEEN 16 AND 19))::INTEGER AS is_rush,
        coalesce(w.temp_c, 10.0)::FLOAT AS temp_c,
        coalesce(w.rain_mm, 0.0)::FLOAT AS rain_mm,
        coalesce(w.snow_cm, 0.0)::FLOAT AS snow_cm,
        coalesce(w.wind_kmh, 10.0)::FLOAT AS wind_kmh,
        coalesce(bp.bus_travel_n, 0)::INTEGER AS bus_travel_n,
        coalesce(bp.bus_travel_med_s, 70.0)::FLOAT AS bus_travel_med_s,
        coalesce(mp.mta_avg_leg_s, 70.0)::FLOAT AS mta_avg_leg_s,
        coalesce(mp.mta_speed_mps, 5.2)::FLOAT AS mta_speed_mps,
        coalesce((SELECT count(*)::INTEGER FROM street_events se WHERE se.kind IN ('closure', 'fair', 'market') AND se.start_at <= s.scored_at AND (se.end_at IS NULL OR se.end_at >= s.scored_at)), 0)::INTEGER AS active_street_closures
      FROM scored s
      LEFT JOIN weather_ny w ON w.ny_hour = date_trunc('hour', s.ts_ny)
      LEFT JOIN bus_travel_priors bp
        ON bp.route = upper(s.route)
        AND bp.dir = coalesce(s.dir, -1)::SMALLINT
        AND bp.from_stop = s.from_stop
        AND bp.to_stop = s.to_stop
        AND bp.sched = (CASE WHEN EXTRACT(isodow FROM s.ts_ny) <= 5 THEN 1 ELSE EXTRACT(isodow FROM s.ts_ny) END)::SMALLINT
        AND bp.band = ({BAND_CASE_SQL.replace('ts_ny', 's.ts_ny')})
      LEFT JOIN mta_bus_route_priors mp
        ON mp.route = upper(s.route)
        AND mp.sched = (CASE WHEN EXTRACT(isodow FROM s.ts_ny) <= 5 THEN 1 ELSE EXTRACT(isodow FROM s.ts_ny) END)::SMALLINT
        AND mp.hour = EXTRACT(hour FROM s.ts_ny)::SMALLINT
    )
    SELECT * FROM enriched ORDER BY scored_at
    """
    df = con.execute(sql).df()
    cutoff = pd.Timestamp(train_end_utc)
    ts = pd.to_datetime(df["scored_at"], utc=True)
    train_df = df[ts < cutoff].reset_index(drop=True)
    eval_df = df[ts >= cutoff].reset_index(drop=True)
    assert_temporal_split(train_df, eval_df)
    return train_df, eval_df
