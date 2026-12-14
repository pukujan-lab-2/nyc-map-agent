"""Multi-source seasonal & historical MTA backfill into Octo DuckLake Parquet caches."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
import io
import json
from pathlib import Path
import tarfile
import tempfile
from typing import Any
import urllib.parse
import urllib.request

import duckdb
import numpy as np
import pandas as pd

from .lake import BAND_CASE_SQL, DEFAULT_LAKE_DIR, OctoConfig, register_parquet_part, us_holiday_dates

SUBWAYDATA_URL_TMPL = "https://subwaydata.nyc/data/subwaydatanyc_{day}_csv.tar.xz"
OPEN_NY_BUS_2023_2024 = "58t6-89vi"
OPEN_NY_BUS_2025_PLUS = "kufs-yh3x"
OPEN_NY_ELEVATOR_INVENTORY = "94fv-bak7"
OPEN_NY_SUBWAY_DELAYS = "g937-7k7c"

DAY_OF_WEEK_TO_SCHED = {
    "Monday": 1,
    "Tuesday": 1,
    "Wednesday": 1,
    "Thursday": 1,
    "Friday": 1,
    "Saturday": 6,
    "Sunday": 7,
}

DELAY_LINE_ALIAS: dict[str, tuple[str, ...]] = {
    "JZ": ("J", "Z"),
    "GS": ("GS", "S"),
    "S 42ND": ("GS", "S"),
    "S FKLN": ("FS", "SF"),
    "S ROCK": ("H", "SR"),
    "SIR": ("SI",),
}


def _write_zstd_parquet(df: pd.DataFrame, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.parquet")
    df.to_parquet(tmp, index=False, compression="zstd")
    tmp.replace(path)


def _fetch_bytes(url: str, timeout: int = 45) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def _fetch_socrata(dataset_id: str, params: dict[str, Any], page_size: int = 50_000, max_rows: int = 400_000) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    offset = 0
    while len(rows) < max_rows:
        q = {**params, "$limit": page_size, "$offset": offset}
        url = f"https://data.ny.gov/resource/{dataset_id}.json?" + urllib.parse.urlencode(q)
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=60) as resp:
            batch = json.loads(resp.read().decode("utf-8"))
        if not isinstance(batch, list) or not batch:
            break
        rows.extend(batch)
        if len(batch) < page_size:
            break
        offset += page_size
    return rows


def ensure_historical_weather(lake_dir: Path, start_date: date, end_date: date) -> pd.DataFrame:
    """Fetches & merges Open-Meteo Archive + Forecast hourly weather across [start_date, end_date]."""
    w_path = lake_dir / "nyc-weather-hourly.parquet"
    existing = pd.read_parquet(w_path) if w_path.exists() else pd.DataFrame()
    arch_end = min(end_date, datetime.now(timezone.utc).date() - timedelta(days=2))
    frames: list[pd.DataFrame] = [existing] if not existing.empty else []

    urls: list[str] = []
    cur = start_date
    while cur <= arch_end:
        chunk_end = min(cur + timedelta(days=364), arch_end)
        urls.append(
            "https://archive-api.open-meteo.com/v1/archive"
            f"?latitude=40.7128&longitude=-74.0060&start_date={cur.isoformat()}&end_date={chunk_end.isoformat()}"
            "&hourly=temperature_2m,precipitation,rain,snowfall,wind_speed_10m,weather_code&timezone=America%2FNew_York"
        )
        cur = chunk_end + timedelta(days=1)
    urls.append(
        "https://api.open-meteo.com/v1/forecast"
        "?latitude=40.7128&longitude=-74.0060&past_days=5&forecast_days=1"
        "&hourly=temperature_2m,precipitation,rain,snowfall,wind_speed_10m,weather_code&timezone=America%2FNew_York"
    )
    for url in urls:
        try:
            payload = json.loads(_fetch_bytes(url, timeout=45).decode("utf-8"))
            h = payload.get("hourly") or {}
            if h.get("time"):
                frames.append(
                    pd.DataFrame({
                        "ny_hour": h["time"],
                        "temp_c": h["temperature_2m"],
                        "precip_mm": h["precipitation"],
                        "rain_mm": h["rain"],
                        "snow_cm": h["snowfall"],
                        "wind_kmh": h["wind_speed_10m"],
                        "weather_code": h["weather_code"],
                    })
                )
        except Exception as exc:
            print(f"backfill_mta: soft warning fetching weather: {exc}")

    if not frames:
        return pd.DataFrame(columns=["ny_hour", "temp_c", "precip_mm", "rain_mm", "snow_cm", "wind_kmh", "weather_code"])

    merged = pd.concat(frames, ignore_index=True)
    merged["ny_hour"] = pd.to_datetime(merged["ny_hour"])
    merged = merged.drop_duplicates(subset=["ny_hour"], keep="last").sort_values("ny_hour").reset_index(drop=True)
    _write_zstd_parquet(merged, w_path)
    return merged


def wet_hours_from_weather(df_weather: pd.DataFrame) -> set[pd.Timestamp]:
    """Identifies wet NY hours matching live server weather classification."""
    if df_weather.empty:
        return set()
    ny_h = pd.to_datetime(df_weather["ny_hour"]).dt.tz_localize(None).dt.floor("h")
    rain = pd.to_numeric(df_weather["rain_mm"], errors="coerce").fillna(0.0)
    snow = pd.to_numeric(df_weather["snow_cm"], errors="coerce").fillna(0.0)
    precip = pd.to_numeric(df_weather.get("precip_mm", 0.0), errors="coerce").fillna(0.0)
    wcode = pd.to_numeric(df_weather.get("weather_code", 0), errors="coerce").fillna(0).astype(int)
    wet_mask = (rain >= 0.3) | (snow >= 0.05) | (precip >= 0.4) | (wcode >= 51)
    return set(ny_h[wet_mask].tolist())


def parse_subwaydata_tar_bytes(
    raw_bytes: bytes,
    wet_hours: set[pd.Timestamp] | None = None,
    holiday_dates: set[date] | None = None,
) -> pd.DataFrame:
    """Parses one subwaydata.nyc daily tar.xz archive into compacted segment/month/sched/band/condition stats."""
    trips_bytes: bytes | None = None
    stops_bytes: bytes | None = None
    with tarfile.open(fileobj=io.BytesIO(raw_bytes), mode="r:*") as tf:
        for member in tf.getmembers():
            if not member.isfile():
                continue
            name = member.name.lower()
            extracted = tf.extractfile(member)
            if extracted is None:
                continue
            if name.endswith("trips.csv"):
                trips_bytes = extracted.read()
            elif name.endswith("stop_times.csv"):
                stops_bytes = extracted.read()

    if not trips_bytes or not stops_bytes:
        return pd.DataFrame(
            columns=[
                "route", "dir", "from_stop", "to_stop", "month", "sched", "band",
                "condition", "sample_n", "med_s", "p80_s", "avg_rewrites",
            ]
        )

    wet_list = sorted(ts.to_pydatetime().replace(tzinfo=None) for ts in (wet_hours or set()))
    hol_list = sorted(holiday_dates or set())

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        trips_p = tmp / "trips.csv"
        stops_p = tmp / "stop_times.csv"
        trips_p.write_bytes(trips_bytes)
        stops_p.write_bytes(stops_bytes)

        con = duckdb.connect(":memory:")
        try:
            con.register("_wet_df", pd.DataFrame({"ny_hour": pd.to_datetime(wet_list)}))
            con.register("_hol_df", pd.DataFrame({"cal_date": pd.to_datetime(hol_list).date if hol_list else pd.Series(dtype="object")}))

            t_path = str(trips_p).replace("'", "''")
            s_path = str(stops_p).replace("'", "''")

            sql = f"""
            WITH trips AS (
              SELECT
                trip_uid,
                upper(trim(route_id)) AS route,
                coalesce(TRY_CAST(direction_id AS SMALLINT), -1)::SMALLINT AS dir,
                coalesce(TRY_CAST(num_schedule_rewrites AS DOUBLE), 0.0) AS rewrites
              FROM read_csv_auto('{t_path}', header=true, ignore_errors=true)
              WHERE trip_uid IS NOT NULL AND route_id IS NOT NULL
            ),
            stops AS (
              SELECT
                trip_uid,
                stop_id,
                coalesce(TRY_CAST(departure_time AS BIGINT), TRY_CAST(arrival_time AS BIGINT)) AS t_cur,
                LEAD(stop_id) OVER (
                  PARTITION BY trip_uid
                  ORDER BY coalesce(TRY_CAST(arrival_time AS BIGINT), TRY_CAST(departure_time AS BIGINT)),
                           TRY_CAST(arrival_time AS BIGINT) NULLS FIRST
                ) AS next_stop,
                LEAD(coalesce(TRY_CAST(arrival_time AS BIGINT), TRY_CAST(departure_time AS BIGINT))) OVER (
                  PARTITION BY trip_uid
                  ORDER BY coalesce(TRY_CAST(arrival_time AS BIGINT), TRY_CAST(departure_time AS BIGINT)),
                           TRY_CAST(arrival_time AS BIGINT) NULLS FIRST
                ) AS t_next
              FROM read_csv_auto('{s_path}', header=true, ignore_errors=true)
              WHERE last_observed IS NOT NULL AND marked_past IS NOT NULL
            ),
            legs AS (
              SELECT
                tr.route,
                tr.dir,
                st.stop_id AS from_stop,
                st.next_stop AS to_stop,
                (to_timestamp(st.t_cur) AT TIME ZONE 'America/New_York') AS ts_ny,
                (st.t_next - st.t_cur)::DOUBLE AS seconds,
                tr.rewrites
              FROM stops st
              JOIN trips tr USING (trip_uid)
              WHERE st.next_stop IS NOT NULL
                AND st.stop_id <> st.next_stop
                AND st.t_cur IS NOT NULL
                AND st.t_next IS NOT NULL
                AND (st.t_next - st.t_cur) BETWEEN 15 AND 1800
            ),
            labeled AS (
              SELECT
                route,
                dir,
                from_stop,
                to_stop,
                EXTRACT(month FROM ts_ny)::SMALLINT AS month,
                (CASE
                  WHEN EXISTS (SELECT 1 FROM _hol_df h WHERE h.cal_date = CAST(ts_ny AS DATE)) THEN 7
                  WHEN EXTRACT(isodow FROM ts_ny) <= 5 THEN 1
                  ELSE EXTRACT(isodow FROM ts_ny)
                END)::SMALLINT AS sched,
                ({BAND_CASE_SQL}) AS band,
                (CASE
                  WHEN EXISTS (SELECT 1 FROM _wet_df w WHERE w.ny_hour = date_trunc('hour', ts_ny)) THEN 'wet'
                  ELSE 'normal'
                END) AS condition,
                seconds,
                rewrites
              FROM legs
            )
            SELECT
              route,
              dir,
              from_stop,
              to_stop,
              month,
              sched,
              band,
              condition,
              count(*)::BIGINT AS sample_n,
              quantile_cont(seconds, 0.5)::DOUBLE AS med_s,
              quantile_cont(seconds, 0.8)::DOUBLE AS p80_s,
              avg(rewrites)::DOUBLE AS avg_rewrites
            FROM labeled
            GROUP BY 1, 2, 3, 4, 5, 6, 7, 8
            HAVING count(*) >= 2
            """
            return con.execute(sql).df()
        finally:
            con.close()


SUBWAY_GROUP_COLS = ["route", "dir", "from_stop", "to_stop", "month", "sched", "band", "condition"]


def _rollup_subway_batch(
    frames: list[pd.DataFrame],
    running: pd.DataFrame | None = None,
) -> pd.DataFrame | None:
    """Folds daily Subwaydata segment summaries incrementally to keep 5-year RAM usage bounded."""
    parts: list[pd.DataFrame] = []
    if running is not None and not running.empty:
        parts.append(running)
    for f in frames:
        if f is not None and not f.empty:
            w = f.copy()
            w["w_med"] = w["med_s"] * w["sample_n"]
            w["w_p80"] = w["p80_s"] * w["sample_n"]
            w["w_rew"] = w["avg_rewrites"] * w["sample_n"]
            parts.append(w[[*SUBWAY_GROUP_COLS, "sample_n", "w_med", "w_p80", "w_rew"]])
    if not parts:
        return running
    merged = pd.concat(parts, ignore_index=True)
    return merged.groupby(SUBWAY_GROUP_COLS, as_index=False).agg(
        sample_n=("sample_n", "sum"),
        w_med=("w_med", "sum"),
        w_p80=("w_p80", "sum"),
        w_rew=("w_rew", "sum"),
    )


def fetch_subwaydata_year(
    lake_dir: Path,
    subway_days: int = 1825,
    end_date: date | None = None,
    workers: int = 8,
) -> pd.DataFrame:
    """Downloads & streams up to subway_days of subwaydata.nyc daily feeds paired with Open-Meteo weather."""
    end_d = end_date or (datetime.now(timezone.utc).date() - timedelta(days=2))
    start_d = end_d - timedelta(days=max(1, subway_days) - 1)
    years = list(range(start_d.year - 1, end_d.year + 2))
    holidays = us_holiday_dates(years)
    weather_df = ensure_historical_weather(lake_dir, start_d - timedelta(days=2), end_d + timedelta(days=1))
    wet_hours = wet_hours_from_weather(weather_df)

    dates = [start_d + timedelta(days=i) for i in range((end_d - start_d).days + 1)]
    daily_frames: list[pd.DataFrame] = []
    running_agg: pd.DataFrame | None = None
    ok_days = 0
    miss_days = 0

    def _one_day(d: date) -> pd.DataFrame | None:
        url = SUBWAYDATA_URL_TMPL.format(day=d.isoformat())
        try:
            raw = _fetch_bytes(url, timeout=45)
        except Exception:
            return None
        return parse_subwaydata_tar_bytes(raw, wet_hours=wet_hours, holiday_dates=holidays)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        futs = {pool.submit(_one_day, d): d for d in dates}
        for idx, fut in enumerate(as_completed(futs), 1):
            df_day = fut.result()
            if df_day is not None and not df_day.empty:
                daily_frames.append(df_day)
                ok_days += 1
            else:
                miss_days += 1
            if len(daily_frames) >= 60:
                running_agg = _rollup_subway_batch(daily_frames, running_agg)
                daily_frames.clear()
            if idx % 50 == 0 or idx == len(dates):
                print(f"backfill_mta: processed {idx}/{len(dates)} subwaydata days (ok={ok_days}, miss={miss_days})")

    agg = _rollup_subway_batch(daily_frames, running_agg)
    daily_frames.clear()

    out_path = lake_dir / "subwaydata-seasonal.parquet"
    if agg is None or agg.empty:
        empty = pd.DataFrame(
            columns=[
                "route", "dir", "from_stop", "to_stop", "month", "sched", "band",
                "condition", "sample_n", "med_s", "p80_s", "avg_rewrites",
            ]
        )
        _write_zstd_parquet(empty, out_path)
        return empty

    agg["med_s"] = (agg["w_med"] / agg["sample_n"]).round(2)
    agg["p80_s"] = (agg["w_p80"] / agg["sample_n"]).round(2)
    agg["avg_rewrites"] = (agg["w_rew"] / agg["sample_n"]).round(3)
    agg = agg.drop(columns=["w_med", "w_p80", "w_rew"])
    agg = agg[agg["sample_n"] >= 5].reset_index(drop=True)
    _write_zstd_parquet(agg, out_path)
    print(f"backfill_mta: wrote {len(agg)} seasonal subway segment rows from {ok_days} days -> {out_path}")
    return agg


def fetch_bus_seasonal(lake_dir: Path) -> pd.DataFrame:
    """Fetches multi-year Open NY MTA Bus Route Segment Speeds (2023-2024 + 2025+) into compacted route/month/sched/hour stats."""
    query_params = {
        "$select": (
            "route_id,month,day_of_week,hour_of_day,"
            "sum(bus_trip_count) as trips,"
            "sum(average_travel_time*bus_trip_count)/sum(bus_trip_count) as avg_min,"
            "sum(average_road_speed*bus_trip_count)/sum(bus_trip_count) as avg_mph"
        ),
        "$group": "route_id,month,day_of_week,hour_of_day",
        "$where": "bus_trip_count > 0 AND average_travel_time > 0 AND average_road_speed > 0",
        "$order": "route_id,month,day_of_week,hour_of_day",
    }
    raw_rows: list[dict[str, Any]] = []
    for ds_id in (OPEN_NY_BUS_2023_2024, OPEN_NY_BUS_2025_PLUS):
        try:
            got = _fetch_socrata(ds_id, query_params, page_size=50_000, max_rows=250_000)
            raw_rows.extend(got)
            print(f"backfill_mta: fetched {len(got)} aggregated bus rows from {ds_id}")
        except Exception as exc:
            print(f"backfill_mta: soft warning fetching bus dataset {ds_id}: {exc}")

    out_path = lake_dir / "mta-bus-segment-speeds-seasonal.parquet"
    if not raw_rows:
        empty = pd.DataFrame(columns=["route", "month", "sched", "hour", "trip_count", "avg_leg_s", "speed_mps"])
        _write_zstd_parquet(empty, out_path)
        return empty

    recs: list[dict[str, Any]] = []
    for r in raw_rows:
        rt = str(r.get("route_id") or "").strip().upper()
        dow_name = str(r.get("day_of_week") or "").strip()
        sched = DAY_OF_WEEK_TO_SCHED.get(dow_name)
        if not rt or sched is None:
            continue
        try:
            month = int(r["month"])
            hour = int(r["hour_of_day"])
            trips = int(float(r["trips"]))
            avg_min = float(r["avg_min"])
            avg_mph = float(r["avg_mph"])
        except (KeyError, TypeError, ValueError):
            continue
        if trips <= 0 or avg_min <= 0 or avg_mph <= 0:
            continue
        recs.append({
            "route": rt,
            "month": month,
            "sched": sched,
            "hour": hour,
            "trip_count": trips,
            "w_leg_s": avg_min * 60.0 * trips,
            "w_mps": avg_mph * 0.44704 * trips,
        })

    if not recs:
        empty = pd.DataFrame(columns=["route", "month", "sched", "hour", "trip_count", "avg_leg_s", "speed_mps"])
        _write_zstd_parquet(empty, out_path)
        return empty

    df = pd.DataFrame(recs)
    agg = (
        df.groupby(["route", "month", "sched", "hour"], as_index=False)
        .agg(trip_count=("trip_count", "sum"), w_leg_s=("w_leg_s", "sum"), w_mps=("w_mps", "sum"))
    )
    agg["avg_leg_s"] = (agg["w_leg_s"] / agg["trip_count"]).round(2)
    agg["speed_mps"] = (agg["w_mps"] / agg["trip_count"]).round(3)
    agg = agg.drop(columns=["w_leg_s", "w_mps"]).reset_index(drop=True)
    _write_zstd_parquet(agg, out_path)
    print(f"backfill_mta: wrote {len(agg)} seasonal bus rows -> {out_path}")
    return agg


def fetch_elevator_inventory(lake_dir: Path, ref_year: int | None = None) -> pd.DataFrame:
    """Fetches Open NY MTA Elevator & Escalator Asset Inventory with unit age covariate."""
    year_now = ref_year or datetime.now(timezone.utc).year
    rows = _fetch_socrata(
        OPEN_NY_ELEVATOR_INVENTORY,
        {
            "$select": (
                "equipment_code,elevator_or_escalator,original_installation_date,"
                "latest_installation_date,station_name,borough,subway_line,service_status_code"
            ),
            "$order": "equipment_code",
        },
        page_size=50_000,
        max_rows=50_000,
    )
    recs: list[dict[str, Any]] = []
    for r in rows:
        eq = str(r.get("equipment_code") or "").strip().upper()
        if not eq:
            continue
        orig_s = str(r.get("original_installation_date") or "")[:4]
        mod_s = str(r.get("latest_installation_date") or "")[:4]
        orig_raw = float(orig_s) if orig_s.isdigit() else np.nan
        mod_raw = float(mod_s) if mod_s.isdigit() else np.nan
        orig_y = orig_raw if (np.isfinite(orig_raw) and 1910 <= orig_raw <= year_now) else np.nan
        mod_y = mod_raw if (np.isfinite(mod_raw) and 1910 <= mod_raw <= year_now) else np.nan
        eff_y = mod_y if np.isfinite(mod_y) else orig_y
        age = float(max(0.0, year_now - eff_y)) if np.isfinite(eff_y) else np.nan
        recs.append({
            "equipment_id": eq,
            "equipment_type": str(r.get("elevator_or_escalator") or ""),
            "station_name": str(r.get("station_name") or ""),
            "borough": str(r.get("borough") or ""),
            "subway_line": str(r.get("subway_line") or ""),
            "service_status_code": str(r.get("service_status_code") or ""),
            "install_year": orig_y,
            "modernized_year": mod_y,
            "age_years": age,
        })
    df = pd.DataFrame(recs) if recs else pd.DataFrame(
        columns=["equipment_id", "equipment_type", "station_name", "borough", "subway_line", "service_status_code", "install_year", "modernized_year", "age_years"]
    )
    if not df.empty:
        med_age = float(df["age_years"].median()) if df["age_years"].notna().any() else 20.0
        df["age_years"] = df["age_years"].fillna(med_age).round(1)
        df = df.drop_duplicates(subset=["equipment_id"], keep="last").reset_index(drop=True)
    out_path = lake_dir / "mta-elevator-inventory.parquet"
    _write_zstd_parquet(df, out_path)
    print(f"backfill_mta: wrote {len(df)} elevator inventory rows -> {out_path}")
    return df


def fetch_subway_delays(lake_dir: Path) -> pd.DataFrame:
    """Fetches Open NY MTA Subway Delay-Causing Incidents (2020+) rolled up by route, month, weekend."""
    rows = _fetch_socrata(
        OPEN_NY_SUBWAY_DELAYS,
        {"$select": "month,division,line,day_type,incidents", "$order": "month,line,day_type"},
        page_size=50_000,
        max_rows=100_000,
    )
    recs: list[dict[str, Any]] = []
    for r in rows:
        m_str = str(r.get("month") or "")
        line = str(r.get("line") or "").strip().upper()
        if len(m_str) < 7 or not line:
            continue
        try:
            month_num = int(m_str[5:7])
            inc = float(r.get("incidents") or 0.0)
            is_wknd = str(r.get("day_type") or "1").strip() == "2"
        except (TypeError, ValueError):
            continue
        routes = DELAY_LINE_ALIAS.get(line, (line,))
        for rt in routes:
            recs.append({
                "route": rt,
                "month": month_num,
                "is_weekend": is_wknd,
                "incidents": inc,
            })

    out_path = lake_dir / "mta-subway-delays.parquet"
    if not recs:
        empty = pd.DataFrame(columns=["route", "month", "is_weekend", "avg_incidents"])
        _write_zstd_parquet(empty, out_path)
        return empty

    df = pd.DataFrame(recs)
    agg = (
        df.groupby(["route", "month", "is_weekend"], as_index=False)
        .agg(avg_incidents=("incidents", "mean"))
    )
    agg["avg_incidents"] = agg["avg_incidents"].round(2)
    _write_zstd_parquet(agg, out_path)
    print(f"backfill_mta: wrote {len(agg)} seasonal delay incident rows -> {out_path}")
    return agg


def _ducklake_schema(df: pd.DataFrame) -> list[dict[str, str]]:
    out = []
    for c in df.columns:
        dt = df[c].dtype
        if pd.api.types.is_bool_dtype(dt):
            t = "BOOLEAN"
        elif pd.api.types.is_integer_dtype(dt):
            t = "BIGINT"
        elif pd.api.types.is_float_dtype(dt):
            t = "DOUBLE"
        else:
            t = "VARCHAR"
        out.append({"name": c, "type": t})
    return out


def register_backfill_datasets(lake_dir: Path, cfg: OctoConfig | None = None) -> None:
    cfg = cfg or OctoConfig.from_env()
    specs = [
        ("mta-subway-seasonal", lake_dir / "subwaydata-seasonal.parquet", "subwaydata-nyc-1y"),
        ("mta-bus-seasonal", lake_dir / "mta-bus-segment-speeds-seasonal.parquet", "open-ny-bus-multiyear"),
        ("mta-elevator-inventory", lake_dir / "mta-elevator-inventory.parquet", "open-ny-94fv-bak7"),
        ("mta-subway-delays", lake_dir / "mta-subway-delays.parquet", "open-ny-g937-7k7c"),
    ]
    part = datetime.now(timezone.utc).strftime("full-%Y%m%dT%H%M%SZ")
    for slug, path, source in specs:
        if not path.exists():
            continue
        df = pd.read_parquet(path)
        if df.empty:
            continue
        try:
            register_parquet_part(cfg, slug, path, _ducklake_schema(df), source, part, append=False)
            print(f"backfill_mta: registered DuckLake dataset {slug} ({len(df)} rows)")
        except Exception as exc:
            print(f"backfill_mta: soft warning registering {slug} to DuckLake: {exc}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Backfill 5-year Subwaydata + multi-year Open NY datasets into DuckLake")
    parser.add_argument("--lake-dir", type=Path, default=DEFAULT_LAKE_DIR)
    parser.add_argument("--subway-days", type=int, default=1825)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--skip-subway", action="store_true")
    parser.add_argument("--skip-bus", action="store_true")
    parser.add_argument("--register-ducklake", action="store_true")
    args = parser.parse_args()

    args.lake_dir.mkdir(parents=True, exist_ok=True)
    if not args.skip_subway and args.subway_days > 0:
        fetch_subwaydata_year(args.lake_dir, subway_days=args.subway_days, workers=args.workers)
    if not args.skip_bus:
        fetch_bus_seasonal(args.lake_dir)
    fetch_elevator_inventory(args.lake_dir)
    fetch_subway_delays(args.lake_dir)

    if args.register_ducklake:
        register_backfill_datasets(args.lake_dir)


if __name__ == "__main__":
    main()
