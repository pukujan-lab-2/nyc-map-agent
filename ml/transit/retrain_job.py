"""Weekly closed-loop DuckLake sync, retraining, multi-leg holdout gate, and safe promotion job."""

from __future__ import annotations

import argparse
from collections.abc import Callable
import ctypes
from datetime import datetime, timedelta, timezone
import gc
import json
import os
from pathlib import Path
import resource
import sys
import tempfile
import time
from typing import Any
import urllib.error
import urllib.request

import duckdb
import pandas as pd

from .backfill_mta import (
    ensure_borough_weather,
    fetch_311_flood_history,
    fetch_bus_camera_routes,
    fetch_bus_seasonal,
    fetch_bus_street_context,
    fetch_elevator_inventory,
    fetch_flood_zones,
    fetch_floodnet_history,
    fetch_subway_delays,
)
from .changepoints import analyze_corridors
from .elevators import fit_elevator_survival
from .gate import run_gate
from .lake import (
    DEFAULT_LAKE_DIR,
    OctoConfig,
    configure_duckdb,
    open_lake_connection,
    optional_lake_paths,
    register_parquet_part,
)
from .publish import publish_all, record_retrain_run, sql_query
from .train_ml import run_training_pipeline

MTA_ELEVATORS_URL = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene.json"


def compute_train_cutoff(
    scored_at: pd.Timestamp | str | pd.Series | pd.DataFrame,
    eval_days: int = 5,
    min_eval_rows: int = 30_000,
) -> str:
    """Computes leakage-free holdout cutoff, falling back to 80th percentile after outage gaps."""
    if isinstance(scored_at, pd.DataFrame):
        series = pd.to_datetime(scored_at["scored_at"], utc=True)
    elif isinstance(scored_at, pd.Series):
        series = pd.to_datetime(scored_at, utc=True)
    else:
        ts = pd.Timestamp(scored_at)
        ts = ts.tz_localize("UTC") if ts.tzinfo is None else ts.tz_convert("UTC")
        cutoff = (ts - timedelta(days=eval_days)).replace(minute=0, second=0, microsecond=0)
        return cutoff.isoformat().replace("+00:00", "Z")

    max_ts = series.max()
    min_ts = series.min()
    candidate = (max_ts - timedelta(days=eval_days)).replace(minute=0, second=0, microsecond=0)
    ev = series[series >= candidate]
    ev_days = int(ev.dt.date.nunique()) if not ev.empty else 0
    if len(ev) < min_eval_rows or ev_days < 2:
        q80 = pd.Timestamp(series.quantile(0.80))
        q80 = q80.tz_localize("UTC") if q80.tzinfo is None else q80.tz_convert("UTC")
        candidate = q80.replace(minute=0, second=0, microsecond=0)
        if candidate >= max_ts:
            candidate = (max_ts - timedelta(hours=1)).replace(minute=0, second=0, microsecond=0)
        if candidate <= min_ts:
            candidate = min_ts + (max_ts - min_ts) / 2
    return candidate.isoformat().replace("+00:00", "Z")


def normalize_elevator_rows(items: list[dict[str, Any]]) -> pd.DataFrame:
    """Converts MTA nyct_ene.json records into the canonical elevator_outages schema."""
    rows = []
    for r in items:
        eq_id = str(r.get("equipment") or r.get("equipment_id") or "").strip()
        if not eq_id:
            continue
        is_up = r.get("isupcomingoutage") == "Y" or bool(r.get("is_upcoming"))
        rows.append({
            "equipment_id": eq_id,
            "station": str(r.get("station") or ""),
            "borough": str(r.get("borough") or ""),
            "trainno": str(r.get("trainno") or ""),
            "equipmenttype": str(r.get("equipmenttype") or "EL"),
            "serving": str(r.get("serving") or ""),
            "ada": r.get("ADA") == "Y" or bool(r.get("ada")),
            "redundant": int(r.get("redundant") or 0) > 0,
            "is_upcoming": bool(is_up),
            "is_active": bool(not is_up),
            "outagedate": str(r.get("outagedate") or ""),
            "estimatedreturntoservice": str(r.get("estimatedreturntoservice") or ""),
            "reason": str(r.get("reason") or ""),
        })
    return pd.DataFrame(rows)


