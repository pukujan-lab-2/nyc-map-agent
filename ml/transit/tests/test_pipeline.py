"""Unit and integration tests for transit ML pipeline modules (corridors, features, river, ruptures, lifelines, gate)."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import pytest

from ml.transit.changepoints import detect_series_changepoints
from ml.transit.corridors import build_corridors
from ml.transit.elevators import fit_elevator_survival
from ml.transit.features import assert_temporal_split
from ml.transit.gate import evaluate_system_gate
from ml.transit.lake import OctoConfig
from ml.transit.online_river import run_river_stream
from ml.transit.publish import sql_query
from ml.transit.retrain_job import _query_time_slices, compute_train_cutoff
from ml.transit.train_ml import apply_lookup_predictions, compile_serving_adjustments


def test_corridors_extraction_from_subway_json() -> None:
    sub_json = Path(__file__).resolve().parents[3] / "public" / "transit" / "subway.json"
    if not sub_json.exists():
        pytest.skip("subway.json not present in worktree")
    res = build_corridors(sub_json)
    assert len(res["segments"]) > 500
    assert "queens_blvd" in res["corridors"]
    assert "eighth_ave" in res["corridors"]
    assert len(res["interlocking_stop_ids"]) >= 10


def test_assert_temporal_split_blocks_overlap() -> None:
    tr = pd.DataFrame({"scored_at": ["2026-11-26T10:00:00Z", "2026-11-27T01:00:00Z"]})
    ev = pd.DataFrame({"scored_at": ["2026-11-27T00:00:00Z"]})
    with pytest.raises(AssertionError, match="Temporal leakage"):
        assert_temporal_split(tr, ev)

    tr_ok = pd.DataFrame({"scored_at": ["2026-11-26T23:59:00Z"]})
    assert_temporal_split(tr_ok, ev)


def test_ruptures_detects_step_shift_and_ignores_flat() -> None:
    rng = np.random.default_rng(7)
    flat = 1.0 + rng.normal(0.0, 0.02, size=60)
    shifted = np.concatenate([1.0 + rng.normal(0.0, 0.02, size=30), 1.45 + rng.normal(0.0, 0.02, size=30)])
    assert detect_series_changepoints(flat, penalty=2.5, min_size=4) == []
    bkps = detect_series_changepoints(shifted, penalty=2.5, min_size=4)
    assert len(bkps) >= 1
    assert any(24 <= b <= 36 for b in bkps)


def test_lifelines_monotonic_repair_quantiles() -> None:
    df = pd.DataFrame([
        {
            "equipment_id": f"EL{i}",
            "station": "Test Sq",
            "borough": "MN",
            "trainno": "1/2/3",
            "equipmenttype": "EL",
            "serving": "street to mezzanine",
            "ada": True,
            "redundant": i % 2 == 0,
            "is_upcoming": True,
            "is_active": True,
            "outagedate": "12/01/2026 08:00:00 AM",
            "estimatedreturntoservice": f"12/01/2026 {10 + (i % 4):02d}:00:00 PM" if i % 4 else "12/02/2026 02:00:00 AM",
            "reason": "Maintenance" if i % 3 else "Repair",
        }
        for i in range(1, 20)
    ])
    res = fit_elevator_survival(df, now_utc=datetime(2026, 12, 13, 12, 0, tzinfo=timezone.utc))
    assert res["fitted"] is True
    assert res["total_elevators_modeled"] == 19
    for eq in res["equipment"]:
        assert eq["p80_repair_h"] >= eq["median_repair_h"] >= 0
        assert 0.0 <= eq["risk_24h"] <= 1.0


def test_gate_rejects_bad_candidate_and_accepts_winner() -> None:
    err_base = np.array([40.0, -40.0, 60.0, -60.0, 80.0, -80.0] * 10)
    err_old = np.array([35.0, -35.0, 55.0, -55.0, 75.0, -75.0] * 10)
    lead = np.array([0, 0, 1, 1, 2, 2] * 10)
    learned_n = np.full(60, 10)

    bad_delta = np.zeros(60)  # equals base, fails strict improvement over err_old
    bad = evaluate_system_gate("subway", err_base, err_old, lead, bad_delta, learned_n, compare_against_old_model=True)
    assert bad["passed"] is False

    good_delta = -0.5 * err_base
    good = evaluate_system_gate("subway", err_base, err_old, lead, good_delta, learned_n, compare_against_old_model=True)
    assert good["passed"] is True
    assert good["all_buckets_pass"] is True
    assert good["no_tail_regression"] is True


def test_river_stream_learns_online_sign() -> None:
    n = 300
    lead_s = np.tile([100.0, 250.0, 420.0], n // 3)
    err_base = -0.2 * lead_s
    df = pd.DataFrame({
        "scored_at": pd.date_range("2026-11-15", periods=n, freq="1min", tz="UTC"),
        "lead_s": lead_s,
        "lead_bucket": np.tile([0, 1, 2], n // 3),
        "legs": 2,
        "is_rush": 1,
        "notice": 0,
        "rain_mm": 0.0,
        "err_base_s": err_base,
        "target_delta_s": -err_base,
    })
    out = run_river_stream(df, max_rows=n)
    assert out["post_warmup_river_mae_s"] < out["post_warmup_base_mae_s"]


def test_per_leg_compilation_and_multileg_gate() -> None:
    # Subway keeps single-trip adjustments bounded in [-15, 15] regardless of legs; bus scales per leg in [-120, 120]
    tr = pd.DataFrame({
        "route": ["A"] * 60,
        "dir": [0] * 60,
        "from_stop": ["A42N"] * 60,
        "to_stop": ["A41N"] * 60,
        "sched": [1] * 60,
        "band": [7] * 60,
        "lead_bucket": [1] * 60,
        "legs": [5] * 60,
    })
    deltas = np.full(60, 60.0)
    spreads = np.full(60, 25.0)

    ev = tr.copy()
    ev["legs"] = np.tile([1, 2, 5], 20)

    sub_tbl = compile_serving_adjustments("subway", tr, deltas, spreads)
    assert np.all(sub_tbl["delta_s"] <= 15.0)
    sub_applied = apply_lookup_predictions(ev, sub_tbl, system="subway")
    assert np.isclose(sub_applied[2], sub_applied[0])
    assert np.all(np.abs(sub_applied) <= 15.0)

    bus_tbl = compile_serving_adjustments("bus", tr, deltas, spreads)
    assert np.all(bus_tbl["delta_s"] <= 15.0)
    bus_applied = apply_lookup_predictions(ev, bus_tbl, system="bus")
    assert bus_applied[2] > bus_applied[0]
    assert np.all(np.abs(bus_applied) <= 120.0)

    # Gate rejects candidate when 4plus_legs regresses even if 1_leg slightly improves
    err_base = np.where(ev["legs"] >= 4, 40.0, 30.0)
    err_old = err_base.copy()
    learned_n = np.full(60, 10)
    # Construct 120 4plus-leg rows vs 60 1-leg rows so leg bucket passes >=50 sample check
    legs_big = np.concatenate([np.ones(60, dtype=np.int64), np.full(120, 5, dtype=np.int64)])
    err_b2 = np.concatenate([np.full(60, 30.0), np.full(120, 40.0)])
    err_o2 = err_b2.copy()
    lead2 = np.tile([0, 1, 2], 60)
    # Helps 1-leg by -10s, harms 4plus-legs by +20s
    cand_bad_multileg = np.where(legs_big >= 4, 20.0, -10.0)
    res_bad = evaluate_system_gate(
        "subway", err_b2, err_o2, lead2, cand_bad_multileg, np.full(180, 10), compare_against_old_model=False, legs=legs_big
    )
    assert res_bad["by_legs"]["4plus_legs"]["no_regression"] is False
    assert res_bad["passed"] is False


def test_compute_train_cutoff_is_dynamic_and_utc() -> None:
    cutoff = compute_train_cutoff("2026-12-20T18:45:12Z", eval_days=5)
    assert cutoff == "2026-12-15T18:00:00Z"

    # Continuous multi-day distribution keeps standard eval_days cutoff when >= min_eval_rows across >=2 days
    continuous = pd.date_range("2026-12-01", "2026-12-15", periods=40_000, tz="UTC")
    c_norm = compute_train_cutoff(pd.Series(continuous), eval_days=5, min_eval_rows=5_000)
    assert c_norm == "2026-12-10T00:00:00Z"

    # After a multi-day outage gap where last 5 days have too few rows, fall back to 80th percentile
    pre_gap = pd.date_range("2026-11-22", "2026-12-01", periods=1000, tz="UTC")
    post_gap = pd.date_range("2026-12-13 17:00", "2026-12-13 21:00", periods=20, tz="UTC")
    combined = pd.Series(list(pre_gap) + list(post_gap))
    c_gap = compute_train_cutoff(combined, eval_days=5, min_eval_rows=200)
    assert pd.Timestamp(c_gap) < pd.Timestamp("2026-12-01T00:00:00Z")


def test_sql_query_sends_row_limit_and_time_slice_bisects(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[dict] = []

    def fake_octo(_cfg, _path, method="GET", body=None, timeout=120):
        seen.append(body)
        return {"rows": []}

    monkeypatch.setattr("ml.transit.publish.octo_request", fake_octo)
    cfg = OctoConfig(base_url="https://example.com", workspace_id="ws", api_key="k")
    sql_query(cfg, "SELECT 1")
    assert seen[0]["rowLimit"] == 50_000

    calls = []

    def fake_slice(_cfg, _sql, params, row_limit):
        calls.append(params)
        if len(calls) == 1:
            return {"rows": [{"x": 1}], "truncated": True}
        return {"rows": [{"x": 2}], "truncated": False}

    t0 = pd.Timestamp("2026-12-13T00:00:00Z")
    t1 = pd.Timestamp("2026-12-13T01:00:00Z")
    out = _query_time_slices(cfg, "SELECT 1", t0, t1, timedelta(hours=2), query_fn=fake_slice)
    assert len(calls) == 3  # 1 truncated root + 2 bisected halves
    assert len(out) == 2


def test_condition_compilation_and_four_level_fallback() -> None:
    tr = pd.DataFrame({
        "route": ["A"] * 64,
        "dir": [0] * 64,
        "from_stop": ["A42N"] * 44 + ["A36N"] * 20,
        "to_stop": ["A41N"] * 44 + ["A34N"] * 20,
        "sched": [1] * 64,
        "band": [7] * 64,
        "lead_bucket": [0] * 64,
        "legs": [1] * 64,
        "condition": ["normal"] * 20 + ["wet"] * 24 + ["wet"] * 20,
    })
    deltas = np.concatenate([
        np.full(20, 2.0),   # A42N->A41N normal
        np.full(24, 12.0),  # A42N->A41N wet (cnt=24 >= 12)
        np.full(20, 9.0),   # A36N->A34N wet (both segment & route wet)
    ])
    spreads = np.full(64, 20.0)
    tbl = compile_serving_adjustments("subway", tr, deltas, spreads)

    ev = pd.DataFrame([
        # Level 1: exact seg + wet
        {"route": "A", "dir": 0, "from_stop": "A42N", "to_stop": "A41N", "sched": 1, "band": 7, "lead_bucket": 0, "legs": 1, "condition": "wet"},
        # Level 2: seg missing alert -> falls back to seg normal
        {"route": "A", "dir": 0, "from_stop": "A42N", "to_stop": "A41N", "sched": 1, "band": 7, "lead_bucket": 0, "legs": 1, "condition": "alert"},
        # Level 3: unknown seg on A under wet -> falls back to route A + wet
        {"route": "A", "dir": 0, "from_stop": "A99N", "to_stop": "A98N", "sched": 1, "band": 7, "lead_bucket": 0, "legs": 1, "condition": "wet"},
        # Level 4: unknown seg on A under alert -> falls back to route A + normal
        {"route": "A", "dir": 0, "from_stop": "A99N", "to_stop": "A98N", "sched": 1, "band": 7, "lead_bucket": 0, "legs": 1, "condition": "alert"},
    ])
    preds = apply_lookup_predictions(ev, tbl, system="subway")
    assert preds[0] > preds[1] > 0.0
    assert preds[2] > preds[3] > 0.0


def test_holiday_dates_and_elevator_inventory_age() -> None:
    from datetime import date
    from ml.transit.lake import us_holiday_dates

    hols = us_holiday_dates([2026])
    assert date(2026, 1, 1) in hols    # New Year's Day
    assert date(2026, 7, 3) in hols    # July 4th observed Friday
    assert date(2026, 11, 26) in hols  # Thanksgiving
    assert date(2026, 12, 25) in hols  # Christmas
    assert date(2026, 12, 10) not in hols

    df_out = pd.DataFrame([
        {
            "equipment_id": f"EL{i}",
            "station": "Test St",
            "borough": "MN",
            "trainno": "A",
            "equipmenttype": "EL",
            "serving": "mezzanine to platform",
            "ada": True,
            "redundant": i % 2 == 0,
            "is_upcoming": True,
            "is_active": False,
            "outagedate": "12/01/2026 08:00:00 AM",
            "estimatedreturntoservice": f"12/01/2026 {10 + (i % 4):02d}:00:00 PM" if i % 4 else "12/02/2026 02:00:00 AM",
            "reason": "Repair" if i % 2 else "Maintenance",
        }
        for i in range(1, 15)
    ])
    df_inv = pd.DataFrame({
        "equipment_id": [f"el{i}" for i in range(1, 15)],
        "age_years": [float(5 + i * 2) for i in range(1, 15)],
    })
    res = fit_elevator_survival(df_out, now_utc=datetime(2026, 12, 13, 12, 0, tzinfo=timezone.utc), df_inventory=df_inv)
    assert res["fitted"] is True
    assert res["total_elevators_modeled"] == 14


def test_parse_subwaydata_tar_bytes_extracts_wet_and_holiday_bins() -> None:
    import io
    import tarfile
    from ml.transit.backfill_mta import parse_subwaydata_tar_bytes
    from ml.transit.lake import us_holiday_dates

    # 2026-12-25 13:00:00 UTC = 2026-12-25 08:00:00 EST (Christmas Day -> holiday sched 7, band 7)
    t0 = int(datetime(2026, 12, 25, 13, 0, 0, tzinfo=timezone.utc).timestamp())
    trips_csv = (
        "trip_uid,trip_id,route_id,direction_id,start_time,vehicle_id,last_observed,marked_past,num_updates,num_schedule_changes,num_schedule_rewrites\n"
        f"u1,t1,A,0,{t0},v1,{t0+200},{t0+200},10,0,1\n"
        f"u2,t2,A,0,{t0+60},v2,{t0+260},{t0+260},10,0,3\n"
    ).encode("utf-8")
    stops_csv = (
        "trip_uid,stop_id,track,arrival_time,departure_time,last_observed,marked_past\n"
        f"u1,A42N,1,{t0},{t0},{t0},{t0}\n"
        f"u1,A41N,1,{t0+120},{t0+120},{t0+120},{t0+120}\n"
        f"u2,A42N,1,{t0+60},{t0+60},{t0+60},{t0+60}\n"
        f"u2,A41N,1,{t0+190},{t0+190},{t0+190},{t0+190}\n"
    ).encode("utf-8")

    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:xz") as tf:
        for name, data in (("day_trips.csv", trips_csv), ("day_stop_times.csv", stops_csv)):
            ti = tarfile.TarInfo(name=name)
            ti.size = len(data)
            tf.addfile(ti, io.BytesIO(data))

    wet_hours = {pd.Timestamp("2026-12-25 08:00:00")}
    df = parse_subwaydata_tar_bytes(buf.getvalue(), wet_hours=wet_hours, holiday_dates=us_holiday_dates([2026]))
    assert len(df) == 1
    row = df.iloc[0]
    assert row["route"] == "A"
    assert row["from_stop"] == "A42N"
    assert row["to_stop"] == "A41N"
    assert int(row["month"]) == 12
    assert int(row["sched"]) == 7  # Christmas holiday uses Sunday schedule 7
    assert int(row["band"]) == 7   # 08:00 EST -> band 7
    assert row["condition"] == "wet"
    assert int(row["sample_n"]) == 2
    assert abs(float(row["med_s"]) - 125.0) < 1.0
    assert abs(float(row["avg_rewrites"]) - 2.0) < 0.01


def test_rollup_subway_batch_bounds_memory_across_batches() -> None:
    from ml.transit.backfill_mta import _rollup_subway_batch

    b1 = pd.DataFrame([{
        "route": "A", "dir": 0, "from_stop": "A42N", "to_stop": "A41N",
        "month": 12, "sched": 1, "band": 7, "condition": "normal",
        "sample_n": 10, "med_s": 100.0, "p80_s": 120.0, "avg_rewrites": 0.5,
    }])
    b2 = pd.DataFrame([{
        "route": "A", "dir": 0, "from_stop": "A42N", "to_stop": "A41N",
        "month": 12, "sched": 1, "band": 7, "condition": "normal",
        "sample_n": 30, "med_s": 140.0, "p80_s": 160.0, "avg_rewrites": 1.5,
    }])
    r1 = _rollup_subway_batch([b1])
    r2 = _rollup_subway_batch([b2], r1)
    assert r2 is not None and len(r2) == 1
    n = float(r2.iloc[0]["sample_n"])
    assert n == 40.0
    assert abs(float(r2.iloc[0]["w_med"]) / n - 130.0) < 0.01
    assert abs(float(r2.iloc[0]["w_p80"]) / n - 150.0) < 0.01


def test_borough_flood_geometry_and_causal_feature_joins(tmp_path: Path) -> None:
    import duckdb
    from ml.transit.backfill_mta import _point_in_geom, nearest_borough, normalize_borough
    from ml.transit.features import build_bus_features, build_subway_features

    assert normalize_borough("BROOKLYN") == "BK"
    assert normalize_borough("Queens") == "QN"
    assert nearest_borough(40.6782, -73.9442) == "BK"

    poly = {"type": "Polygon", "coordinates": [[[-74.0, 40.66], [-73.9, 40.66], [-73.9, 40.7], [-74.0, 40.7], [-74.0, 40.66]]]}
    assert _point_in_geom(-73.95, 40.68, poly) is True
    assert _point_in_geom(-73.80, 40.75, poly) is False

    corridors = tmp_path / "corridors.json"
    corridors.write_text(json.dumps({"segments": {}, "corridors": {}, "interlocking_stop_ids": []}), encoding="utf-8")

    con = duckdb.connect(":memory:")
    con.execute("""
    CREATE TABLE scores AS
    SELECT * FROM (VALUES
      (TIMESTAMPTZ '2026-11-26 14:00:00Z', 'subway', 'A', 0::SMALLINT, 'A42N', 'A41N', 1::SMALLINT, 120.0::DOUBLE, 130.0::DOUBLE, 10.0::DOUBLE, 10.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      (TIMESTAMPTZ '2026-11-27 14:00:00Z', 'subway', 'A', 0::SMALLINT, 'A42N', 'A41N', 1::SMALLINT, 120.0::DOUBLE, 130.0::DOUBLE, 10.0::DOUBLE, 10.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      (TIMESTAMPTZ '2026-11-26 14:00:00Z', 'bus', 'Q58', 0::SMALLINT, '500101', '500102', 1::SMALLINT, 120.0::DOUBLE, 90.0::DOUBLE, 5.0::DOUBLE, 5.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      (TIMESTAMPTZ '2026-11-27 14:00:00Z', 'bus', 'Q58', 0::SMALLINT, '500101', '500102', 1::SMALLINT, 120.0::DOUBLE, 90.0::DOUBLE, 5.0::DOUBLE, 5.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT)
    ) AS t(scored_at, system, route, dir, from_stop, to_stop, legs, lead_s, actual_s, err_model_s, err_base_s, learned_n, notice, weather, traffic)
    """)
    con.execute("CREATE TABLE obs AS SELECT TIMESTAMPTZ '2026-11-25 12:00:00Z' AS observed_at, 'subway' AS system, 'A' AS route, 0::SMALLINT AS dir, 'A42N' AS from_stop, 'A41N' AS to_stop, 'travel' AS kind, 120.0::DOUBLE AS seconds WHERE 1=0")
    con.execute("CREATE TABLE bus_samples AS SELECT 'Q58' AS route, 0::SMALLINT AS dir, '500101' AS from_stop, '500102' AS to_stop, 'travel' AS kind, 4::SMALLINT AS dow, 9::SMALLINT AS hour, '[80.0]' AS samples_json")
    con.execute("""
    CREATE TABLE weather AS
    SELECT * FROM (VALUES
      (TIMESTAMP '2026-11-26 09:00:00', 12.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5.0::DOUBLE, 1::BIGINT),
      (TIMESTAMP '2026-11-27 09:00:00', 12.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5.0::DOUBLE, 1::BIGINT)
    ) AS w(ny_hour, temp_c, precip_mm, rain_mm, snow_cm, wind_kmh, weather_code)
    """)
    con.execute("""
    CREATE TABLE weather_boroughs AS
    SELECT * FROM (VALUES
      ('BK', TIMESTAMP '2026-11-27 09:00:00', 11.0::DOUBLE, 4.0::DOUBLE, 4.0::DOUBLE, 0.0::DOUBLE, 18.0::DOUBLE, 63::BIGINT),
      ('QN', TIMESTAMP '2026-11-27 09:00:00', 11.0::DOUBLE, 5.0::DOUBLE, 5.0::DOUBLE, 0.0::DOUBLE, 20.0::DOUBLE, 65::BIGINT)
    ) AS wb(borough, ny_hour, temp_c, precip_mm, rain_mm, snow_cm, wind_kmh, weather_code)
    """)
    con.execute("CREATE TABLE stop_flood_risk AS SELECT 'A42' AS station_id, 'BK' AS borough, 4.0::DOUBLE AS flood_risk_index, 3.0::DOUBLE AS storm_surge_index")
    con.execute("CREATE TABLE floodnet_events AS SELECT 's1' AS sensor_id, 'QN' AS borough, TIMESTAMPTZ '2026-11-27 13:30:00Z' AS start_at, TIMESTAMPTZ '2026-11-27 14:30:00Z' AS end_at, 3.5::DOUBLE AS max_depth_in, 60.0::DOUBLE AS duration_mins")
    con.execute("""
    CREATE TABLE flood_311_events AS
    SELECT * FROM (VALUES
      ('QN', TIMESTAMPTZ '2026-11-27 13:00:00Z', 4::BIGINT),
      ('QN', TIMESTAMPTZ '2026-11-27 16:00:00Z', 99::BIGINT)
    ) AS f(borough, event_hour, report_count)
    """)
    con.execute("CREATE TABLE street_events AS SELECT 'closure' AS kind, TIMESTAMPTZ '2026-11-25 00:00:00Z' AS start_at, TIMESTAMPTZ '2026-11-25 01:00:00Z' AS end_at WHERE 1=0")
    con.execute("CREATE TABLE mta_bus_speeds AS SELECT 'Q58' AS route, 1::SMALLINT AS sched, 9::SMALLINT AS hour, 80.0::DOUBLE AS avg_s, 400.0::DOUBLE AS distance_m WHERE 1=0")

    _sub_tr, sub_ev = build_subway_features(con, corridors, train_end_utc="2026-11-27T00:00:00Z")
    assert sub_ev.iloc[0]["condition"] == "wet"
    assert abs(float(sub_ev.iloc[0]["stop_flood_risk"]) - 4.0) < 0.01

    _bus_tr, bus_ev = build_bus_features(con, train_end_utc="2026-11-27T00:00:00Z")
    assert bus_ev.iloc[0]["condition"] == "wet"
    assert int(bus_ev.iloc[0]["active_floodnet_events"]) == 1
    # Only the 13:00 UTC report count (4) applies at 14:00 UTC; future 16:00 UTC report (99) is strictly excluded
    assert int(bus_ev.iloc[0]["recent_311_floods_3h"]) == 4


def test_backfill_year_chunking_and_non_clobber(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import ml.transit.backfill_mta as bm

    calls: list[tuple[str, dict[str, Any]]] = []

    def fake_fetch(dataset_id: str, params: dict[str, Any], page_size: int = 50_000, max_rows: int = 500_000) -> list[dict[str, Any]]:
        calls.append((dataset_id, dict(params)))
        if dataset_id == bm.OPEN_NY_BUS_2023_2024:
            return [{
                "route_id": "Q58", "month": "12", "day_of_week": "Monday", "hour_of_day": "8",
                "trips": "10", "avg_min": "2.0", "avg_mph": "8.0",
            }]
        if dataset_id == bm.OPEN_NYC_311:
            return [{"created_date": "2026-12-01T12:00:00", "borough": "QUEENS"}]
        return []

    monkeypatch.setattr(bm, "_fetch_socrata", fake_fetch)
    bus_df = bm.fetch_bus_seasonal(tmp_path, ref_year=2025)
    assert len(bus_df) == 1
    bus_wheres = [p["$where"] for ds, p in calls if ds in (bm.OPEN_NY_BUS_2023_2024, bm.OPEN_NY_BUS_2025_PLUS)]
    assert any("year = '2023'" in w for w in bus_wheres)
    assert any("year = '2024'" in w for w in bus_wheres)
    assert any("year = '2025'" in w for w in bus_wheres)

    flood_df = bm.fetch_311_flood_history(tmp_path, years=2, ref_date=date(2026, 12, 1))
    assert len(flood_df) == 1
    flood_calls = [p["$where"] for ds, p in calls if ds == bm.OPEN_NYC_311]
    assert len(flood_calls) == 2
    assert all("complaint_type IN ('Sewer', 'Street Condition')" in w for w in flood_calls)

    # Guard: a subsequent 0-row / failed refetch must never overwrite existing non-empty Parquet files
    monkeypatch.setattr(bm, "_fetch_socrata", lambda *a, **kw: [])
    preserved_bus = bm.fetch_bus_seasonal(tmp_path, ref_year=2025)
    preserved_311 = bm.fetch_311_flood_history(tmp_path, years=2, ref_date=date(2026, 12, 1))
    assert len(preserved_bus) == 1
    assert len(preserved_311) == 1


def test_sync_scores_404_creates_dataset(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import urllib.error
    import ml.transit.retrain_job as rj
    from ml.transit.lake import OctoConfig

    seen_appends: list[bool] = []

    def fake_sql(cfg: OctoConfig, query: str, params: list[Any] | None = None, limit: int = 50_000) -> dict[str, Any]:
        if "SELECT min(scored_at)" in query:
            return {"rows": [{"lo": "2026-12-01T00:00:00Z", "hi": "2026-12-01T02:00:00Z"}]}
        return {"rows": []}

    monkeypatch.setattr(rj, "sql_query", fake_sql)
    monkeypatch.setattr(
        rj,
        "_query_time_slices",
        lambda *a, **kw: [pd.DataFrame([{
            "scored_at": "2026-12-01T01:00:00Z",
            "system": "subway",
            "route": "A",
            "dir": 0,
            "from_stop": "A02S",
            "to_stop": "A03S",
            "legs": 1,
            "lead_s": 120.0,
            "actual_s": 130.0,
            "err_model_s": -10.0,
            "err_base_s": -10.0,
            "learned_n": 5,
            "truth": 1,
            "notice": False,
            "weather": None,
            "traffic": None,
        }])],
    )

    def fake_register(cfg: OctoConfig, slug: str, path: Path, schema: Any, source: str, part: str, append: bool = False) -> dict[str, Any]:
        seen_appends.append(append)
        if append:
            raise urllib.error.HTTPError("https://octodb.example/api", 404, "Not Found", None, None)  # type: ignore[arg-type]
        return {"ok": True}

    monkeypatch.setattr(rj, "register_parquet_part", fake_register)
    cfg = OctoConfig(base_url="https://octodb.example", workspace_id="ws", api_key="k")
    out = rj._sync_scores(cfg, tmp_path / "scores.parquet", keep_days=3650)
    assert len(out) == 1
    assert seen_appends == [True, False]


def test_terminal_holds_and_bus_bunching_causal_features(tmp_path: Path) -> None:
    import duckdb
    from ml.transit.corridors import build_corridors
    from ml.transit.features import assert_temporal_split, build_bus_features, build_subway_features

    corridors_out = build_corridors(Path(__file__).resolve().parents[3] / "public" / "transit" / "subway.json")
    assert "route_terminals" in corridors_out and "1" in corridors_out["route_terminals"]
    assert "101" in corridors_out["route_terminals"]["1"]

    corridors = tmp_path / "corridors.json"
    corridors.write_text(
        json.dumps({
            "segments": {},
            "corridors": {},
            "interlocking_stop_ids": [],
            "route_terminals": {"1": ["101", "142"]},
            "route_near_terminals": {"1": ["101", "103", "140", "142"]},
        }),
        encoding="utf-8",
    )

    con = duckdb.connect(":memory:")
    # Use TIMESTAMPTZ_NS (matching zstd Parquet schema on VPS) so nanosecond timestamp arithmetic is verified.
    con.execute("""
    CREATE TABLE _scores_raw AS
    SELECT * FROM (VALUES
      -- Subway train (101S terminal) and eval
      (TIMESTAMPTZ '2026-11-26 12:00:00Z', 'subway', '1', 1::SMALLINT, '101S', '103S', 1::SMALLINT, 120.0::DOUBLE, 130.0::DOUBLE, 5.0::DOUBLE, 5.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      (TIMESTAMPTZ '2026-11-27 14:30:00Z', 'subway', '1', 1::SMALLINT, '101S', '103S', 1::SMALLINT, 120.0::DOUBLE, 180.0::DOUBLE, 5.0::DOUBLE, 5.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      -- Bus train departures establishing 600s median headway
      (TIMESTAMPTZ '2026-11-26 12:01:00Z', 'bus', 'Q58', 0::SMALLINT, '500101', '500102', 1::SMALLINT, 60.0::DOUBLE, 60.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      (TIMESTAMPTZ '2026-11-26 12:11:00Z', 'bus', 'Q58', 0::SMALLINT, '500101', '500102', 1::SMALLINT, 60.0::DOUBLE, 60.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      (TIMESTAMPTZ '2026-11-26 12:21:00Z', 'bus', 'Q58', 0::SMALLINT, '500101', '500102', 1::SMALLINT, 60.0::DOUBLE, 60.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      (TIMESTAMPTZ '2026-11-26 12:31:00Z', 'bus', 'Q58', 0::SMALLINT, '500101', '500102', 1::SMALLINT, 60.0::DOUBLE, 60.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      -- Eval bus departures: first bus at 14:00:00 dep (legs 1 & 2 deduplicate to 14:00:00), bunched bus departing 120s later
      (TIMESTAMPTZ '2026-11-27 14:01:00Z', 'bus', 'Q58', 0::SMALLINT, '500101', '500102', 1::SMALLINT, 60.0::DOUBLE, 60.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      (TIMESTAMPTZ '2026-11-27 14:02:00Z', 'bus', 'Q58', 0::SMALLINT, '500101', '500103', 2::SMALLINT, 120.0::DOUBLE, 120.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      (TIMESTAMPTZ '2026-11-27 14:03:00Z', 'bus', 'Q58', 0::SMALLINT, '500101', '500102', 1::SMALLINT, 60.0::DOUBLE, 60.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT)
    ) AS t(scored_at, system, route, dir, from_stop, to_stop, legs, lead_s, actual_s, err_model_s, err_base_s, learned_n, notice, weather, traffic);
    CREATE TABLE scores AS SELECT scored_at::TIMESTAMPTZ_NS AS scored_at, system, route, dir, from_stop, to_stop, legs, lead_s, actual_s, err_model_s, err_base_s, learned_n, notice, weather, traffic FROM _scores_raw;
    """)
    con.execute("""
    CREATE TABLE _obs_raw AS
    SELECT * FROM (VALUES
      -- Baseline 100s terminal departure travel, 300s headway
      (TIMESTAMPTZ '2026-11-26 12:00:00Z', 'subway', '1', 1::SMALLINT, '101S', '103S', 'travel', 100.0::DOUBLE),
      (TIMESTAMPTZ '2026-11-26 12:05:00Z', 'subway', '1', 1::SMALLINT, '101S', '103S', 'travel', 100.0::DOUBLE),
      -- Previous 15m bucket before 14:30 UTC (14:00..14:15 UTC): held at terminal (200s = 2x ratio)
      (TIMESTAMPTZ '2026-11-27 14:05:00Z', 'subway', '1', 1::SMALLINT, '101S', '103S', 'travel', 200.0::DOUBLE),
      -- Same bucket as eval (14:15..14:30): 14:05 bucket is what prev_bkt=14:15 uses, wait use 14:15 bucket
      (TIMESTAMPTZ '2026-11-27 14:20:00Z', 'subway', '1', 1::SMALLINT, '101S', '103S', 'travel', 200.0::DOUBLE)
    ) AS o(observed_at, system, route, dir, from_stop, to_stop, kind, seconds);
    CREATE TABLE obs AS SELECT observed_at::TIMESTAMPTZ_NS AS observed_at, system, route, dir, from_stop, to_stop, kind, seconds FROM _obs_raw;
    """)
    con.execute("CREATE TABLE bus_samples AS SELECT 'Q58' AS route, 0::SMALLINT AS dir, '500101' AS from_stop, '500102' AS to_stop, 'travel' AS kind, 4::SMALLINT AS dow, 9::SMALLINT AS hour, '[60.0]' AS samples_json")
    con.execute("CREATE TABLE weather AS SELECT TIMESTAMP '2026-11-26 09:00:00' AS ny_hour, 12.0::DOUBLE AS temp_c, 0.0::DOUBLE AS precip_mm, 0.0::DOUBLE AS rain_mm, 0.0::DOUBLE AS snow_cm, 5.0::DOUBLE AS wind_kmh, 1::BIGINT AS weather_code")
    con.execute("CREATE TABLE street_events AS SELECT 'closure' AS kind, TIMESTAMPTZ '2026-11-25 00:00:00Z' AS start_at, TIMESTAMPTZ '2026-11-25 01:00:00Z' AS end_at WHERE 1=0")
    con.execute("CREATE TABLE mta_bus_speeds AS SELECT 'Q58' AS route, 1::SMALLINT AS sched, 9::SMALLINT AS hour, 60.0::DOUBLE AS avg_s, 400.0::DOUBLE AS distance_m WHERE 1=0")

    sub_tr, sub_ev = build_subway_features(con, corridors, train_end_utc="2026-11-27T00:00:00Z")
    assert_temporal_split(sub_tr, sub_ev)
    assert int(sub_ev.iloc[0]["is_terminal_origin"]) == 1
    assert int(sub_ev.iloc[0]["is_near_terminal"]) == 1
    assert abs(float(sub_ev.iloc[0]["lagged_terminal_hold_ratio_15m"]) - 2.0) < 0.05

    bus_tr, bus_ev = build_bus_features(con, train_end_utc="2026-11-27T00:00:00Z")
    assert_temporal_split(bus_tr, bus_ev)
    bunched = bus_ev[pd.to_datetime(bus_ev["scored_at"], utc=True) == pd.Timestamp("2026-11-27T14:03:00Z")].iloc[0]
    assert abs(float(bunched["prev_bus_headway_s"]) - 120.0) < 1e-3
    assert int(bunched["is_bus_bunched"]) == 1
    assert float(bunched["bus_headway_ratio"]) < 0.45


def test_bus_street_lanes_signals_and_causal_corridor_gating(tmp_path: Path, monkeypatch) -> None:
    import duckdb
    from ml.transit.backfill_mta import (
        build_bus_street_context_rows,
        fetch_bus_camera_routes,
        norm_street_name,
        ny_sp_to_wgs84,
        parse_bus_lane_open_date,
    )
    from ml.transit.features import assert_temporal_split, build_bus_features

    # 1. Open-date parser & NYC EPSG:2263 + street normalization
    assert parse_bus_lane_open_date("9/15/2025", "2025") == (2025, "2025-09-15")
    assert parse_bus_lane_open_date("07/13/15, 08/01/18", "2018") == (2015, "2015-07-13")
    assert parse_bus_lane_open_date("", "2026") == (2026, "2026-01-01")
    assert parse_bus_lane_open_date("", "0", fallback_year=2026) == (2026, "2026-01-01")
    bk_ll = ny_sp_to_wgs84(993832, 174891)
    assert bk_ll is not None and abs(bk_ll[0] - (-73.9655)) < 0.002 and abs(bk_ll[1] - 40.6467) < 0.002
    assert norm_street_name("3RD AVENUE") == "3 AV"
    assert norm_street_name("MARLBOROUGH ROAD") == "MARLBOROUGH RD"

    # 2. Spatial join for stop-to-stop segment (supports optional MTA_ prefix & directional stop signs)
    df_ctx = build_bus_street_context_rows(
        segments=[("M15+", "400101", "MTA_400102"), ("B44", "900001", "900002")],
        stop_coords={
            "400101": (-73.9800, 40.7300),
            "400102": (-73.9800, 40.7336),  # ~400m north
            "900001": (-73.9500, 40.6600),
            "900002": (-73.9500, 40.6636),
        },
        intersections=[
            (-73.9800, 40.7310),
            (-73.9800, 40.7320),
            (-73.9800, 40.7330),
        ],
        tsp_pts=[(-73.9801, 40.7320)],
        queue_jump_pts=[(-73.9800, 40.7305)],
        bus_lane_rows=[
            {
                "points": [(-73.9800, 40.7315), (-73.9800, 40.7325)],
                "is_busway": True,
                "install_year": 2026,
                "open_date": "2026-11-27",
                "hours_24_7": True,
            }
        ],
        stop_signs=[
            (-73.9800, 40.7315, "2 AV", "2026-11-27"),
            # Cross-street stop sign facing E 14 St -> ignored for 2 AV corridor!
            (-73.9800, 40.7325, "E 14 ST", "2020-01-01"),
        ],
        street_pts=[(-73.9800, 40.7318, "2 AV")],
        ref_year=2026,
    )
    assert len(df_ctx) == 2
    m15 = df_ctx[df_ctx["route"] == "M15+"].iloc[0]
    assert int(m15["signal_count"]) == 3
    assert float(m15["signals_per_km"]) > 6.0
    assert int(m15["has_tsp_signal"]) == 1
    assert int(m15["has_queue_jump"]) == 1
    assert int(m15["has_bus_lane"]) == 1
    assert int(m15["is_busway"]) == 1
    assert str(m15["bus_lane_open_date"]) == "2026-11-27"
    assert int(m15["stop_sign_count"]) == 1
    assert int(m15["has_stop_sign"]) == 1
    b44 = df_ctx[df_ctx["route"] == "B44"].iloc[0]
    assert int(b44["signal_count"]) == 0
    assert int(b44["has_bus_lane"]) == 0
    assert int(b44["stop_sign_count"]) == 0

    # 3. Non-clobber guard on camera routes fetch
    cam_path = tmp_path / "nyc-bus-camera-routes.parquet"
    pd.DataFrame([{"route": "M15+", "program": "ACE", "implementation_date": "2026-11-27"}]).to_parquet(cam_path, index=False)
    monkeypatch.setattr("ml.transit.backfill_mta._fetch_socrata", lambda *a, **kw: (_ for _ in ()).throw(RuntimeError("offline")))
    kept = fetch_bus_camera_routes(tmp_path)
    assert len(kept) == 1 and kept.iloc[0]["route"] == "M15+"

    # 4. Strict causal open-date & camera-date & stop-sign gating + shared-avenue bus corridor ratio
    con = duckdb.connect(":memory:")
    con.execute("""
    CREATE TABLE _scores_raw AS
    SELECT * FROM (VALUES
      -- Baseline train rows for two routes sharing stop '400102' (M15+ and M101)
      (TIMESTAMPTZ '2026-11-26 12:00:00Z', 'bus', 'M15+', 0::SMALLINT, '400101', '400102', 1::SMALLINT, 100.0::DOUBLE, 100.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      (TIMESTAMPTZ '2026-11-26 12:15:00Z', 'bus', 'M101', 0::SMALLINT, '400199', '400102', 1::SMALLINT, 100.0::DOUBLE, 100.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      -- Eval slowdown reported ONLY by M101 in 14:00 bucket (2x slower at shared stop 400102)
      (TIMESTAMPTZ '2026-11-27 14:05:00Z', 'bus', 'M101', 0::SMALLINT, '400199', '400102', 1::SMALLINT, 100.0::DOUBLE, 200.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT),
      -- Eval row for M15+ one bucket later (14:25 UTC -> prev_bkt = 14:00 when dep_epoch ~14:23), ON open_date 2026-11-27
      (TIMESTAMPTZ '2026-11-27 14:25:00Z', 'bus', 'M15+', 0::SMALLINT, '400101', '400102', 1::SMALLINT, 100.0::DOUBLE, 120.0::DOUBLE, 0.0::DOUBLE, 0.0::DOUBLE, 5::INTEGER, false, NULL::VARCHAR, NULL::SMALLINT)
    ) AS t(scored_at, system, route, dir, from_stop, to_stop, legs, lead_s, actual_s, err_model_s, err_base_s, learned_n, notice, weather, traffic);
    CREATE TABLE scores AS SELECT scored_at::TIMESTAMPTZ_NS AS scored_at, system, route, dir, from_stop, to_stop, legs, lead_s, actual_s, err_model_s, err_base_s, learned_n, notice, weather, traffic FROM _scores_raw;
    """)
    con.execute("CREATE TABLE bus_samples AS SELECT 'M15+' AS route, 0::SMALLINT AS dir, '400101' AS from_stop, '400102' AS to_stop, 'travel' AS kind, 4::SMALLINT AS dow, 9::SMALLINT AS hour, '[100.0]' AS samples_json")
    con.execute("CREATE TABLE weather AS SELECT TIMESTAMP '2026-11-26 09:00:00' AS ny_hour, 12.0::DOUBLE AS temp_c, 0.0::DOUBLE AS precip_mm, 0.0::DOUBLE AS rain_mm, 0.0::DOUBLE AS snow_cm, 5.0::DOUBLE AS wind_kmh, 1::BIGINT AS weather_code")
    con.execute("CREATE TABLE street_events AS SELECT 'closure' AS kind, TIMESTAMPTZ '2026-11-25 00:00:00Z' AS start_at, TIMESTAMPTZ '2026-11-25 01:00:00Z' AS end_at WHERE 1=0")
    con.execute("CREATE TABLE mta_bus_speeds AS SELECT 'M15+' AS route, 1::SMALLINT AS sched, 9::SMALLINT AS hour, 100.0::DOUBLE AS avg_s, 400.0::DOUBLE AS distance_m WHERE 1=0")
    con.register("_bsc_df", df_ctx.assign(to_stop="400102"))
    con.execute("CREATE TABLE bus_street_context AS SELECT * FROM _bsc_df WHERE route = 'M15+'")
    con.register("_bcam_df", kept)
    con.execute("CREATE TABLE bus_camera_routes AS SELECT * FROM _bcam_df")

    bus_tr, bus_ev = build_bus_features(con, train_end_utc="2026-11-27T00:00:00Z")
    assert_temporal_split(bus_tr, bus_ev)

    # 2026-11-26 trip predates the 2026-11-27 bus lane, camera rollout & stop sign -> must be 0
    pre = bus_tr[bus_tr["route"] == "M15+"].iloc[0]
    assert int(pre["seg_has_bus_lane"]) == 0
    assert int(pre["seg_bus_lane_is_new"]) == 0
    assert int(pre["route_has_camera_enforcement"]) == 0
    assert int(pre["seg_has_stop_sign"]) == 0
    assert int(pre["seg_stop_sign_count"]) == 0
    assert int(pre["seg_signal_count"]) == 3

    # 2026-11-27 M15+ trip is on/after rollout -> sees 1 + picks up M101's 2x shared-stop slowdown from 15m ago!
    post = bus_ev[bus_ev["route"] == "M15+"].iloc[0]
    assert int(post["seg_has_bus_lane"]) == 1
    assert int(post["seg_is_busway"]) == 1
    assert int(post["seg_bus_lane_is_new"]) == 1
    assert int(post["route_has_camera_enforcement"]) == 1
    assert int(post["seg_has_stop_sign"]) == 1
    assert int(post["seg_stop_sign_count"]) == 1
    assert int(post["shared_bus_routes_at_stop"]) == 2
    assert abs(float(post["lagged_bus_corridor_ratio_15m"]) - 2.0) < 0.05


def test_per_system_promotion_publishes_only_passing_system(tmp_path: Path, monkeypatch) -> None:
    from ml.transit.gate import run_gate
    from ml.transit.publish import publish_all

    err_base = np.array([40.0, -40.0, 60.0, -60.0, 80.0, -80.0] * 10)
    err_old = np.array([35.0, -35.0, 55.0, -55.0, 75.0, -75.0] * 10)
    lead = np.array([0, 0, 1, 1, 2, 2] * 10)
    learned_n = np.full(60, 10)
    legs = np.ones(60, dtype=int)

    train_res = {
        "subway": {
            "train_rows": 100,
            "eval_rows": 60,
            "train_max_ts": "2026-12-01 00:00:00",
            "eval_min_ts": "2026-12-02 00:00:00",
            "eval_max_ts": "2026-12-03 00:00:00",
            "lookup_rows": 1,
            "feature_importance": {},
            "eval_err_base": err_base,
            "eval_err_old_model": err_old,
            "eval_lead_bucket": lead,
            "eval_lgbm_delta": np.zeros(60),
            "eval_lookup_delta": np.zeros(60),
            "eval_learned_n": learned_n,
            "eval_legs": legs,
        },
        "bus": {
            "train_rows": 100,
            "eval_rows": 60,
            "train_max_ts": "2026-12-01 00:00:00",
            "eval_min_ts": "2026-12-02 00:00:00",
            "eval_max_ts": "2026-12-03 00:00:00",
            "lookup_rows": 1,
            "feature_importance": {},
            "eval_err_base": err_base,
            "eval_err_old_model": err_old,
            "eval_lead_bucket": lead,
            "eval_lgbm_delta": -0.5 * err_base,
            "eval_lookup_delta": -0.5 * err_base,
            "eval_learned_n": learned_n,
            "eval_legs": legs,
        },
    }

    report = run_gate(train_res, tmp_path)
    assert report["systems"]["bus"]["promoted"] is True
    assert report["systems"]["subway"]["promoted"] is False
    assert report["promoted_systems"] == ["bus"]
    assert report["promoted"] is True

    (tmp_path / "learned_adjustments.json").write_text(json.dumps([
        {
            "system": "subway",
            "route": "A",
            "dir": 1,
            "from_stop": "A01",
            "to_stop": "A02",
            "sched": 1,
            "band": 0,
            "lead_bucket": 0,
            "condition": "normal",
            "weight_live": 0.5,
            "delta_s": 1.0,
            "p80_spread_s": 5.0,
        },
        {
            "system": "bus",
            "route": "Q58",
            "dir": 0,
            "from_stop": "500101",
            "to_stop": "500102",
            "sched": 1,
            "band": 0,
            "lead_bucket": 0,
            "condition": "normal",
            "weight_live": 0.5,
            "delta_s": -4.0,
            "p80_spread_s": 8.0,
        },
    ]), encoding="utf-8")
    (tmp_path / "corridor_status.json").write_text(json.dumps({"corridors": []}), encoding="utf-8")
    (tmp_path / "elevator_risk.json").write_text(json.dumps({"equipment": []}), encoding="utf-8")

    queries: list[tuple[str, list[Any]]] = []
    monkeypatch.setattr("ml.transit.publish.latest_snapshot", lambda cfg, name: {"id": f"snap-{name}"})
    monkeypatch.setattr(
        "ml.transit.publish.sql_query",
        lambda cfg, sql, params=None, row_limit=50_000: queries.append((sql, list(params or []))) or {"rows": []},
    )

    cfg = OctoConfig(base_url="http://localhost", api_key="tok", workspace_id="ws")
    pub_res = publish_all(tmp_path, cfg)
    assert pub_res["promoted_systems"] == ["bus"]
    assert pub_res["adjustments_rows"] == 1

    ver_updates = [p for sql, p in queries if "UPDATE core.transit_model_versions" in sql]
    assert ver_updates == [["bus"]]
    del_queries = [(sql, p) for sql, p in queries if "DELETE FROM marts.transit_learned_adjustments" in sql]
    assert len(del_queries) == 1
    assert "WHERE system = $1 AND version_id <> $2" in del_queries[0][0]
    assert del_queries[0][1] == ["bus", pub_res["version_id"]]
    ins_queries = [p for sql, p in queries if "INSERT INTO marts.transit_learned_adjustments" in sql]
    assert len(ins_queries) == 1
    assert "bus" in ins_queries[0] and "subway" not in ins_queries[0]

    report_none = dict(report)
    report_none["promoted"] = False
    report_none["promoted_systems"] = []
    report_none["systems"] = {
        "subway": {**report["systems"]["subway"], "promoted": False},
        "bus": {**report["systems"]["bus"], "promoted": False},
    }
    (tmp_path / "eval_report.json").write_text(json.dumps(report_none), encoding="utf-8")
    with pytest.raises(RuntimeError, match="no promoted systems"):
        publish_all(tmp_path, cfg)


def test_open_lake_connection_sets_memory_and_thread_limits(tmp_path: Path) -> None:
    from ml.transit.lake import lake_paths, open_lake_connection

    for p in lake_paths(tmp_path).values():
        pd.DataFrame({"x": [1]}).to_parquet(p, index=False, compression="zstd")

    con = open_lake_connection(tmp_path, memory_limit="512MB", threads=2)
    try:
        mem_setting, thr_setting, preserve_order = con.execute(
            "SELECT current_setting('memory_limit'), current_setting('threads'), current_setting('preserve_insertion_order')"
        ).fetchone()
    finally:
        con.close()

    assert "MiB" in str(mem_setting) or "MB" in str(mem_setting)
    assert int(thr_setting) == 2
    assert preserve_order is False
    assert (tmp_path / ".duckdb-tmp").exists()


def test_sync_bus_samples_and_obs_duckdb_merge(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import ml.transit.retrain_job as rj

    cfg = OctoConfig(base_url="https://octodb.example", workspace_id="ws", api_key="k")

    # Bus samples: keep existing row, overwrite matching key with newer delta, skip rewrite when delta is empty.
    bus_path = tmp_path / "bus_samples.parquet"
    pd.DataFrame([
        {"route": "Q58", "dir": 0, "from_stop": "1", "to_stop": "2", "kind": "travel", "dow": 1, "hour": 8, "samples_json": "[60]"},
        {"route": "Q59", "dir": 1, "from_stop": "3", "to_stop": "4", "kind": "travel", "dow": 2, "hour": 9, "samples_json": "[90]"},
    ]).to_parquet(bus_path, index=False, compression="zstd")

    monkeypatch.setattr(
        rj,
        "sql_query",
        lambda _c, _sql, params=None, limit=50_000: (
            {"rows": [{"route": "Q58", "dir": 0, "from_stop": "1", "to_stop": "2", "kind": "travel", "dow": 1, "hour": 8, "samples_json": "[75]"}]}
            if params == [1]
            else {"rows": []}
        ),
    )
    rj._sync_bus_samples(cfg, bus_path)
    bus_df = pd.read_parquet(bus_path).sort_values("route").reset_index(drop=True)
    assert len(bus_df) == 2
    assert bus_df.loc[bus_df["route"] == "Q58", "samples_json"].iloc[0] == "[75]"
    assert bus_df.loc[bus_df["route"] == "Q59", "samples_json"].iloc[0] == "[90]"

    mtime_before = bus_path.stat().st_mtime_ns
    monkeypatch.setattr(rj, "sql_query", lambda *a, **kw: {"rows": []})
    rj._sync_bus_samples(cfg, bus_path)
    assert bus_path.stat().st_mtime_ns == mtime_before

    # Obs: drop expired rows, deduplicate exact key, preserve newer delta rows.
    obs_path = tmp_path / "obs.parquet"
    now = datetime.now(timezone.utc).replace(microsecond=0)
    old_ts = now - timedelta(days=30)
    keep_ts = now - timedelta(hours=3)
    new_ts = now - timedelta(hours=1)
    pd.DataFrame([
        {"observed_at": pd.Timestamp(old_ts), "system": "subway", "route": "7", "dir": 0, "from_stop": "701N", "to_stop": "702N", "kind": "travel", "seconds": 100},
        {"observed_at": pd.Timestamp(keep_ts), "system": "subway", "route": "7", "dir": 0, "from_stop": "701N", "to_stop": "702N", "kind": "travel", "seconds": 110},
    ]).to_parquet(obs_path, index=False, compression="zstd")

    monkeypatch.setattr(
        rj,
        "sql_query",
        lambda _c, _sql, params=None, limit=50_000: {"rows": [{"lo": keep_ts.isoformat(), "hi": new_ts.isoformat()}]},
    )
    monkeypatch.setattr(
        rj,
        "_query_time_slices",
        lambda *a, **kw: [pd.DataFrame([
            {"observed_at": keep_ts.isoformat(), "system": "subway", "route": "7", "dir": 0, "from_stop": "701N", "to_stop": "702N", "kind": "travel", "seconds": 115},
            {"observed_at": new_ts.isoformat(), "system": "subway", "route": "7", "dir": 0, "from_stop": "701N", "to_stop": "702N", "kind": "travel", "seconds": 120},
        ])],
    )
    rj._sync_obs(cfg, obs_path, obs_days=14)
    obs_df = pd.read_parquet(obs_path).sort_values("observed_at").reset_index(drop=True)
    assert len(obs_df) == 2
    assert list(obs_df["seconds"]) == [115, 120]
    assert not (tmp_path / "obs.delta.parquet").exists()
    assert not (tmp_path / "bus_samples.delta.parquet").exists()
