"""Weekly closed-loop DuckLake sync, retraining, multi-leg holdout gate, and safe promotion job."""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import tempfile
from typing import Any
import urllib.request

import duckdb
import numpy as np
import pandas as pd

from .changepoints import analyze_corridors
from .elevators import fit_elevator_survival
from .gate import run_gate
from .lake import DEFAULT_LAKE_DIR, OctoConfig, open_lake_connection, register_parquet_part
from .publish import publish_all, sql_query
from .train_ml import run_training_pipeline

MTA_ELEVATORS_URL = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene.json"


def compute_train_cutoff(max_scored_at: pd.Timestamp | str, eval_days: int = 5) -> str:
    """Computes leakage-free holdout cutoff dynamically from the newest scored observation."""
    ts = pd.Timestamp(max_scored_at)
    if ts.tzinfo is None:
        ts = ts.tz_localize("UTC")
    else:
        ts = ts.tz_convert("UTC")
    cutoff = (ts - timedelta(days=eval_days)).replace(minute=0, second=0, microsecond=0)
    return cutoff.isoformat().replace("+00:00", "Z")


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


def _sync_scores(cfg: OctoConfig, out_path: Path, keep_days: int) -> pd.DataFrame:
    existing = pd.read_parquet(out_path) if out_path.exists() else pd.DataFrame()
    if not existing.empty:
        max_ts = pd.to_datetime(existing["scored_at"], utc=True).max() - timedelta(hours=1)
        since_iso = max_ts.isoformat()
    else:
        since_iso = (datetime.now(timezone.utc) - timedelta(days=min(keep_days, 25))).isoformat()

    bounds = sql_query(cfg, "SELECT max(scored_at)::text AS hi FROM raw.transit_prediction_scores")["rows"]
    hi_str = bounds[0]["hi"] if bounds and bounds[0].get("hi") else None
    if not hi_str:
        return existing

    t_cur = pd.Timestamp(since_iso)
    if t_cur.tzinfo is None:
        t_cur = t_cur.tz_localize("UTC")
    t_end = pd.Timestamp(hi_str)
    if t_end.tzinfo is None:
        t_end = t_end.tz_localize("UTC")
    else:
        t_end = t_end.tz_convert("UTC")

    chunks: list[pd.DataFrame] = [existing] if not existing.empty else []
    new_chunks: list[pd.DataFrame] = []
    step = timedelta(hours=12)
    while t_cur <= t_end:
        t_nxt = t_cur + step
        res = sql_query(
            cfg,
            """SELECT scored_at, system, route, dir, from_stop, to_stop, legs, lead_s,
                      actual_s, err_model_s, err_base_s, learned_n, truth, notice, weather, traffic
               FROM raw.transit_prediction_scores
               WHERE scored_at >= $1::timestamptz AND scored_at < $2::timestamptz""",
            [t_cur.isoformat(), t_nxt.isoformat()],
        )
        rows = res.get("rows") or []
        if rows:
            df_part = pd.DataFrame(rows)
            chunks.append(df_part)
            new_chunks.append(df_part)
        t_cur = t_nxt

    merged = pd.concat(chunks, ignore_index=True) if chunks else pd.DataFrame()
    if merged.empty:
        raise RuntimeError("No scores returned from Octo Postgres")
    merged["scored_at"] = pd.to_datetime(merged["scored_at"], utc=True)
    merged = merged.drop_duplicates(subset=["scored_at", "system", "route", "from_stop", "to_stop", "legs"])
    cutoff = pd.Timestamp(datetime.now(timezone.utc) - timedelta(days=keep_days))
    merged = merged[merged["scored_at"] >= cutoff].sort_values("scored_at").reset_index(drop=True)
    _write_zstd_parquet(merged, out_path)

    if new_chunks:
        try:
            inc = pd.concat(new_chunks, ignore_index=True)
            inc["scored_at"] = pd.to_datetime(inc["scored_at"], utc=True)
            with tempfile.NamedTemporaryFile(suffix=".parquet") as tf:
                inc.to_parquet(tf.name, index=False, compression="zstd")
                schema = [{"name": c, "type": "TIMESTAMP" if c == "scored_at" else "STRING"} for c in inc.columns]
                part = datetime.now(timezone.utc).strftime("inc-%Y%m%dT%H%M%SZ")
                register_parquet_part(cfg, "transit-prediction-scores", Path(tf.name), schema, "retrain-job", part, append=True)
        except Exception as exc:
            print(f"retrain_job: soft warning appending DuckLake scores snapshot: {exc}")
    return merged


