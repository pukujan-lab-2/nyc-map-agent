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
OPEN_NYC_FLOOD_ZONES = "mrjc-v9pm"
OPEN_NYC_FLOODNET_SENSORS = "kb2e-tjy3"
OPEN_NYC_FLOODNET_EVENTS = "aq7i-eu5q"
OPEN_NYC_311 = "erm2-nwe9"

BOROUGH_CENTROIDS: tuple[tuple[str, float, float], ...] = (
    ("MN", 40.7831, -73.9712),
    ("BK", 40.6782, -73.9442),
    ("QN", 40.7282, -73.7949),
    ("BX", 40.8448, -73.8648),
    ("SI", 40.5795, -74.1502),
)

_BOROUGH_ALIASES = {
    "MN": "MN", "MANHATTAN": "MN", "NEW YORK": "MN", "M": "MN",
    "BK": "BK", "BROOKLYN": "BK", "KINGS": "BK", "K": "BK",
    "QN": "QN", "QUEENS": "QN", "Q": "QN",
    "BX": "BX", "BRONX": "BX", "THE BRONX": "BX",
    "SI": "SI", "STATEN ISLAND": "SI", "RICHMOND": "SI", "R": "SI",
}


def normalize_borough(val: Any) -> str | None:
    s = str(val or "").strip().upper()
    return _BOROUGH_ALIASES.get(s)


def nearest_borough(lat: float, lon: float) -> str:
    import math
    kx = math.cos(math.radians(lat))
    return min(
        BOROUGH_CENTROIDS,
        key=lambda c: math.hypot((c[2] - lon) * kx, c[1] - lat),
    )[0]


def _point_in_ring(lon: float, lat: float, ring: list[list[float]]) -> bool:
    inside = False
    n = len(ring)
    if n < 3:
        return False
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi):
            inside = not inside
        j = i
    return inside


def _point_in_geom(lon: float, lat: float, geom: dict[str, Any] | None) -> bool:
    if not geom:
        return False
    gtype = geom.get("type")
    coords = geom.get("coordinates") or []
    polys = [coords] if gtype == "Polygon" else (coords if gtype == "MultiPolygon" else [])
    for poly in polys:
        if not poly:
            continue
        if _point_in_ring(lon, lat, poly[0]) and not any(_point_in_ring(lon, lat, hole) for hole in poly[1:]):
            return True
    return False


def _geom_bbox(geom: dict[str, Any] | None) -> tuple[float, float, float, float] | None:
    if not geom:
        return None
    gtype = geom.get("type")
    coords = geom.get("coordinates") or []
    polys = [coords] if gtype == "Polygon" else (coords if gtype == "MultiPolygon" else [])
    xs: list[float] = []
    ys: list[float] = []
    for poly in polys:
        if not poly:
            continue
        for pt in poly[0]:
            xs.append(float(pt[0]))
            ys.append(float(pt[1]))
    if not xs:
        return None
    return min(xs), min(ys), max(xs), max(ys)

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
        with urllib.request.urlopen(req, timeout=120) as resp:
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


def _preserve_existing_or_write_empty(out_path: Path, columns: list[str]) -> pd.DataFrame:
    """Preserves a non-empty Parquet cache when upstream returns zero rows, or writes a typed empty table."""
    if out_path.exists():
        try:
            existing = pd.read_parquet(out_path)
            if not existing.empty:
                print(f"backfill_mta: soft warning keeping existing {len(existing)} rows in {out_path.name}")
                return existing
        except Exception as exc:
            print(f"backfill_mta: soft warning reading {out_path.name}: {exc}")
    empty = pd.DataFrame(columns=columns)
    _write_zstd_parquet(empty, out_path)
    return empty


