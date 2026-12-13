"""Metamorphic relation checks ensuring ML transforms behave consistently without ground-truth oracle."""

from __future__ import annotations

import numpy as np
import pandas as pd

from ml.transit.train_ml import fit_quantile_hgbr, predict_quantiles


def _synthetic_frame(n: int = 400, seed: int = 99) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    lead = rng.uniform(60, 580, size=n)
    rain = rng.choice([0.0, 2.5], size=n, p=[0.85, 0.15])
    route = rng.choice(["A", "C", "G"], size=n)
    delta = 0.08 * lead + 12.0 * (rain > 0) + rng.normal(0, 6.0, size=n)
    return pd.DataFrame({
        "route": route,
        "from_stop": "A24",
        "to_stop": "A27",
        "dir": 0,
        "legs": 2,
        "lead_s": lead,
        "lead_bucket": np.where(lead < 180, 0, np.where(lead < 360, 1, 2)),
        "learned_n": 10,
        "notice": 0,
        "hour": 8,
        "dow": 2,
        "sched": 1,
        "band": 7,
        "is_rush": 1,
        "temp_c": 12.0,
        "rain_mm": rain,
        "snow_cm": 0.0,
        "wind_kmh": 10.0,
        "shared_routes_count": 3,
        "is_interlocking": 1,
        "prior_n": 25,
        "prior_med_s": 120.0,
        "prior_spread_s": 18.0,
        "lagged_route_ratio_15m": 1.0,
        "target_delta_s": delta,
    })


CATS = ["route", "from_stop", "to_stop"]
NUMS = [
    "dir", "legs", "lead_s", "lead_bucket", "learned_n", "notice", "hour", "dow",
    "sched", "band", "is_rush", "temp_c", "rain_mm", "snow_cm", "wind_kmh",
    "shared_routes_count", "is_interlocking", "prior_n", "prior_med_s", "prior_spread_s", "lagged_route_ratio_15m",
]


def test_constant_target_shift_metamorphic() -> None:
    """Shifting every target arrival delta by +C must shift predictions near +C and preserve segment rank order."""
    df = _synthetic_frame(600)
    df_shifted = df.copy()
    shift_c = 25.0
    df_shifted["target_delta_s"] = df_shifted["target_delta_s"] + shift_c

    p50_a, p80_a, lvls_a = fit_quantile_hgbr(df, CATS, NUMS)
    p50_b, p80_b, lvls_b = fit_quantile_hgbr(df_shifted, CATS, NUMS)

    probe = df.iloc[:80].copy()
    pred_a, _ = predict_quantiles(p50_a, p80_a, probe, CATS, NUMS, lvls_a)
    pred_b, _ = predict_quantiles(p50_b, p80_b, probe, CATS, NUMS, lvls_b)

    mean_diff = float(np.mean(pred_b - pred_a))
    assert abs(mean_diff - shift_c) < 5.0
    corr = float(np.corrcoef(pred_a, pred_b)[0, 1])
    assert corr > 0.90


def test_null_feature_tolerance_and_rain_direction() -> None:
    """Missing numerical inputs must not crash or yield NaN; flipping dry->rain must move predictions non-trivially."""
    df = _synthetic_frame(600)
    p50, p80, lvls = fit_quantile_hgbr(df, CATS, NUMS)

    dry = df.iloc[:40].copy()
    dry["rain_mm"] = 0.0
    rain = dry.copy()
    rain["rain_mm"] = 3.0

    pred_dry, spr_dry = predict_quantiles(p50, p80, dry, CATS, NUMS, lvls)
    pred_rain, spr_rain = predict_quantiles(p50, p80, rain, CATS, NUMS, lvls)

    assert np.mean(pred_rain - pred_dry) > 5.0
    assert np.all(np.isfinite(spr_dry)) and np.all(spr_rain > 0)

    null_df = dry.copy()
    null_df["temp_c"] = np.nan
    null_df["wind_kmh"] = np.nan
    pred_null, spr_null = predict_quantiles(p50, p80, null_df, CATS, NUMS, lvls)
    assert np.all(np.isfinite(pred_null))
    assert np.all(np.isfinite(spr_null))