def _sync_obs(cfg: OctoConfig, out_path: Path, obs_days: int = 21) -> None:
    existing = pd.read_parquet(out_path) if out_path.exists() else pd.DataFrame()
    if not existing.empty:
        since_ts = pd.to_datetime(existing["observed_at"], utc=True).max() - timedelta(hours=1)
    else:
        since_ts = pd.Timestamp(datetime.now(timezone.utc) - timedelta(days=obs_days))
    if since_ts.tzinfo is None:
        since_ts = since_ts.tz_localize("UTC")
    end_ts = pd.Timestamp(datetime.now(timezone.utc) + timedelta(minutes=5))

    chunks: list[pd.DataFrame] = [existing] if not existing.empty else []
    cur = since_ts
    step = timedelta(hours=6)
    while cur <= end_ts:
        nxt = cur + step
        res = sql_query(
            cfg,
            """SELECT observed_at, system, route, dir, from_stop, to_stop, kind, seconds
               FROM raw.transit_segment_obs
               WHERE system = 'subway' AND kind = 'travel'
                 AND observed_at >= $1::timestamptz AND observed_at < $2::timestamptz""",
            [cur.isoformat(), nxt.isoformat()],
        )
        rows = res.get("rows") or []
        if rows:
            chunks.append(pd.DataFrame(rows))
        cur = nxt

    merged = pd.concat(chunks, ignore_index=True) if chunks else pd.DataFrame()
    if not merged.empty:
        merged["observed_at"] = pd.to_datetime(merged["observed_at"], utc=True)
        merged = merged.drop_duplicates(subset=["observed_at", "route", "dir", "from_stop", "to_stop"])
        keep_cut = pd.Timestamp(datetime.now(timezone.utc) - timedelta(days=obs_days))
        merged = merged[merged["observed_at"] >= keep_cut].sort_values("observed_at").reset_index(drop=True)
        _write_zstd_parquet(merged, out_path)


def _sync_bus_samples(cfg: OctoConfig, out_path: Path) -> None:
    existing = pd.read_parquet(out_path) if out_path.exists() else pd.DataFrame()
    chunks: list[pd.DataFrame] = [existing] if not existing.empty else []
    if not existing.empty:
        # Refresh routes modified in the past 8 days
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
                chunks.append(pd.DataFrame(res["rows"]))
    else:
        for dow in range(1, 8):
            for band_lo, band_hi in [(0, 6), (7, 13), (14, 19), (20, 23)]:
                res = sql_query(
                    cfg,
                    """SELECT route, dir, from_stop, to_stop, kind, dow, hour,
                              array_to_json(samples)::text AS samples_json
                       FROM raw.transit_bus_segment_samples
                       WHERE kind = 'travel' AND dow = $1 AND hour BETWEEN $2 AND $3""",
                    [dow, band_lo, band_hi],
                )
                if res.get("rows"):
                    chunks.append(pd.DataFrame(res["rows"]))

    merged = pd.concat(chunks, ignore_index=True) if chunks else pd.DataFrame()
    if not merged.empty:
        merged = merged.drop_duplicates(subset=["route", "dir", "from_stop", "to_stop", "kind", "dow", "hour"], keep="last")
        _write_zstd_parquet(merged, out_path)


