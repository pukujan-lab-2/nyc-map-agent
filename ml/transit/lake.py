"""DuckLake client and local Parquet cache manager backed by Octo workspace APIs."""

from __future__ import annotations

import base64
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
import json
import os
from pathlib import Path
from typing import Any
import urllib.request

import duckdb

DEFAULT_LAKE_DIR = Path.home() / ".cache" / "acs" / "scratch" / "transit-lake"

# Canonical band binning (matching server/features/transit/segments.ts)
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


def _nth_weekday_of_month(year: int, month: int, weekday: int, n: int) -> date:
    first = date(year, month, 1)
    return first + timedelta(days=((weekday - first.weekday()) % 7) + 7 * (n - 1))


def _last_weekday_of_month(year: int, month: int, weekday: int) -> date:
    last = date(year, 12, 31) if month == 12 else (date(year, month + 1, 1) - timedelta(days=1))
    return last - timedelta(days=(last.weekday() - weekday) % 7)


def _observed_fixed(d: date) -> date:
    if d.weekday() == 5:
        return d - timedelta(days=1)
    if d.weekday() == 6:
        return d + timedelta(days=1)
    return d


def us_holiday_dates(years: list[int] | set[int] | range) -> set[date]:
    """Returns US/MTA Sunday-schedule holiday dates (actual + observed) for given years."""
    out: set[date] = set()
    for y in years:
        for fd in (date(y, 1, 1), date(y, 6, 19), date(y, 7, 4), date(y, 11, 11), date(y, 12, 25)):
            out.add(fd)
            out.add(_observed_fixed(fd))
        out.add(_nth_weekday_of_month(y, 1, 0, 3))
        out.add(_nth_weekday_of_month(y, 2, 0, 3))
        out.add(_last_weekday_of_month(y, 5, 0))
        out.add(_nth_weekday_of_month(y, 9, 0, 1))
        out.add(_nth_weekday_of_month(y, 10, 0, 2))
        out.add(_nth_weekday_of_month(y, 11, 3, 4))
    return out


@dataclass(frozen=True)
class OctoConfig:
    base_url: str
    workspace_id: str
    api_key: str

    @classmethod
    def from_env(cls, env_path: Path | None = None) -> "OctoConfig":
        vals: dict[str, str] = {}
        candidates = (
            [env_path]
            if env_path is not None
            else [
                Path("/Users/pujanbajracharya/development/nyc-map-agent/.env"),
                Path("/home/ubuntu/apps/nyc-map-agent.env"),
                Path(".env"),
            ]
        )
        for candidate in candidates:
            if candidate.exists():
                for line in candidate.read_text(encoding="utf-8").splitlines():
                    s = line.strip()
                    if s and not s.startswith("#") and "=" in s:
                        k, v = s.split("=", 1)
                        vals.setdefault(k.strip(), v.strip().strip('"').strip("'"))
        base = (
            os.environ.get("OCTO_BASE_URL")
            or os.environ.get("OCTO_API_URL")
            or vals.get("OCTO_BASE_URL")
            or vals.get("OCTO_API_URL")
            or "https://octodb.design-bakery.com"
        ).rstrip("/")
        ws = os.environ.get("OCTO_WORKSPACE_ID") or vals["OCTO_WORKSPACE_ID"]
        key = os.environ.get("OCTO_API_KEY") or vals["OCTO_API_KEY"]
        return cls(base_url=base, workspace_id=ws, api_key=key)