def fetch_bus_seasonal(lake_dir: Path, ref_year: int | None = None) -> pd.DataFrame:
    """Fetches multi-year Open NY MTA Bus Route Segment Speeds (2023-2024 + 2025+) year-by-year into compacted stats."""
    year_now = ref_year or datetime.now(timezone.utc).year
    ds_years: list[tuple[str, str]] = [
        (OPEN_NY_BUS_2023_2024, "2023"),
        (OPEN_NY_BUS_2023_2024, "2024"),
        *((OPEN_NY_BUS_2025_PLUS, str(y)) for y in range(2025, max(2025, year_now) + 1)),
    ]
    base_select = (
        "route_id,month,day_of_week,hour_of_day,"
        "sum(bus_trip_count) as trips,"
        "sum(average_travel_time*bus_trip_count)/sum(bus_trip_count) as avg_min,"
        "sum(average_road_speed*bus_trip_count)/sum(bus_trip_count) as avg_mph"
    )
    raw_rows: list[dict[str, Any]] = []
    for ds_id, yr in ds_years:
        query_params = {
            "$select": base_select,
            "$group": "route_id,month,day_of_week,hour_of_day",
            "$where": f"year = '{yr}' AND bus_trip_count > 0 AND average_travel_time > 0 AND average_road_speed > 0",
            "$order": "route_id,month,day_of_week,hour_of_day",
        }
        try:
            got = _fetch_socrata(ds_id, query_params, page_size=50_000, max_rows=250_000)
            raw_rows.extend(got)
            print(f"backfill_mta: fetched {len(got)} aggregated bus rows from {ds_id} ({yr})")
        except Exception as exc:
            print(f"backfill_mta: soft warning fetching bus dataset {ds_id} ({yr}): {exc}")

    out_path = lake_dir / "mta-bus-segment-speeds-seasonal.parquet"
    bus_cols = ["route", "month", "sched", "hour", "trip_count", "avg_leg_s", "speed_mps"]
    if not raw_rows:
        return _preserve_existing_or_write_empty(out_path, bus_cols)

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
        return _preserve_existing_or_write_empty(out_path, bus_cols)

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
    out_path = lake_dir / "mta-elevator-inventory.parquet"
    el_cols = ["equipment_id", "equipment_type", "station_name", "borough", "subway_line", "service_status_code", "install_year", "modernized_year", "age_years"]
    if not recs:
        return _preserve_existing_or_write_empty(out_path, el_cols)
    df = pd.DataFrame(recs)
    med_age = float(df["age_years"].median()) if df["age_years"].notna().any() else 20.0
    df["age_years"] = df["age_years"].fillna(med_age).round(1)
    df = df.drop_duplicates(subset=["equipment_id"], keep="last").reset_index(drop=True)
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
        return _preserve_existing_or_write_empty(out_path, ["route", "month", "is_weekend", "avg_incidents"])

    df = pd.DataFrame(recs)
    agg = (
        df.groupby(["route", "month", "is_weekend"], as_index=False)
        .agg(avg_incidents=("incidents", "mean"))
    )
    agg["avg_incidents"] = agg["avg_incidents"].round(2)
    _write_zstd_parquet(agg, out_path)
    print(f"backfill_mta: wrote {len(agg)} seasonal delay incident rows -> {out_path}")
    return agg