def _fetch_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _write_zstd_parquet(df: pd.DataFrame, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.parquet")
    df.to_parquet(tmp, index=False, compression="zstd")
    tmp.replace(path)


def _non_empty_concat(frames: list[pd.DataFrame]) -> pd.DataFrame:
    valid = [df for df in frames if df is not None and not df.empty]
    if not valid:
        return pd.DataFrame()
    return pd.concat(valid, ignore_index=True)


def _ducklake_sql_type(dtype: Any) -> str:
    if pd.api.types.is_datetime64_any_dtype(dtype):
        return "TIMESTAMP"
    if pd.api.types.is_bool_dtype(dtype):
        return "BOOLEAN"
    if pd.api.types.is_integer_dtype(dtype):
        return "BIGINT"
    if pd.api.types.is_float_dtype(dtype):
        return "DOUBLE"
    return "VARCHAR"


def _query_time_slices(
    cfg: OctoConfig,
    sql: str,
    t_start: pd.Timestamp,
    t_end: pd.Timestamp,
    initial_step: timedelta,
    min_step: timedelta = timedelta(minutes=5),
    row_limit: int = 50_000,
    query_fn: Callable[[OctoConfig, str, list[Any], int], dict[str, Any]] = sql_query,
) -> list[pd.DataFrame]:
    """Fetches [t_start, t_end] cleanly, bisecting any truncated window so zero rows drop."""
    out: list[pd.DataFrame] = []
    windows: list[tuple[pd.Timestamp, pd.Timestamp]] = []
    cur = t_start
    while cur <= t_end:
        nxt = min(cur + initial_step, t_end + timedelta(microseconds=1))
        windows.append((cur, nxt))
        cur = nxt

    while windows:
        lo, hi = windows.pop(0)
        res = query_fn(cfg, sql, [lo.isoformat(), hi.isoformat()], row_limit)
        rows = res.get("rows") or []
        truncated = bool(res.get("truncated")) or len(rows) >= row_limit
        if truncated and (hi - lo) > min_step:
            mid = lo + (hi - lo) / 2
            windows.insert(0, (mid, hi))
            windows.insert(0, (lo, mid))
            continue
        if rows:
            out.append(pd.DataFrame(rows))
    return out


def _sync_scores(cfg: OctoConfig, out_path: Path, keep_days: int) -> pd.DataFrame:
    existing = pd.read_parquet(out_path) if out_path.exists() else pd.DataFrame()
    bounds = sql_query(
        cfg,
        "SELECT min(scored_at)::text AS lo, max(scored_at)::text AS hi FROM raw.transit_prediction_scores",
    )["rows"]
    hi_str = bounds[0]["hi"] if bounds and bounds[0].get("hi") else None
    lo_str = bounds[0]["lo"] if bounds and bounds[0].get("lo") else None
    if not hi_str or not lo_str:
        return existing

    t_end = pd.Timestamp(hi_str)
    t_end = t_end.tz_localize("UTC") if t_end.tzinfo is None else t_end.tz_convert("UTC")

    if not existing.empty:
        t_start = pd.to_datetime(existing["scored_at"], utc=True).max() - timedelta(hours=1)
    else:
        floor_ts = pd.Timestamp(datetime.now(timezone.utc) - timedelta(days=keep_days))
        db_lo = pd.Timestamp(lo_str)
        db_lo = db_lo.tz_localize("UTC") if db_lo.tzinfo is None else db_lo.tz_convert("UTC")
        t_start = max(floor_ts, db_lo)

    sql = """
      SELECT scored_at, system, route, dir, from_stop, to_stop, legs, lead_s,
             actual_s, err_model_s, err_base_s, learned_n, truth, notice, weather, traffic
      FROM raw.transit_prediction_scores
      WHERE scored_at >= $1::timestamptz AND scored_at < $2::timestamptz
    """
    new_chunks = _query_time_slices(cfg, sql, t_start, t_end, initial_step=timedelta(hours=6))
    merged = _non_empty_concat([existing, *new_chunks])
    if merged.empty:
        raise RuntimeError("No scores returned from Octo Postgres")

    merged["scored_at"] = pd.to_datetime(merged["scored_at"], utc=True)
    merged = merged.drop_duplicates(subset=["scored_at", "system", "route", "from_stop", "to_stop", "legs"])
    cutoff = pd.Timestamp(datetime.now(timezone.utc) - timedelta(days=keep_days))
    merged = merged[merged["scored_at"] >= cutoff].sort_values("scored_at").reset_index(drop=True)
    _write_zstd_parquet(merged, out_path)

    if new_chunks:
        try:
            inc = _non_empty_concat(new_chunks)
            inc["scored_at"] = pd.to_datetime(inc["scored_at"], utc=True)
            with tempfile.NamedTemporaryFile(suffix=".parquet") as tf:
                inc.to_parquet(tf.name, index=False, compression="zstd")
                schema = [{"name": c, "type": _ducklake_sql_type(inc[c].dtype)} for c in inc.columns]
                part = datetime.now(timezone.utc).strftime("%Y-%m-%d")
                try:
                    register_parquet_part(cfg, "transit-prediction-scores-inc", Path(tf.name), schema, "retrain-job", part, append=True)
                except urllib.error.HTTPError as exc:
                    if exc.code == 404:
                        register_parquet_part(cfg, "transit-prediction-scores-inc", Path(tf.name), schema, "retrain-job", part, append=False)
                    elif exc.code == 409:
                        print(f"retrain_job: DuckLake partition {part} already exists for today; skipping append")
                    else:
                        raise
        except Exception as exc:
            print(f"retrain_job: soft warning appending DuckLake scores snapshot: {exc}")
    return merged


def _max_rss_mb() -> float:
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    # Linux reports KB; macOS reports bytes.
    return rss / (1024.0 * 1024.0) if sys.platform == "darwin" else rss / 1024.0


def _release_memory() -> None:
    """Reclaims Python cyclic garbage and asks glibc on Linux to return freed heap arenas."""
    gc.collect()
    if sys.platform.startswith("linux"):
        try:
            ctypes.CDLL("libc.so.6").malloc_trim(0)
        except Exception:
            pass


def _log_stage(stage: str, started_at: float) -> None:
    print(
        f"retrain_job: {stage} ({time.monotonic() - started_at:.1f}s, max_rss={_max_rss_mb():.1f}MB)",
        flush=True,
    )


def _quote_sql_path(path: Path) -> str:
    return str(path).replace("'", "''")


def _sync_obs(cfg: OctoConfig, out_path: Path, obs_days: int = 14) -> None:
    t_end_row = sql_query(
        cfg,
        "SELECT min(observed_at)::text AS lo, max(observed_at)::text AS hi FROM raw.transit_segment_obs WHERE system = 'subway' AND kind = 'travel'",
    )["rows"]
    hi_str = t_end_row[0]["hi"] if t_end_row and t_end_row[0].get("hi") else None
    if not hi_str:
        return
    t_end = pd.Timestamp(hi_str)
    t_end = t_end.tz_localize("UTC") if t_end.tzinfo is None else t_end.tz_convert("UTC")

    existing_max: pd.Timestamp | None = None
    tmp_dir = out_path.parent / ".duckdb-tmp"
    if out_path.exists():
        con = configure_duckdb(duckdb.connect(":memory:"), temp_dir=tmp_dir, memory_limit="1GB", threads=2)
        try:
            row = con.execute(f"SELECT max(observed_at) FROM read_parquet('{_quote_sql_path(out_path)}')").fetchone()
            if row and row[0] is not None:
                ts = pd.Timestamp(row[0])
                existing_max = ts.tz_localize("UTC") if ts.tzinfo is None else ts.tz_convert("UTC")
        finally:
            con.close()

    if existing_max is not None:
        t_start = existing_max - timedelta(hours=1)
    else:
        t_start = pd.Timestamp(datetime.now(timezone.utc) - timedelta(days=obs_days))

    sql = """
      SELECT observed_at, system, route, dir, from_stop, to_stop, kind, seconds
      FROM raw.transit_segment_obs
      WHERE system = 'subway' AND kind = 'travel'
        AND observed_at >= $1::timestamptz AND observed_at < $2::timestamptz
    """
    new_chunks = _query_time_slices(cfg, sql, t_start, t_end, initial_step=timedelta(hours=4))
    delta_df = _non_empty_concat(new_chunks)
    new_chunks.clear()
    if delta_df.empty and out_path.exists():
        _release_memory()
        return
    if delta_df.empty:
        return

    delta_df["observed_at"] = pd.to_datetime(delta_df["observed_at"], utc=True)
    for int_col in ("dir", "seconds"):
        if int_col in delta_df.columns:
            delta_df[int_col] = pd.to_numeric(delta_df[int_col], errors="coerce").astype("Int64")

    keep_cut = pd.Timestamp(datetime.now(timezone.utc) - timedelta(days=obs_days))
    delta_path = out_path.with_suffix(".delta.parquet")
    tmp_path = out_path.with_suffix(".tmp.parquet")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    con: duckdb.DuckDBPyConnection | None = None
    try:
        delta_df.to_parquet(delta_path, index=False, compression="zstd")
        del delta_df
        _release_memory()

        con = configure_duckdb(duckdb.connect(":memory:"), temp_dir=tmp_dir, memory_limit="1GB", threads=2)
        src_parts = [
            f"""
            SELECT observed_at::TIMESTAMPTZ_NS AS observed_at,
                   system::VARCHAR AS system,
                   route::VARCHAR AS route,
                   dir::BIGINT AS dir,
                   from_stop::VARCHAR AS from_stop,
                   to_stop::VARCHAR AS to_stop,
                   kind::VARCHAR AS kind,
                   seconds::BIGINT AS seconds,
                   1 AS _prio
            FROM read_parquet('{_quote_sql_path(delta_path)}')
            """
        ]
        if out_path.exists():
            src_parts.insert(
                0,
                f"""
                SELECT observed_at::TIMESTAMPTZ_NS AS observed_at,
                       system::VARCHAR AS system,
                       route::VARCHAR AS route,
                       dir::BIGINT AS dir,
                       from_stop::VARCHAR AS from_stop,
                       to_stop::VARCHAR AS to_stop,
                       kind::VARCHAR AS kind,
                       seconds::BIGINT AS seconds,
                       0 AS _prio
                FROM read_parquet('{_quote_sql_path(out_path)}')
                """,
            )
        union_sql = " UNION ALL ".join(src_parts)
        cut_iso = keep_cut.isoformat()
        con.execute(
            f"""
            COPY (
              SELECT observed_at, system, route, dir, from_stop, to_stop, kind, seconds
              FROM (
                SELECT *
                FROM ({union_sql})
                WHERE observed_at >= TIMESTAMPTZ '{cut_iso}'
                QUALIFY row_number() OVER (
                  PARTITION BY observed_at, route, dir, from_stop, to_stop
                  ORDER BY _prio DESC
                ) = 1
              )
              ORDER BY observed_at
            ) TO '{_quote_sql_path(tmp_path)}' (FORMAT PARQUET, COMPRESSION ZSTD)
            """
        )
        tmp_path.replace(out_path)
    finally:
        if con is not None:
            con.close()
        for p in (delta_path, tmp_path):
            if p.exists():
                p.unlink(missing_ok=True)
        _release_memory()


def _sync_bus_samples(cfg: OctoConfig, out_path: Path) -> None:
    has_existing = out_path.exists()
    new_chunks: list[pd.DataFrame] = []
    if has_existing:
        for dow in range(1, 8):
            res = sql_query(
                cfg,
                """SELECT route, dir, from_stop, to_stop, kind, dow, hour,
                          array_to_json(samples)::text AS samples_json
                   FROM raw.transit_bus_segment_samples
                   WHERE kind = 'travel' AND dow = $1
                     AND updated_at >= now() - interval '8 days'""",
                [dow],
            )
            if res.get("rows"):
                new_chunks.append(pd.DataFrame(res["rows"]))
    else:
        base_sql = """
          SELECT route, dir, from_stop, to_stop, kind, dow, hour,
                 array_to_json(samples)::text AS samples_json
          FROM raw.transit_bus_segment_samples
          WHERE kind = 'travel' AND dow = $1 AND hour = $2
        """
        for dow in range(1, 8):
            for hr in range(24):
                res = sql_query(cfg, base_sql, [dow, hr])
                rows = res.get("rows") or []
                if bool(res.get("truncated")) or len(rows) >= 50_000:
                    for dir_clause in ("dir = 0", "dir = 1", "(dir IS NULL OR dir NOT IN (0, 1))"):
                        sub = sql_query(cfg, f"{base_sql} AND {dir_clause}", [dow, hr])
                        if sub.get("rows"):
                            new_chunks.append(pd.DataFrame(sub["rows"]))
                elif rows:
                    new_chunks.append(pd.DataFrame(rows))

    delta_df = _non_empty_concat(new_chunks)
    new_chunks.clear()
    if delta_df.empty:
        _release_memory()
        return

    for int_col in ("dir", "dow", "hour"):
        if int_col in delta_df.columns:
            delta_df[int_col] = pd.to_numeric(delta_df[int_col], errors="coerce").astype("Int64")

    tmp_dir = out_path.parent / ".duckdb-tmp"
    delta_path = out_path.with_suffix(".delta.parquet")
    tmp_path = out_path.with_suffix(".tmp.parquet")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    con: duckdb.DuckDBPyConnection | None = None
    try:
        delta_df.to_parquet(delta_path, index=False, compression="zstd")
        del delta_df
        _release_memory()

        con = configure_duckdb(duckdb.connect(":memory:"), temp_dir=tmp_dir, memory_limit="1GB", threads=2)
        src_parts = [
            f"""
            SELECT route::VARCHAR AS route,
                   dir::BIGINT AS dir,
                   from_stop::VARCHAR AS from_stop,
                   to_stop::VARCHAR AS to_stop,
                   kind::VARCHAR AS kind,
                   dow::BIGINT AS dow,
                   hour::BIGINT AS hour,
                   samples_json::VARCHAR AS samples_json,
                   1 AS _prio
            FROM read_parquet('{_quote_sql_path(delta_path)}')
            """
        ]
        if has_existing:
            src_parts.insert(
                0,
                f"""
                SELECT route::VARCHAR AS route,
                       dir::BIGINT AS dir,
                       from_stop::VARCHAR AS from_stop,
                       to_stop::VARCHAR AS to_stop,
                       kind::VARCHAR AS kind,
                       dow::BIGINT AS dow,
                       hour::BIGINT AS hour,
                       samples_json::VARCHAR AS samples_json,
                       0 AS _prio
                FROM read_parquet('{_quote_sql_path(out_path)}')
                """,
            )
        union_sql = " UNION ALL ".join(src_parts)
        con.execute(
            f"""
            COPY (
              SELECT route, dir, from_stop, to_stop, kind, dow, hour, samples_json
              FROM ({union_sql})
              QUALIFY row_number() OVER (
                PARTITION BY route, dir, from_stop, to_stop, kind, dow, hour
                ORDER BY _prio DESC
              ) = 1
            ) TO '{_quote_sql_path(tmp_path)}' (FORMAT PARQUET, COMPRESSION ZSTD)
            """
        )
        tmp_path.replace(out_path)
    finally:
        if con is not None:
            con.close()
        for p in (delta_path, tmp_path):
            if p.exists():
                p.unlink(missing_ok=True)
        _release_memory()


def _sync_context_tables(cfg: OctoConfig, lake_dir: Path, min_score_ts: pd.Timestamp) -> None:
    # 1. Street events
    ev_rows = sql_query(cfg, "SELECT kind, start_at, end_at FROM core.street_events").get("rows") or []
    ev_df = pd.DataFrame(ev_rows) if ev_rows else pd.DataFrame(columns=["kind", "start_at", "end_at"])
    if not ev_df.empty:
        ev_df["start_at"] = pd.to_datetime(ev_df["start_at"], utc=True)
        ev_df["end_at"] = pd.to_datetime(ev_df["end_at"], utc=True)
    _write_zstd_parquet(ev_df, lake_dir / "nyc-street-events.parquet")

    # 2. MTA Bus Speeds (fetch route batches cleanly under 50k limit)
    rt_rows = sql_query(cfg, "SELECT DISTINCT route FROM raw.mta_bus_segment_speeds ORDER BY route").get("rows") or []
    routes = [r["route"] for r in rt_rows]
    spd_chunks: list[pd.DataFrame] = []
    for i in range(0, len(routes), 15):
        batch = routes[i : i + 15]
        r_spd = sql_query(
            cfg,
            "SELECT route, sched, hour, avg_s, distance_m FROM raw.mta_bus_segment_speeds WHERE route = ANY($1::text[])",
            [batch],
        ).get("rows") or []
        if r_spd:
            spd_chunks.append(pd.DataFrame(r_spd))
    spd_df = _non_empty_concat(spd_chunks)
    if spd_df.empty:
        spd_df = pd.DataFrame(columns=["route", "sched", "hour", "avg_s", "distance_m"])
    _write_zstd_parquet(spd_df, lake_dir / "mta-bus-segment-speeds.parquet")

    # 3. Open-Meteo Archive + recent Forecast weather
    start_d = (min_score_ts - timedelta(days=2)).strftime("%Y-%m-%d")
    arch_end = (datetime.now(timezone.utc) - timedelta(days=2)).strftime("%Y-%m-%d")
    w_frames: list[pd.DataFrame] = []
    for url in [
        f"https://archive-api.open-meteo.com/v1/archive?latitude=40.7128&longitude=-74.0060&start_date={start_d}&end_date={arch_end}&hourly=temperature_2m,precipitation,rain,snowfall,wind_speed_10m,weather_code&timezone=America%2FNew_York",
        "https://api.open-meteo.com/v1/forecast?latitude=40.7128&longitude=-74.0060&past_days=3&forecast_days=1&hourly=temperature_2m,precipitation,rain,snowfall,wind_speed_10m,weather_code&timezone=America%2FNew_York",
    ]:
        try:
            payload = _fetch_json(url)
            h = payload.get("hourly") or {}
            if h.get("time"):
                w_frames.append(pd.DataFrame({
                    "ny_hour": h["time"],
                    "temp_c": h["temperature_2m"],
                    "precip_mm": h["precipitation"],
                    "rain_mm": h["rain"],
                    "snow_cm": h["snowfall"],
                    "wind_kmh": h["wind_speed_10m"],
                    "weather_code": h["weather_code"],
                }))
        except Exception as exc:
            print(f"retrain_job: soft warning fetching weather ({url[:48]}): {exc}")
    w_path = lake_dir / "nyc-weather-hourly.parquet"
    if w_frames:
        w_df = _non_empty_concat(w_frames).drop_duplicates(subset=["ny_hour"], keep="last")
        w_df["ny_hour"] = pd.to_datetime(w_df["ny_hour"])
        _write_zstd_parquet(w_df, w_path)
    elif not w_path.exists():
        _write_zstd_parquet(pd.DataFrame(columns=["ny_hour", "temp_c", "precip_mm", "rain_mm", "snow_cm", "wind_kmh", "weather_code"]), w_path)

    # 4. MTA Elevator Outages merged with accumulated outage history
    el_path = lake_dir / "nyc-elevator-outages.parquet"
    existing_el = pd.read_parquet(el_path) if el_path.exists() else pd.DataFrame()
    try:
        raw_el = _fetch_json(MTA_ELEVATORS_URL)
        fresh_el = normalize_elevator_rows(raw_el if isinstance(raw_el, list) else [])
    except Exception as exc:
        print(f"retrain_job: soft warning fetching MTA elevators: {exc}")
        fresh_el = pd.DataFrame()
    merged_el = _non_empty_concat([existing_el, fresh_el])
    if not merged_el.empty:
        merged_el = merged_el.drop_duplicates(subset=["equipment_id", "outagedate", "is_upcoming"], keep="last")
        _write_zstd_parquet(merged_el, el_path)

    # 5. Refresh 5-borough Open-Meteo weather + weekly Open NY seasonal/flood snapshots
    try:
        end_d = datetime.now(timezone.utc).date()
        ensure_borough_weather(lake_dir, min_score_ts.date() - timedelta(days=2), end_d)
    except Exception as exc:
        print(f"retrain_job: soft warning refreshing borough weather: {exc}")

    now_s = datetime.now(timezone.utc).timestamp()
    for fname, max_age_days, fn in (
        ("mta-bus-segment-speeds-seasonal.parquet", 30, lambda: fetch_bus_seasonal(lake_dir)),
        ("mta-elevator-inventory.parquet", 7, lambda: fetch_elevator_inventory(lake_dir)),
        ("mta-subway-delays.parquet", 7, lambda: fetch_subway_delays(lake_dir)),
        ("nyc-stop-flood-risk.parquet", 30, lambda: fetch_flood_zones(lake_dir)),
        ("nyc-floodnet-events.parquet", 7, lambda: fetch_floodnet_history(lake_dir)),
        ("nyc-311-flood-events.parquet", 30, lambda: fetch_311_flood_history(lake_dir, years=5)),
        ("nyc-bus-camera-routes.parquet", 7, lambda: fetch_bus_camera_routes(lake_dir)),
        ("nyc-bus-street-context.parquet", 30, lambda: fetch_bus_street_context(lake_dir)),
    ):
        p = lake_dir / fname
        if (not p.exists()) or ((now_s - p.stat().st_mtime) > max_age_days * 86_400):
            t_ref = time.monotonic()
            try:
                fn()
                _log_stage(f"refreshed {fname}", t_ref)
            except Exception as exc:
                print(f"retrain_job: soft warning refreshing {fname}: {exc}", flush=True)
            finally:
                _release_memory()


def run_retrain_job(lake_dir: Path, publish: bool = False, days: int = 35, eval_days: int = 5) -> dict[str, Any]:
    os.environ.setdefault("OMP_NUM_THREADS", "4")
    os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
    cfg = OctoConfig.from_env()
    lake_dir.mkdir(parents=True, exist_ok=True)
    run_id = f"run-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}"

    t0 = time.monotonic()
    scores_df = _sync_scores(cfg, lake_dir / "scores_full.parquet", keep_days=days)
    min_ts = pd.to_datetime(scores_df["scored_at"], utc=True).min()
    cutoff_utc = compute_train_cutoff(scores_df["scored_at"], eval_days=eval_days)
    del scores_df
    _release_memory()
    _log_stage("sync scores complete", t0)

    t_obs = time.monotonic()
    _sync_obs(cfg, lake_dir / "obs.parquet", obs_days=min(days, 21))
    _log_stage("sync obs complete", t_obs)

    t_bus = time.monotonic()
    _sync_bus_samples(cfg, lake_dir / "bus_samples.parquet")
    _log_stage("sync bus_samples complete", t_bus)

    t_ctx = time.monotonic()
    _sync_context_tables(cfg, lake_dir, min_ts)
    _log_stage("sync context complete", t_ctx)

    pkg_dir = Path(__file__).resolve().parent
    artifacts = pkg_dir / "artifacts"
    corridors_json = artifacts / "corridors.json"

    con: duckdb.DuckDBPyConnection = open_lake_connection(lake_dir)
    try:
        t_train = time.monotonic()
        train_res = run_training_pipeline(con, corridors_json, artifacts, train_end_utc=cutoff_utc)
        _release_memory()
        _log_stage("training pipeline complete", t_train)

        report = run_gate(train_res, artifacts)
        _log_stage("holdout gate complete", t_train)

        t_cor = time.monotonic()
        corridor_obj = analyze_corridors(con)
        (artifacts / "corridor_status.json").write_text(json.dumps(corridor_obj, indent=2) + "\n", encoding="utf-8")

        df_el = con.execute("SELECT * FROM elevator_outages").df()
        df_inv = con.execute("SELECT * FROM mta_elevator_inventory").df()
        el_obj = fit_elevator_survival(df_el, df_inventory=df_inv)
        (artifacts / "elevator_risk.json").write_text(json.dumps(el_obj, indent=2) + "\n", encoding="utf-8")
        del df_el, df_inv
        _log_stage("corridors and elevators complete", t_cor)

        seasonal_sources: dict[str, Any] = {}
        for k, p in optional_lake_paths(lake_dir).items():
            if p.exists():
                try:
                    seasonal_sources[k] = int(con.execute(f"SELECT count(*) FROM {k}").fetchone()[0])
                except Exception:
                    seasonal_sources[k] = 0
    finally:
        con.close()
        _release_memory()

    pub_res: dict[str, Any] | None = None
    promoted_systems = [
        s for s in ("subway", "bus")
        if (report.get("systems") or {}).get(s, {}).get("promoted")
    ]
    promoted = bool(promoted_systems)
    if publish and promoted:
        t_pub = time.monotonic()
        pub_res = publish_all(artifacts, cfg)
        _log_stage(f"published {', '.join(promoted_systems)}", t_pub)
    elif publish:
        print("retrain_job: holdout gate rejected candidate; keeping active model unchanged", flush=True)

    try:
        notes = (
            f"promoted via closed-loop holdout gate ({', '.join(promoted_systems)})"
            if pub_res
            else ("holdout gate rejected candidate" if publish else "dry-run evaluation only")
        )
        record_retrain_run(
            cfg,
            run_id=run_id,
            train_end_utc=cutoff_utc,
            eval_report=report,
            promoted=promoted,
            version_id=pub_res["version_id"] if pub_res else None,
            seasonal_sources=seasonal_sources,
            notes=notes,
        )
    except Exception as exc:
        print(f"retrain_job: soft warning recording retrain run audit: {exc}", flush=True)

    _log_stage("job finished", t0)
    return {"run_id": run_id, "train_end_utc": cutoff_utc, "eval_report": report, "published": pub_res}


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(line_buffering=True)
    parser = argparse.ArgumentParser(description="Automated transit ML sync, retrain, holdout gate, and publish")
    parser.add_argument("--lake-dir", type=Path, default=DEFAULT_LAKE_DIR)
    parser.add_argument("--publish", action="store_true")
    parser.add_argument("--days", type=int, default=35)
    parser.add_argument("--eval-days", type=int, default=5)
    args = parser.parse_args()

    out = run_retrain_job(args.lake_dir, publish=args.publish, days=args.days, eval_days=args.eval_days)
    rep = out["eval_report"]
    promoted_systems = [
        s for s in ("subway", "bus")
        if (rep.get("systems") or {}).get(s, {}).get("promoted")
    ]
    print(json.dumps({
        "train_end_utc": out["train_end_utc"],
        "promoted": bool(promoted_systems),
        "promoted_systems": promoted_systems,
        "published": out["published"],
    }, indent=2))


if __name__ == "__main__":
    main()