def octo_request(cfg: OctoConfig, path: str, method: str = "GET", body: dict[str, Any] | None = None, timeout: int = 120) -> dict[str, Any]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(
        cfg.base_url + path,
        data=data,
        method=method,
        headers={
            "Authorization": f"Bearer {cfg.api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "curl/8.7.1",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def list_datasets(cfg: OctoConfig) -> list[dict[str, Any]]:
    return octo_request(cfg, f"/api/workspaces/{cfg.workspace_id}/datasets").get("datasets", [])


def latest_snapshot(cfg: OctoConfig, slug: str) -> dict[str, Any]:
    snaps = octo_request(cfg, f"/api/workspaces/{cfg.workspace_id}/datasets/{slug}/snapshots?order=desc").get("snapshots", [])
    if not snaps:
        raise RuntimeError(f"No DuckLake snapshots found for dataset {slug}")
    return snaps[0]


def register_parquet_part(
    cfg: OctoConfig,
    slug: str,
    parquet_path: Path,
    schema: list[dict[str, str]],
    source: str,
    partition: str,
    append: bool = False,
) -> dict[str, Any]:
    b64 = base64.b64encode(parquet_path.read_bytes()).decode("ascii")
    payload = {
        "dataset": slug,
        "format": "parquet",
        "append": append,
        "schema": schema,
        "provenance": {"source": source, "exportedAt": datetime.now(timezone.utc).isoformat()},
        "parts": [{"partition": partition, "dataBase64": b64}],
    }
    return octo_request(cfg, f"/api/workspaces/{cfg.workspace_id}/datasets", method="POST", body=payload)


def lake_paths(lake_dir: Path = DEFAULT_LAKE_DIR) -> dict[str, Path]:
    return {
        "scores": lake_dir / "scores_full.parquet",
        "obs": lake_dir / "obs.parquet",
        "bus_samples": lake_dir / "bus_samples.parquet",
        "weather": lake_dir / "nyc-weather-hourly.parquet",
        "street_events": lake_dir / "nyc-street-events.parquet",
        "mta_bus_speeds": lake_dir / "mta-bus-segment-speeds.parquet",
        "elevator_outages": lake_dir / "nyc-elevator-outages.parquet",
    }


OPTIONAL_LAKE_SCHEMAS: dict[str, tuple[str, str]] = {
    "subwaydata_seasonal": (
        "subwaydata-seasonal.parquet",
        "SELECT CAST(NULL AS VARCHAR) AS route, CAST(NULL AS SMALLINT) AS dir, CAST(NULL AS VARCHAR) AS from_stop, "
        "CAST(NULL AS VARCHAR) AS to_stop, CAST(NULL AS SMALLINT) AS month, CAST(NULL AS SMALLINT) AS sched, "
        "CAST(NULL AS SMALLINT) AS band, CAST(NULL AS VARCHAR) AS condition, CAST(NULL AS BIGINT) AS sample_n, "
        "CAST(NULL AS DOUBLE) AS med_s, CAST(NULL AS DOUBLE) AS p80_s, CAST(NULL AS DOUBLE) AS avg_rewrites WHERE 1=0",
    ),
    "mta_bus_seasonal": (
        "mta-bus-segment-speeds-seasonal.parquet",
        "SELECT CAST(NULL AS VARCHAR) AS route, CAST(NULL AS SMALLINT) AS month, CAST(NULL AS SMALLINT) AS sched, "
        "CAST(NULL AS SMALLINT) AS hour, CAST(NULL AS BIGINT) AS trip_count, "
        "CAST(NULL AS DOUBLE) AS avg_leg_s, CAST(NULL AS DOUBLE) AS speed_mps WHERE 1=0",
    ),
    "mta_elevator_inventory": (
        "mta-elevator-inventory.parquet",
        "SELECT CAST(NULL AS VARCHAR) AS equipment_id, CAST(NULL AS VARCHAR) AS equipment_type, "
        "CAST(NULL AS VARCHAR) AS station_name, CAST(NULL AS VARCHAR) AS borough, "
        "CAST(NULL AS VARCHAR) AS subway_line, CAST(NULL AS VARCHAR) AS service_status_code, "
        "CAST(NULL AS DOUBLE) AS install_year, CAST(NULL AS DOUBLE) AS modernized_year, "
        "CAST(NULL AS DOUBLE) AS age_years WHERE 1=0",
    ),
    "mta_subway_delays": (
        "mta-subway-delays.parquet",
        "SELECT CAST(NULL AS VARCHAR) AS route, CAST(NULL AS SMALLINT) AS month, "
        "CAST(NULL AS BOOLEAN) AS is_weekend, CAST(NULL AS DOUBLE) AS avg_incidents WHERE 1=0",
    ),
    "weather_boroughs": (
        "nyc-weather-boroughs.parquet",
        "SELECT CAST(NULL AS VARCHAR) AS borough, CAST(NULL AS TIMESTAMP) AS ny_hour, "
        "CAST(NULL AS DOUBLE) AS temp_c, CAST(NULL AS DOUBLE) AS precip_mm, "
        "CAST(NULL AS DOUBLE) AS rain_mm, CAST(NULL AS DOUBLE) AS snow_cm, "
        "CAST(NULL AS DOUBLE) AS wind_kmh, CAST(NULL AS BIGINT) AS weather_code WHERE 1=0",
    ),
    "stop_flood_risk": (
        "nyc-stop-flood-risk.parquet",
        "SELECT CAST(NULL AS VARCHAR) AS station_id, CAST(NULL AS VARCHAR) AS borough, "
        "CAST(NULL AS DOUBLE) AS flood_risk_index, CAST(NULL AS DOUBLE) AS storm_surge_index WHERE 1=0",
    ),
    "floodnet_events": (
        "nyc-floodnet-events.parquet",
        "SELECT CAST(NULL AS VARCHAR) AS sensor_id, CAST(NULL AS VARCHAR) AS borough, "
        "CAST(NULL AS TIMESTAMPTZ) AS start_at, CAST(NULL AS TIMESTAMPTZ) AS end_at, "
        "CAST(NULL AS DOUBLE) AS max_depth_in, CAST(NULL AS DOUBLE) AS duration_mins WHERE 1=0",
    ),
    "flood_311_events": (
        "nyc-311-flood-events.parquet",
        "SELECT CAST(NULL AS VARCHAR) AS borough, CAST(NULL AS TIMESTAMPTZ) AS event_hour, "
        "CAST(NULL AS BIGINT) AS report_count WHERE 1=0",
    ),
    "bus_street_context": (
        "nyc-bus-street-context.parquet",
        "SELECT CAST(NULL AS VARCHAR) AS route, CAST(NULL AS VARCHAR) AS from_stop, "
        "CAST(NULL AS VARCHAR) AS to_stop, CAST(NULL AS DOUBLE) AS segment_dist_m, "
        "CAST(NULL AS INTEGER) AS signal_count, CAST(NULL AS DOUBLE) AS signals_per_km, "
        "CAST(NULL AS INTEGER) AS has_tsp_signal, CAST(NULL AS INTEGER) AS has_queue_jump, "
        "CAST(NULL AS INTEGER) AS has_bus_lane, CAST(NULL AS INTEGER) AS is_busway, "
        "CAST(NULL AS INTEGER) AS bus_lane_install_year, CAST(NULL AS VARCHAR) AS bus_lane_open_date, "
        "CAST(NULL AS INTEGER) AS bus_lane_hours_24_7, CAST(NULL AS INTEGER) AS stop_sign_count, "
        "CAST(NULL AS INTEGER) AS has_stop_sign, CAST(NULL AS VARCHAR) AS stop_sign_open_date WHERE 1=0",
    ),
    "bus_camera_routes": (
        "nyc-bus-camera-routes.parquet",
        "SELECT CAST(NULL AS VARCHAR) AS route, CAST(NULL AS VARCHAR) AS program, "
        "CAST(NULL AS VARCHAR) AS implementation_date WHERE 1=0",
    ),
}


def optional_lake_paths(lake_dir: Path = DEFAULT_LAKE_DIR) -> dict[str, Path]:
    return {name: lake_dir / fname for name, (fname, _) in OPTIONAL_LAKE_SCHEMAS.items()}


def configure_duckdb(
    con: duckdb.DuckDBPyConnection,
    temp_dir: Path | None = None,
    memory_limit: str | None = None,
    threads: int | None = None,
) -> duckdb.DuckDBPyConnection:
    """Applies bounded memory, thread, and disk-spill limits so jobs stay inside cgroup caps."""
    mem = (memory_limit or os.environ.get("TRANSIT_DUCKDB_MEMORY_LIMIT", "1536MB")).strip()
    thr_raw = threads if threads is not None else int(os.environ.get("TRANSIT_DUCKDB_THREADS", "2"))
    thr = max(1, int(thr_raw))
    quoted_mem = mem.replace("'", "''")
    con.execute(f"SET memory_limit = '{quoted_mem}'")
    con.execute(f"SET threads = {thr}")
    con.execute("SET preserve_insertion_order = false")
    if temp_dir is not None:
        temp_dir.mkdir(parents=True, exist_ok=True)
        quoted_tmp = str(temp_dir).replace("'", "''")
        con.execute(f"SET temp_directory = '{quoted_tmp}'")
    return con


def open_lake_connection(
    lake_dir: Path = DEFAULT_LAKE_DIR,
    memory_limit: str | None = None,
    threads: int | None = None,
) -> duckdb.DuckDBPyConnection:
    """Opens an in-memory DuckDB connection with named views over required + optional Zstd Parquet snapshots."""
    paths = lake_paths(lake_dir)
    missing = [k for k, p in paths.items() if not p.exists()]
    if missing:
        raise FileNotFoundError(f"Missing DuckLake Parquet snapshots in {lake_dir}: {missing}")
    con = configure_duckdb(
        duckdb.connect(":memory:"),
        temp_dir=lake_dir / ".duckdb-tmp",
        memory_limit=memory_limit,
        threads=threads,
    )
    for name, path in paths.items():
        quoted = str(path).replace("'", "''")
        con.execute(f"CREATE OR REPLACE VIEW {name} AS SELECT * FROM read_parquet('{quoted}')")
    for name, (fname, empty_sql) in OPTIONAL_LAKE_SCHEMAS.items():
        opt_path = lake_dir / fname
        if opt_path.exists():
            quoted = str(opt_path).replace("'", "''")
            con.execute(f"CREATE OR REPLACE VIEW {name} AS SELECT * FROM read_parquet('{quoted}')")
        else:
            con.execute(f"CREATE OR REPLACE VIEW {name} AS {empty_sql}")
    return con