def ensure_borough_weather(lake_dir: Path, start_date: date, end_date: date) -> pd.DataFrame:
    """Fetches 5-borough batched Open-Meteo Archive + Forecast hourly weather across [start_date, end_date]."""
    w_path = lake_dir / "nyc-weather-boroughs.parquet"
    existing = pd.read_parquet(w_path) if w_path.exists() else pd.DataFrame()
    arch_end = min(end_date, datetime.now(timezone.utc).date() - timedelta(days=2))
    frames: list[pd.DataFrame] = [existing] if not existing.empty else []

    lats = ",".join(str(b[1]) for b in BOROUGH_CENTROIDS)
    lons = ",".join(str(b[2]) for b in BOROUGH_CENTROIDS)
    urls: list[str] = []
    cur = start_date
    while cur <= arch_end:
        chunk_end = min(cur + timedelta(days=364), arch_end)
        urls.append(
            "https://archive-api.open-meteo.com/v1/archive"
            f"?latitude={lats}&longitude={lons}&start_date={cur.isoformat()}&end_date={chunk_end.isoformat()}"
            "&hourly=temperature_2m,precipitation,rain,snowfall,wind_speed_10m,weather_code&timezone=America%2FNew_York"
        )
        cur = chunk_end + timedelta(days=1)
    urls.append(
        "https://api.open-meteo.com/v1/forecast"
        f"?latitude={lats}&longitude={lons}&past_days=5&forecast_days=1"
        "&hourly=temperature_2m,precipitation,rain,snowfall,wind_speed_10m,weather_code&timezone=America%2FNew_York"
    )

    for url in urls:
        try:
            payload = json.loads(_fetch_bytes(url, timeout=45).decode("utf-8"))
            items = payload if isinstance(payload, list) else [payload]
            for idx, item in enumerate(items):
                b_code = BOROUGH_CENTROIDS[min(idx, len(BOROUGH_CENTROIDS) - 1)][0]
                h = item.get("hourly") or {}
                if h.get("time"):
                    frames.append(
                        pd.DataFrame({
                            "borough": b_code,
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
            print(f"backfill_mta: soft warning fetching borough weather: {exc}")

    if not frames:
        empty = pd.DataFrame(
            columns=["borough", "ny_hour", "temp_c", "precip_mm", "rain_mm", "snow_cm", "wind_kmh", "weather_code"]
        )
        _write_zstd_parquet(empty, w_path)
        return empty

    merged = pd.concat(frames, ignore_index=True)
    merged["ny_hour"] = pd.to_datetime(merged["ny_hour"])
    merged = merged.drop_duplicates(subset=["borough", "ny_hour"], keep="last").sort_values(["borough", "ny_hour"]).reset_index(drop=True)
    _write_zstd_parquet(merged, w_path)
    print(f"backfill_mta: wrote {len(merged)} 5-borough weather rows -> {w_path}")
    return merged


def fetch_flood_zones(lake_dir: Path, subway_json: Path | None = None) -> pd.DataFrame:
    """Maps every station in public/transit/subway.json against NYC Flood Vulnerability Index (mrjc-v9pm)."""
    sub_path = subway_json or (Path(__file__).resolve().parents[2] / "public" / "transit" / "subway.json")
    raw_tracts = _fetch_socrata(
        OPEN_NYC_FLOOD_ZONES,
        {"$select": "geoid,fshri,ss_80s,the_geom"},
        page_size=5_000,
        max_rows=10_000,
    )
    tracts: list[tuple[tuple[float, float, float, float], dict[str, Any], float, float]] = []
    for t in raw_tracts:
        geom = t.get("the_geom")
        bbox = _geom_bbox(geom)
        if not bbox or not isinstance(geom, dict):
            continue
        fshri = float(t.get("fshri") or 0.0) if str(t.get("fshri") or "").replace(".", "", 1).isdigit() else 0.0
        ss80 = float(t.get("ss_80s") or 0.0) if str(t.get("ss_80s") or "").replace(".", "", 1).isdigit() else 0.0
        tracts.append((bbox, geom, fshri, ss80))

    features: list[dict[str, Any]] = []
    if sub_path.exists():
        data = json.loads(sub_path.read_text(encoding="utf-8"))
        features = (data.get("stations") or {}).get("features") or []

    rows: list[dict[str, Any]] = []
    for f in features:
        props = f.get("properties") or {}
        coords = (f.get("geometry") or {}).get("coordinates") or []
        sid = str(props.get("id") or "").strip()
        if not sid or len(coords) < 2:
            continue
        lon, lat = float(coords[0]), float(coords[1])
        b_code = nearest_borough(lat, lon)
        f_idx = 0.0
        s_idx = 0.0
        matched = False
        for (minx, miny, maxx, maxy), geom, fshri, ss80 in tracts:
            if minx <= lon <= maxx and miny <= lat <= maxy and _point_in_geom(lon, lat, geom):
                f_idx, s_idx = fshri, ss80
                matched = True
                break
        if not matched and tracts:
            # Near-water shoreline station: fallback to closest tract centroid within ~1.2 km
            best_d = 0.015
            for (minx, miny, maxx, maxy), _geom, fshri, ss80 in tracts:
                cx, cy = (minx + maxx) * 0.5, (miny + maxy) * 0.5
                d = ((cx - lon) ** 2 + (cy - lat) ** 2) ** 0.5
                if d < best_d:
                    best_d = d
                    f_idx, s_idx = fshri, ss80
        rows.append({
            "station_id": sid,
            "borough": b_code,
            "flood_risk_index": round(f_idx, 2),
            "storm_surge_index": round(s_idx, 2),
        })

    df = pd.DataFrame(rows) if rows else pd.DataFrame(
        columns=["station_id", "borough", "flood_risk_index", "storm_surge_index"]
    )
    if not df.empty:
        df = df.drop_duplicates(subset=["station_id"], keep="first").reset_index(drop=True)
    out_path = lake_dir / "nyc-stop-flood-risk.parquet"
    _write_zstd_parquet(df, out_path)
    print(f"backfill_mta: wrote {len(df)} station flood vulnerability rows -> {out_path}")
    return df


def fetch_floodnet_history(lake_dir: Path) -> pd.DataFrame:
    """Fetches NYC FloodNet sensor locations (kb2e-tjy3) and historical flood events (aq7i-eu5q)."""
    sensors = _fetch_socrata(
        OPEN_NYC_FLOODNET_SENSORS,
        {"$select": "sensor_id,sensor_name,borough"},
        page_size=5_000,
        max_rows=10_000,
    )
    sensor_borough: dict[str, str] = {}
    for s in sensors:
        sid = str(s.get("sensor_id") or "").strip()
        b = normalize_borough(s.get("borough"))
        if sid and b:
            sensor_borough[sid] = b

    events = _fetch_socrata(
        OPEN_NYC_FLOODNET_EVENTS,
        {"$select": "sensor_id,sensor_name,flood_start_time,flood_end_time,max_depth_inches,duration_mins"},
        page_size=10_000,
        max_rows=50_000,
    )
    recs: list[dict[str, Any]] = []
    for ev in events:
        sid = str(ev.get("sensor_id") or "").strip()
        name = str(ev.get("sensor_name") or "").strip()
        b = sensor_borough.get(sid)
        if not b and " - " in name:
            b = normalize_borough(name.split(" - ", 1)[0])
        if not b:
            b = normalize_borough(sid.split("-", 1)[0])
        if not sid or not b:
            continue
        recs.append({
            "sensor_id": sid,
            "borough": b,
            "start_at": ev.get("flood_start_time"),
            "end_at": ev.get("flood_end_time"),
            "max_depth_in": float(ev.get("max_depth_inches") or 0.0),
            "duration_mins": float(ev.get("duration_mins") or 0.0),
        })

    out_path = lake_dir / "nyc-floodnet-events.parquet"
    if not recs:
        return _preserve_existing_or_write_empty(out_path, ["sensor_id", "borough", "start_at", "end_at", "max_depth_in", "duration_mins"])

    df = pd.DataFrame(recs)
    df["start_at"] = pd.to_datetime(df["start_at"], utc=True, errors="coerce")
    df["end_at"] = pd.to_datetime(df["end_at"], utc=True, errors="coerce").fillna(df["start_at"])
    df = df.dropna(subset=["start_at"]).drop_duplicates(subset=["sensor_id", "start_at"], keep="last").sort_values("start_at").reset_index(drop=True)
    _write_zstd_parquet(df, out_path)
    print(f"backfill_mta: wrote {len(df)} historical FloodNet street flood events -> {out_path}")
    return df


def fetch_311_flood_history(lake_dir: Path, years: int = 5, ref_date: date | None = None) -> pd.DataFrame:
    """Fetches NYC 311 street-flooding reports year-by-year with indexed complaint_type filters."""
    end_d = ref_date or datetime.now(timezone.utc).date()
    start_d = end_d - timedelta(days=365 * max(1, years))
    upper_end = end_d + timedelta(days=1)

    rows: list[dict[str, Any]] = []
    cur = start_d
    while cur < upper_end:
        nxt = min(cur + timedelta(days=366), upper_end)
        lo = cur.strftime("%Y-%m-%dT00:00:00")
        hi = nxt.strftime("%Y-%m-%dT00:00:00")
        try:
            got = _fetch_socrata(
                OPEN_NYC_311,
                {
                    "$select": "created_date,borough",
                    "$where": (
                        "complaint_type IN ('Sewer', 'Street Condition') "
                        "AND descriptor like '%Flood%' "
                        f"AND created_date >= '{lo}' AND created_date < '{hi}'"
                    ),
                    "$order": "created_date DESC",
                },
                page_size=50_000,
                max_rows=100_000,
            )
            rows.extend(got)
            print(f"backfill_mta: fetched {len(got)} 311 flood rows for {cur.isoformat()}..{nxt.isoformat()}")
        except Exception as exc:
            print(f"backfill_mta: soft warning fetching 311 floods {cur.isoformat()}..{nxt.isoformat()}: {exc}")
        cur = nxt

    out_path = lake_dir / "nyc-311-flood-events.parquet"
    recs: list[dict[str, Any]] = []
    for r in rows:
        b = normalize_borough(r.get("borough"))
        dt = r.get("created_date")
        if not b or not dt:
            continue
        recs.append({"borough": b, "created_date": dt})

    if not recs:
        return _preserve_existing_or_write_empty(out_path, ["borough", "event_hour", "report_count"])

    df = pd.DataFrame(recs)
    ts = pd.to_datetime(df["created_date"], errors="coerce")
    ts = ts.dt.tz_localize("America/New_York", ambiguous="NaT", nonexistent="NaT").dt.tz_convert("UTC").dt.floor("h")
    df["event_hour"] = ts
    df = df.dropna(subset=["event_hour"])
    agg = df.groupby(["borough", "event_hour"], as_index=False).size().rename(columns={"size": "report_count"})
    agg["report_count"] = agg["report_count"].astype("int64")
    _write_zstd_parquet(agg, out_path)
    print(f"backfill_mta: wrote {len(agg)} hourly 311 flood report buckets -> {out_path}")
    return agg


def _ducklake_schema(df: pd.DataFrame) -> list[dict[str, str]]:
    out = []
    for c in df.columns:
        dt = df[c].dtype
        if pd.api.types.is_datetime64_any_dtype(dt):
            t = "TIMESTAMP"
        elif pd.api.types.is_bool_dtype(dt):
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
        ("mta-subway-seasonal", lake_dir / "subwaydata-seasonal.parquet", "subwaydata-nyc-5y"),
        ("mta-bus-seasonal", lake_dir / "mta-bus-segment-speeds-seasonal.parquet", "open-ny-bus-multiyear"),
        ("mta-elevator-inventory", lake_dir / "mta-elevator-inventory.parquet", "open-ny-94fv-bak7"),
        ("mta-subway-delays", lake_dir / "mta-subway-delays.parquet", "open-ny-g937-7k7c"),
        ("nyc-weather-boroughs", lake_dir / "nyc-weather-boroughs.parquet", "open-meteo-5boroughs"),
        ("nyc-stop-flood-risk", lake_dir / "nyc-stop-flood-risk.parquet", "nyc-open-data-mrjc-v9pm"),
        ("nyc-floodnet-events", lake_dir / "nyc-floodnet-events.parquet", "nyc-open-data-aq7i-eu5q"),
        ("nyc-311-flood-events", lake_dir / "nyc-311-flood-events.parquet", "nyc-open-data-erm2-nwe9"),
    ]
    part = datetime.now(timezone.utc).strftime("%Y-%m-%d")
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
    parser = argparse.ArgumentParser(description="Backfill 5-year Subwaydata + Open NY seasonal/flood/borough datasets into DuckLake")
    parser.add_argument("--lake-dir", type=Path, default=DEFAULT_LAKE_DIR)
    parser.add_argument("--subway-days", type=int, default=1825)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--skip-subway", action="store_true")
    parser.add_argument("--skip-bus", action="store_true")
    parser.add_argument("--skip-flood", action="store_true")
    parser.add_argument("--register-ducklake", action="store_true")
    args = parser.parse_args()

    args.lake_dir.mkdir(parents=True, exist_ok=True)
    if not args.skip_subway and args.subway_days > 0:
        fetch_subwaydata_year(args.lake_dir, subway_days=args.subway_days, workers=args.workers)
    if not args.skip_bus:
        fetch_bus_seasonal(args.lake_dir)
    fetch_elevator_inventory(args.lake_dir)
    fetch_subway_delays(args.lake_dir)

    if not args.skip_flood:
        end_d = datetime.now(timezone.utc).date() - timedelta(days=1)
        start_d = end_d - timedelta(days=max(1, args.subway_days) - 1)
        ensure_borough_weather(args.lake_dir, start_d, end_d)
        fetch_flood_zones(args.lake_dir)
        fetch_floodnet_history(args.lake_dir)
        fetch_311_flood_history(args.lake_dir, years=5)

    if args.register_ducklake:
        register_backfill_datasets(args.lake_dir)


if __name__ == "__main__":
    main()
