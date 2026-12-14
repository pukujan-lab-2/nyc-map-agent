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
OPEN_NY_BUS_STOPS = "2ucp-7wg5"
OPEN_NY_BUS_CAMERA_ROUTES = "ki2b-sg5y"
OPEN_NYC_BUS_LANES = "ycrg-ses3"
OPEN_NYC_TSP_SIGNALS = "ps5m-zmfg"
OPEN_NYC_QUEUE_JUMP_SIGNALS = "9tj3-ecrv"
OPEN_NYC_CENTERLINE = "inkn-q76z"
OPEN_NYC_STOP_SIGNS = "qt6m-xctn"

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


def _fetch_socrata(
    dataset_id: str,
    params: dict[str, Any],
    page_size: int = 50_000,
    max_rows: int = 400_000,
    domain: str = "data.ny.gov",
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    offset = 0
    while len(rows) < max_rows:
        q = {**params, "$limit": page_size, "$offset": offset}
        url = f"https://{domain}/resource/{dataset_id}.json?" + urllib.parse.urlencode(q)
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


_STREET_SUFFIX_MAP = {
    "AVENUE": "AV", "AVE": "AV", "STREET": "ST", "STR": "ST",
    "ROAD": "RD", "BOULEVARD": "BLVD", "DRIVE": "DR", "PLACE": "PL",
    "LANE": "LN", "PARKWAY": "PKWY", "PKY": "PKWY", "COURT": "CT",
    "TERRACE": "TER", "EXPRESSWAY": "EXPY", "TURNPIKE": "TPKE", "HIGHWAY": "HWY",
}


def norm_street_name(raw: Any) -> str:
    """Normalizes NYC street names across CSCL centerlines and DOT stop-sign orders."""
    import re

    cleaned = re.sub(r"[^A-Z0-9\s]", " ", str(raw or "").upper()).strip()
    if not cleaned:
        return ""
    tokens: list[str] = []
    for tok in cleaned.split():
        m = re.match(r"^(\d+)(?:ST|ND|RD|TH)$", tok)
        if m:
            tokens.append(m.group(1))
        else:
            tokens.append(_STREET_SUFFIX_MAP.get(tok, tok))
    return " ".join(tokens)


def ny_sp_to_wgs84(x_ft: float, y_ft: float) -> tuple[float, float] | None:
    """Converts NY Long Island State Plane feet (EPSG:2263) to WGS84 (lon, lat)."""
    import math

    if not (800_000.0 <= x_ft <= 1_200_000.0 and 80_000.0 <= y_ft <= 350_000.0):
        return None
    a = 6_378_137.0
    f = 1.0 / 298.257222101
    e = math.sqrt(2 * f - f * f)
    phi0 = math.radians(40.0 + 10.0 / 60.0)
    phi1 = math.radians(40.0 + 40.0 / 60.0)
    phi2 = math.radians(41.0 + 2.0 / 60.0)
    lam0 = math.radians(-74.0)
    fe = 300_000.0
    ft_to_m = 1200.0 / 3937.0

    def m_fn(phi: float) -> float:
        return math.cos(phi) / math.sqrt(1.0 - (e * math.sin(phi)) ** 2)

    def t_fn(phi: float) -> float:
        s = e * math.sin(phi)
        return math.tan(math.pi / 4.0 - phi / 2.0) / ((1.0 - s) / (1.0 + s)) ** (e / 2.0)

    m1, m2 = m_fn(phi1), m_fn(phi2)
    t0, t1, t2 = t_fn(phi0), t_fn(phi1), t_fn(phi2)
    n = (math.log(m1) - math.log(m2)) / (math.log(t1) - math.log(t2))
    big_f = m1 / (n * (t1 ** n))
    rho0 = a * big_f * (t0 ** n)

    x = x_ft * ft_to_m - fe
    y = y_ft * ft_to_m
    rho = math.hypot(x, rho0 - y)
    theta = math.atan2(x, rho0 - y)
    t = (rho / (a * big_f)) ** (1.0 / n)
    phi = math.pi / 2.0 - 2.0 * math.atan(t)
    for _ in range(6):
        s = e * math.sin(phi)
        phi = math.pi / 2.0 - 2.0 * math.atan(t * ((1.0 - s) / (1.0 + s)) ** (e / 2.0))
    lam = theta / n + lam0
    lon = round(math.degrees(lam), 6)
    lat = round(math.degrees(phi), 6)
    if not (-74.3 <= lon <= -73.65 and 40.45 <= lat <= 40.95):
        return None
    return lon, lat


def _bus_route_aliases(route: Any) -> list[str]:
    rt = str(route or "").strip().upper()
    if not rt:
        return []
    out = [rt]
    if rt.endswith("+") and len(rt) > 1:
        out.append(rt[:-1] + "-SBS")
    elif rt.endswith("-SBS") and len(rt) > 4:
        out.append(rt[:-4] + "+")
    return list(dict.fromkeys(out))


def parse_bus_lane_open_date(open_dates: Any, year1: Any, fallback_year: int | None = None) -> tuple[int, str]:
    """Parses earliest valid installation year and ISO date from DOT Bus Lanes fields."""
    parsed_dates: list[date] = []
    raw = str(open_dates or "").strip()
    if raw:
        for token in raw.replace(";", ",").split(","):
            t = token.strip()
            if not t:
                continue
            for fmt in ("%m/%d/%Y", "%m/%d/%y", "%Y-%m-%d"):
                try:
                    d = datetime.strptime(t, fmt).date()
                    if 1990 <= d.year <= 2035:
                        parsed_dates.append(d)
                    break
                except ValueError:
                    continue
    if parsed_dates:
        earliest = min(parsed_dates)
        return earliest.year, earliest.isoformat()

    try:
        y = int(float(str(year1 or "").strip()))
    except ValueError:
        y = 0
    if 1990 <= y <= 2035:
        return y, f"{y}-01-01"
    if fallback_year and 1990 <= fallback_year <= 2035:
        return fallback_year, f"{fallback_year}-01-01"
    return 0, ""


def _point_seg_dist_m(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    import math

    ky = 111_320.0
    kx = ky * math.cos(math.radians((ay + by) * 0.5))
    dx = (bx - ax) * kx
    dy = (by - ay) * ky
    vx = (px - ax) * kx
    vy = (py - ay) * ky
    l2 = dx * dx + dy * dy
    u = max(0.0, min(1.0, (vx * dx + vy * dy) / l2)) if l2 > 0 else 0.0
    return math.hypot(vx - u * dx, vy - u * dy)


class _SpatialGrid:
    """Fast 0.002-degree grid (~220m) for matching NYC intersections and bus lanes onto stop stretches."""

    def __init__(self, cell: float = 0.002) -> None:
        self.cell = cell
        self.buckets: dict[tuple[int, int], list[tuple[float, float, Any]]] = {}

    def add(self, lon: float, lat: float, payload: Any) -> None:
        cx = int(lon // self.cell)
        cy = int(lat // self.cell)
        self.buckets.setdefault((cx, cy), []).append((lon, lat, payload))

    def query_segment(self, ax: float, ay: float, bx: float, by: float) -> list[tuple[float, float, Any]]:
        lo_x = int(min(ax, bx) // self.cell) - 1
        hi_x = int(max(ax, bx) // self.cell) + 1
        lo_y = int(min(ay, by) // self.cell) - 1
        hi_y = int(max(ay, by) // self.cell) + 1
        hits: list[tuple[float, float, Any]] = []
        for cx in range(lo_x, hi_x + 1):
            for cy in range(lo_y, hi_y + 1):
                pts = self.buckets.get((cx, cy))
                if pts:
                    hits.extend(pts)
        return hits


def fetch_bus_camera_routes(lake_dir: Path) -> pd.DataFrame:
    """Fetches MTA Automated Camera Enforced Bus Routes (ki2b-sg5y) with start dates."""
    out_path = lake_dir / "nyc-bus-camera-routes.parquet"
    cols = ["route", "program", "implementation_date"]
    try:
        rows = _fetch_socrata(
            OPEN_NY_BUS_CAMERA_ROUTES,
            {"$select": "route,program,implementation_date", "$order": "implementation_date ASC"},
            page_size=5_000,
            max_rows=20_000,
            domain="data.ny.gov",
        )
    except Exception as exc:
        print(f"backfill_mta: soft warning fetching bus camera routes: {exc}")
        return _preserve_existing_or_write_empty(out_path, cols)

    recs: list[dict[str, str]] = []
    for r in rows:
        imp_raw = str(r.get("implementation_date") or "").strip()[:10]
        if len(imp_raw) < 10:
            continue
        prog = str(r.get("program") or "ACE").strip().upper()
        for alias in _bus_route_aliases(r.get("route")):
            recs.append({"route": alias, "program": prog, "implementation_date": imp_raw})

    if not recs:
        return _preserve_existing_or_write_empty(out_path, cols)

    df = pd.DataFrame(recs)
    df = df.sort_values("implementation_date").drop_duplicates(subset=["route"], keep="first").reset_index(drop=True)
    _write_zstd_parquet(df, out_path)
    print(f"backfill_mta: wrote {len(df)} automated camera-enforced bus route rows -> {out_path}")
    return df


def _collect_bus_segment_pairs(lake_dir: Path) -> list[tuple[str, str, str]]:
    pairs: set[tuple[str, str, str]] = set()
    con = duckdb.connect(":memory:")
    try:
        scores_p = lake_dir / "scores_full.parquet"
        if scores_p.exists():
            q = str(scores_p).replace("'", "''")
            for rt, f, t in con.execute(
                f"SELECT DISTINCT upper(route), from_stop, to_stop FROM read_parquet('{q}') WHERE system = 'bus'"
            ).fetchall():
                if rt and f and t:
                    pairs.add((str(rt), str(f), str(t)))
        samples_p = lake_dir / "bus_samples.parquet"
        if samples_p.exists():
            q = str(samples_p).replace("'", "''")
            for rt, f, t in con.execute(
                f"SELECT DISTINCT upper(route), from_stop, to_stop FROM read_parquet('{q}')"
            ).fetchall():
                if rt and f and t:
                    pairs.add((str(rt), str(f), str(t)))
    finally:
        con.close()
    return sorted(pairs)


def _sample_polyline(coords: list[Any], step_m: float = 40.0) -> list[tuple[float, float]]:
    import math

    pts: list[tuple[float, float]] = []
    prev: tuple[float, float] | None = None
    for c in coords:
        if not isinstance(c, (list, tuple)) or len(c) < 2:
            continue
        lon, lat = float(c[0]), float(c[1])
        if prev is not None:
            kx = 111_320.0 * math.cos(math.radians(lat))
            dist = math.hypot((lon - prev[0]) * kx, (lat - prev[1]) * 111_320.0)
            steps = max(1, int(dist // step_m))
            for k in range(1, steps):
                u = k / steps
                pts.append((prev[0] + u * (lon - prev[0]), prev[1] + u * (lat - prev[1])))
        pts.append((lon, lat))
        prev = (lon, lat)
    return pts


def build_bus_street_context_rows(
    segments: list[tuple[str, str, str]],
    stop_coords: dict[str, tuple[float, float]],
    intersections: list[tuple[float, float]],
    tsp_pts: list[tuple[float, float]],
    queue_jump_pts: list[tuple[float, float]],
    bus_lane_rows: list[dict[str, Any]],
    stop_signs: list[tuple[float, float, str, str]] | None = None,
    street_pts: list[tuple[float, float, str]] | None = None,
    ref_year: int | None = None,
) -> pd.DataFrame:
    """Spatially joins bus stop-to-stop stretches with intersections, TSP, queue jumps, bus lanes, and stop signs."""
    import math

    cols = [
        "route", "from_stop", "to_stop", "segment_dist_m",
        "signal_count", "signals_per_km", "has_tsp_signal", "has_queue_jump",
        "has_bus_lane", "is_busway", "bus_lane_install_year",
        "bus_lane_open_date", "bus_lane_hours_24_7",
        "stop_sign_count", "has_stop_sign", "stop_sign_open_date",
    ]
    year_now = ref_year or datetime.now(timezone.utc).year
    sig_grid = _SpatialGrid()
    for lon, lat in intersections:
        sig_grid.add(lon, lat, (round(lon, 4), round(lat, 4)))
    tsp_grid = _SpatialGrid()
    for lon, lat in tsp_pts:
        tsp_grid.add(lon, lat, True)
    qj_grid = _SpatialGrid()
    for lon, lat in queue_jump_pts:
        qj_grid.add(lon, lat, True)
    lane_grid = _SpatialGrid()
    for lane in bus_lane_rows:
        meta = (
            bool(lane.get("is_busway")),
            int(lane.get("install_year") or 0),
            str(lane.get("open_date") or ""),
            bool(lane.get("hours_24_7")),
        )
        for lon, lat in lane.get("points") or []:
            lane_grid.add(lon, lat, meta)
    sign_grid = _SpatialGrid()
    for lon, lat, on_st, odate in (stop_signs or []):
        sign_grid.add(lon, lat, (on_st, odate, (round(lon, 4), round(lat, 4))))
    st_grid = _SpatialGrid()
    for lon, lat, sname in (street_pts or []):
        if sname:
            st_grid.add(lon, lat, sname)

    recs: list[dict[str, Any]] = []
    for route, from_stop, to_stop in segments:
        fa = stop_coords.get(from_stop) or stop_coords.get(from_stop.removeprefix("MTA_"))
        fb = stop_coords.get(to_stop) or stop_coords.get(to_stop.removeprefix("MTA_"))
        if not fa or not fb:
            continue
        ax, ay = fa
        bx, by = fb
        kx = 111_320.0 * math.cos(math.radians((ay + by) * 0.5))
        dist_m = math.hypot((bx - ax) * kx, (by - ay) * 111_320.0)
        if dist_m <= 1.0 or dist_m > 15_000.0:
            continue

        seen_sigs: set[tuple[float, float]] = set()
        for px, py, snap in sig_grid.query_segment(ax, ay, bx, by):
            if _point_seg_dist_m(px, py, ax, ay, bx, by) <= 45.0:
                seen_sigs.add(snap)
        sig_n = len(seen_sigs)
        sig_per_km = round(sig_n / max(dist_m / 1000.0, 0.1), 2)

        has_tsp = int(any(_point_seg_dist_m(px, py, ax, ay, bx, by) <= 55.0 for px, py, _ in tsp_grid.query_segment(ax, ay, bx, by)))
        has_qj = int(any(_point_seg_dist_m(px, py, ax, ay, bx, by) <= 55.0 for px, py, _ in qj_grid.query_segment(ax, ay, bx, by)))

        matched_lanes = [
            meta
            for px, py, meta in lane_grid.query_segment(ax, ay, bx, by)
            if _point_seg_dist_m(px, py, ax, ay, bx, by) <= 45.0
        ]
        has_lane = int(bool(matched_lanes))
        is_busway = int(any(m[0] for m in matched_lanes))
        hours_24_7 = int(any(m[3] for m in matched_lanes))
        open_dates = sorted(m[2] for m in matched_lanes if m[2])
        years = [m[1] for m in matched_lanes if m[1] > 0]
        if open_dates:
            open_date = open_dates[0]
            install_yr = int(open_date[:4])
        elif years:
            install_yr = min(years)
            open_date = f"{install_yr}-01-01"
        elif has_lane:
            install_yr = year_now
            open_date = f"{year_now}-01-01"
        else:
            install_yr = 0
            open_date = ""

        # Directional stop-sign matching along dominant segment street(s)
        seg_streets: set[str] = set()
        for px, py, sname in st_grid.query_segment(ax, ay, bx, by):
            if _point_seg_dist_m(px, py, ax, ay, bx, by) <= 25.0:
                seg_streets.add(sname)

        seen_signs: set[tuple[float, float]] = set()
        sign_dates: list[str] = []
        max_sign_dist = 35.0 if seg_streets else 25.0
        for px, py, (on_st, odate, snap) in sign_grid.query_segment(ax, ay, bx, by):
            if seg_streets and on_st not in seg_streets:
                continue
            if _point_seg_dist_m(px, py, ax, ay, bx, by) <= max_sign_dist:
                seen_signs.add(snap)
                if odate:
                    sign_dates.append(odate)
        stop_sign_n = len(seen_signs)
        has_stop_sign = int(stop_sign_n > 0)
        stop_sign_open = min(sign_dates) if sign_dates else ""

        recs.append({
            "route": route,
            "from_stop": from_stop,
            "to_stop": to_stop,
            "segment_dist_m": round(dist_m, 1),
            "signal_count": sig_n,
            "signals_per_km": sig_per_km,
            "has_tsp_signal": has_tsp,
            "has_queue_jump": has_qj,
            "has_bus_lane": has_lane,
            "is_busway": is_busway,
            "bus_lane_install_year": install_yr,
            "bus_lane_open_date": open_date,
            "bus_lane_hours_24_7": hours_24_7,
            "stop_sign_count": stop_sign_n,
            "has_stop_sign": has_stop_sign,
            "stop_sign_open_date": stop_sign_open,
        })

    return pd.DataFrame(recs) if recs else pd.DataFrame(columns=cols)


def fetch_bus_street_context(lake_dir: Path, ref_year: int | None = None) -> pd.DataFrame:
    """Fetches MTA bus stops, DOT Bus Lanes (incl. 2025/2026), TSP, Queue Jumps, stop signs, and CSCL intersections."""
    out_path = lake_dir / "nyc-bus-street-context.parquet"
    cols = [
        "route", "from_stop", "to_stop", "segment_dist_m",
        "signal_count", "signals_per_km", "has_tsp_signal", "has_queue_jump",
        "has_bus_lane", "is_busway", "bus_lane_install_year",
        "bus_lane_open_date", "bus_lane_hours_24_7",
        "stop_sign_count", "has_stop_sign", "stop_sign_open_date",
    ]
    segments = _collect_bus_segment_pairs(lake_dir)
    if not segments:
        return _preserve_existing_or_write_empty(out_path, cols)

    try:
        raw_stops = _fetch_socrata(
            OPEN_NY_BUS_STOPS,
            {"$select": "stop_id,latitude,longitude", "$where": "in_effect='true'"},
            page_size=50_000,
            max_rows=60_000,
            domain="data.ny.gov",
        )
        raw_lanes = _fetch_socrata(
            OPEN_NYC_BUS_LANES,
            {"$select": "the_geom,year1,open_dates,lane_type,lane_type1,lane_type2,hours,days"},
            page_size=10_000,
            max_rows=50_000,
            domain="data.cityofnewyork.us",
        )
        raw_tsp = _fetch_socrata(
            OPEN_NYC_TSP_SIGNALS,
            {"$select": "latitude,longitude"},
            page_size=10_000,
            max_rows=20_000,
            domain="data.cityofnewyork.us",
        )
        raw_qj = _fetch_socrata(
            OPEN_NYC_QUEUE_JUMP_SIGNALS,
            {"$select": "latitude,longitude"},
            page_size=5_000,
            max_rows=10_000,
            domain="data.cityofnewyork.us",
        )
        raw_centerline = _fetch_socrata(
            OPEN_NYC_CENTERLINE,
            {"$select": "street_name,full_street_name,the_geom", "$where": "rw_type='1'"},
            page_size=50_000,
            max_rows=200_000,
            domain="data.cityofnewyork.us",
        )
    except Exception as exc:
        print(f"backfill_mta: soft warning fetching bus street context layers: {exc}")
        return _preserve_existing_or_write_empty(out_path, cols)

    stop_signs: list[tuple[float, float, str, str]] = []
    try:
        raw_signs = _fetch_socrata(
            OPEN_NYC_STOP_SIGNS,
            {
                "$select": "on_street,sign_x_coord,sign_y_coord,order_completed_on_date",
                "$where": "record_type='Current' AND sign_code like 'R1-1%'",
            },
            page_size=50_000,
            max_rows=60_000,
            domain="data.cityofnewyork.us",
        )
        for sg in raw_signs:
            on_st = norm_street_name(sg.get("on_street"))
            if not on_st:
                continue
            try:
                pt = ny_sp_to_wgs84(float(sg["sign_x_coord"]), float(sg["sign_y_coord"]))
            except (KeyError, TypeError, ValueError):
                continue
            if not pt:
                continue
            odate_raw = str(sg.get("order_completed_on_date") or "").strip()[:10]
            odate = odate_raw if len(odate_raw) == 10 else ""
            stop_signs.append((pt[0], pt[1], on_st, odate))
    except Exception as exc:
        print(f"backfill_mta: soft warning fetching stop signs: {exc}")

    stop_coords: dict[str, tuple[float, float]] = {}
    for s in raw_stops:
        sid = str(s.get("stop_id") or "").strip().removeprefix("MTA_")
        try:
            lat = float(s["latitude"])
            lon = float(s["longitude"])
        except (KeyError, TypeError, ValueError):
            continue
        if sid and 40.4 <= lat <= 41.0 and -74.3 <= lon <= -73.6:
            stop_coords.setdefault(sid, (lon, lat))

    if not stop_coords:
        return _preserve_existing_or_write_empty(out_path, cols)

    # Extract true cross-street intersections + centerline street points for directional stop-sign matching
    node_streets: dict[tuple[float, float], set[str]] = {}
    street_pts: list[tuple[float, float, str]] = []
    for seg in raw_centerline:
        sname = str(seg.get("street_name") or "").strip().upper()
        full_norm = norm_street_name(seg.get("full_street_name") or sname)
        geom = seg.get("the_geom") or {}
        lines = geom.get("coordinates") or []
        if not sname or not isinstance(lines, list):
            continue
        for line in lines:
            if not isinstance(line, list) or len(line) < 2:
                continue
            if full_norm:
                mid = line[len(line) // 2]
                for pt_raw in (line[0], mid, line[-1]):
                    if isinstance(pt_raw, list) and len(pt_raw) >= 2:
                        street_pts.append((float(pt_raw[0]), float(pt_raw[1]), full_norm))
            for endpoint in (line[0], line[-1]):
                if isinstance(endpoint, list) and len(endpoint) >= 2:
                    key = (round(float(endpoint[0]), 4), round(float(endpoint[1]), 4))
                    node_streets.setdefault(key, set()).add(sname)
    intersections = [pt for pt, names in node_streets.items() if len(names) >= 2]

    def _pts_from_rows(rows: list[dict[str, Any]]) -> list[tuple[float, float]]:
        out: list[tuple[float, float]] = []
        for r in rows:
            try:
                out.append((float(r["longitude"]), float(r["latitude"])))
            except (KeyError, TypeError, ValueError):
                continue
        return out

    tsp_pts = _pts_from_rows(raw_tsp)
    qj_pts = _pts_from_rows(raw_qj)

    bus_lane_rows: list[dict[str, Any]] = []
    for ln in raw_lanes:
        geom = ln.get("the_geom") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates") or []
        parts = [coords] if gtype == "LineString" else (coords if gtype == "MultiLineString" else [])
        pts: list[tuple[float, float]] = []
        for part in parts:
            pts.extend(_sample_polyline(part, step_m=40.0))
        if not pts:
            continue
        lane_desc = " ".join(str(ln.get(k) or "") for k in ("lane_type", "lane_type1", "lane_type2")).lower()
        hrs = str(ln.get("hours") or "").lower()
        days = str(ln.get("days") or "").lower()
        install_yr, open_date = parse_bus_lane_open_date(ln.get("open_dates"), ln.get("year1"))
        bus_lane_rows.append({
            "points": pts,
            "is_busway": "busway" in lane_desc,
            "install_year": install_yr,
            "open_date": open_date,
            "hours_24_7": ("24" in hrs and ("7" in days or "24/7" in hrs)),
        })

    # Optional Overpass enrichment for newly mapped OSM bus lanes & traffic signals (soft fallback)
    try:
        q = (
            '[out:json][timeout:18];('
            'way["bus:lanes"](40.49,-74.26,40.92,-73.70);'
            'way["lanes:bus"](40.49,-74.26,40.92,-73.70);'
            ');out center;'
        )
        req = urllib.request.Request(
            "https://overpass-api.de/api/interpreter",
            data=urllib.parse.urlencode({"data": q}).encode("utf-8"),
            headers={"User-Agent": "nyc-map-agent/1.0"},
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            els = json.loads(resp.read().decode("utf-8")).get("elements") or []
        yr_now = ref_year or datetime.now(timezone.utc).year
        for el in els:
            ctr = el.get("center") or {}
            if "lon" in ctr and "lat" in ctr:
                bus_lane_rows.append({
                    "points": [(float(ctr["lon"]), float(ctr["lat"]))],
                    "is_busway": False,
                    "install_year": yr_now,
                    "open_date": f"{yr_now}-01-01",
                    "hours_24_7": False,
                })
    except Exception:
        pass

    df = build_bus_street_context_rows(
        segments,
        stop_coords,
        intersections,
        tsp_pts,
        qj_pts,
        bus_lane_rows,
        stop_signs=stop_signs,
        street_pts=street_pts,
        ref_year=ref_year,
    )
    if df.empty:
        return _preserve_existing_or_write_empty(out_path, cols)
    _write_zstd_parquet(df, out_path)
    print(f"backfill_mta: wrote {len(df)} bus street-context rows -> {out_path}")
    return df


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
        ("nyc-bus-street-context", lake_dir / "nyc-bus-street-context.parquet", "nyc-open-data-ycrg-ses3-inkn-q76z"),
        ("nyc-bus-camera-routes", lake_dir / "nyc-bus-camera-routes.parquet", "open-ny-ki2b-sg5y"),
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
    parser.add_argument(
        "--only",
        action="append",
        choices=["all", "subway", "bus", "flood", "bus_street_context", "bus_camera_routes"],
        help="Run only named backfill target(s); defaults to all",
    )
    parser.add_argument("--register-ducklake", action="store_true")
    args = parser.parse_args()

    args.lake_dir.mkdir(parents=True, exist_ok=True)
    only = set(args.only or ["all"])
    run_all = "all" in only

    if (run_all and not args.skip_subway and args.subway_days > 0) or ("subway" in only and args.subway_days > 0):
        fetch_subwaydata_year(args.lake_dir, subway_days=args.subway_days, workers=args.workers)
    if (run_all and not args.skip_bus) or ("bus" in only):
        fetch_bus_seasonal(args.lake_dir)
    if run_all:
        fetch_elevator_inventory(args.lake_dir)
        fetch_subway_delays(args.lake_dir)
    if (run_all and not args.skip_bus) or ("bus_camera_routes" in only):
        fetch_bus_camera_routes(args.lake_dir)
    if (run_all and not args.skip_bus) or ("bus_street_context" in only):
        fetch_bus_street_context(args.lake_dir)

    if (run_all and not args.skip_flood) or ("flood" in only):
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