def _sync_context_tables(cfg: OctoConfig, lake_dir: Path, min_score_ts: pd.Timestamp, max_score_ts: pd.Timestamp) -> None:
    # 1. Street events
    ev_rows = sql_query(cfg, "SELECT kind, start_at, end_at FROM core.street_events").get("rows") or []
    ev_df = pd.DataFrame(ev_rows) if ev_rows else pd.DataFrame(columns=["kind", "start_at", "end_at"])
    if not ev_df.empty:
        ev_df["start_at"] = pd.to_datetime(ev_df["start_at"], utc=True)
        ev_df["end_at"] = pd.to_datetime(ev_df["end_at"], utc=True)
    _write_zstd_parquet(ev_df, lake_dir / "nyc-street-events.parquet")

    # 2. MTA Bus Speeds (fetch route batches cleanly < 50k limit)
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
    spd_df = pd.concat(spd_chunks, ignore_index=True) if spd_chunks else pd.DataFrame(columns=["route", "sched", "hour", "avg_s", "distance_m"])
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
        w_df = pd.concat(w_frames, ignore_index=True).drop_duplicates(subset=["ny_hour"], keep="last")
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
    frames_el = [df for df in (existing_el, fresh_el) if not df.empty]
    if frames_el:
        merged_el = pd.concat(frames_el, ignore_index=True).drop_duplicates(
            subset=["equipment_id", "outagedate", "is_upcoming"], keep="last"
        )
        _write_zstd_parquet(merged_el, el_path)


def run_retrain_job(lake_dir: Path, publish: bool = False, days: int = 35, eval_days: int = 5) -> dict[str, Any]:
    cfg = OctoConfig.from_env()
    lake_dir.mkdir(parents=True, exist_ok=True)

    scores_df = _sync_scores(cfg, lake_dir / "scores_full.parquet", keep_days=days)
    min_ts = pd.to_datetime(scores_df["scored_at"], utc=True).min()
    max_ts = pd.to_datetime(scores_df["scored_at"], utc=True).max()
    _sync_obs(cfg, lake_dir / "obs.parquet", obs_days=min(days, 21))
    _sync_bus_samples(cfg, lake_dir / "bus_samples.parquet")
    _sync_context_tables(cfg, lake_dir, min_ts, max_ts)

    pkg_dir = Path(__file__).resolve().parent
    artifacts = pkg_dir / "artifacts"
    corridors_json = artifacts / "corridors.json"
    cutoff_utc = compute_train_cutoff(max_ts, eval_days=eval_days)

    con: duckdb.DuckDBPyConnection = open_lake_connection(lake_dir)
    train_res = run_training_pipeline(con, corridors_json, artifacts, train_end_utc=cutoff_utc)
    report = run_gate(train_res, artifacts)

    corridor_obj = analyze_corridors(con)
    (artifacts / "corridor_status.json").write_text(json.dumps(corridor_obj, indent=2) + "\n", encoding="utf-8")

    df_el = con.execute("SELECT * FROM elevator_outages").df()
    el_obj = fit_elevator_survival(df_el)
    (artifacts / "elevator_risk.json").write_text(json.dumps(el_obj, indent=2) + "\n", encoding="utf-8")

    pub_res: dict[str, Any] | None = None
    if publish and report.get("promoted"):
        pub_res = publish_all(artifacts, cfg)
    elif publish:
        print("retrain_job: holdout gate rejected candidate; keeping active model unchanged")

    return {"train_end_utc": cutoff_utc, "eval_report": report, "published": pub_res}


def main() -> None:
    parser = argparse.ArgumentParser(description="Automated transit ML sync, retrain, holdout gate, and publish")
    parser.add_argument("--lake-dir", type=Path, default=DEFAULT_LAKE_DIR)
    parser.add_argument("--publish", action="store_true")
    parser.add_argument("--days", type=int, default=35)
    parser.add_argument("--eval-days", type=int, default=5)
    args = parser.parse_args()

    out = run_retrain_job(args.lake_dir, publish=args.publish, days=args.days, eval_days=args.eval_days)
    print(json.dumps({"train_end_utc": out["train_end_utc"], "promoted": out["eval_report"]["promoted"], "published": out["published"]}, indent=2))


if __name__ == "__main__":
    main()
