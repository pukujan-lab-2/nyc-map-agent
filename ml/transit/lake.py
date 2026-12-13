"""DuckLake client and local Parquet cache manager backed by Octo workspace APIs."""

from __future__ import annotations

import base64
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import os
from pathlib import Path
from typing import Any
import urllib.request

import duckdb

DEFAULT_LAKE_DIR = Path.home() / ".cache" / "acs" / "scratch" / "transit-lake"


@dataclass(frozen=True)
class OctoConfig:
    base_url: str
    workspace_id: str
    api_key: str

    @classmethod
    def from_env(cls, env_path: Path | None = None) -> "OctoConfig":
        vals: dict[str, str] = {}
        candidate = env_path or Path("/Users/pujanbajracharya/development/nyc-map-agent/.env")
        if candidate.exists():
            for line in candidate.read_text(encoding="utf-8").splitlines():
                s = line.strip()
                if s and not s.startswith("#") and "=" in s:
                    k, v = s.split("=", 1)
                    vals[k.strip()] = v.strip().strip('"').strip("'")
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


def open_lake_connection(lake_dir: Path = DEFAULT_LAKE_DIR) -> duckdb.DuckDBPyConnection:
    """Opens an in-memory DuckDB connection with named views over the local Zstd Parquet snapshots."""
    paths = lake_paths(lake_dir)
    missing = [k for k, p in paths.items() if not p.exists()]
    if missing:
        raise FileNotFoundError(f"Missing DuckLake Parquet snapshots in {lake_dir}: {missing}")
    con = duckdb.connect(":memory:")
    for name, path in paths.items():
        quoted = str(path).replace("'", "''")
        con.execute(f"CREATE OR REPLACE VIEW {name} AS SELECT * FROM read_parquet('{quoted}')")
    return con
