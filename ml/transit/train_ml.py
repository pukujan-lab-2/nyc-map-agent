"""Multi-horizon gradient-boosted quantile models (scikit-learn HistGBR) and lookup-table compilation."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

SUBWAY_CATS = ["route", "from_stop", "to_stop"]
SUBWAY_NUMS = [
    "dir",
    "legs",
    "lead_s",
    "lead_bucket",
    "learned_n",
    "notice",
    "hour",
    "dow",
    "sched",
    "band",
    "is_rush",
    "temp_c",
    "rain_mm",
    "snow_cm",
    "wind_kmh",
    "shared_routes_count",
    "is_interlocking",
    "prior_n",
    "prior_med_s",
    "prior_spread_s",
    "lagged_route_ratio_15m",
]

BUS_CATS = ["route", "from_stop", "to_stop"]
BUS_NUMS = [
    "dir",
    "legs",
    "lead_s",
    "lead_bucket",
    "learned_n",
    "notice",
    "traffic_known",
    "traffic_level",
    "hour",
    "dow",
    "sched",
    "band",
    "is_rush",
    "temp_c",
    "rain_mm",
    "snow_cm",
    "wind_kmh",
    "bus_travel_n",
    "bus_travel_med_s",
    "mta_avg_leg_s",
    "mta_speed_mps",
    "active_street_closures",
]


def _prepare_matrix(
    df: pd.DataFrame,
    cat_cols: list[str],
    num_cols: list[str],
    cat_levels: dict[str, list[str]] | None = None,
) -> tuple[pd.DataFrame, dict[str, list[str]]]:
    """Converts categorical features into bounded ordinal codes (HistGBR max_bins=255)."""
    x = pd.DataFrame(index=df.index)
    levels_out: dict[str, list[str]] = {}
    for c in cat_cols:
        s = df[c].astype(str)
        if cat_levels is None:
            # Cap high-cardinality stop columns to top 240 most frequent stops (+ '__other__')
            top = s.value_counts().nlargest(240).index.tolist()
            levels_out[c] = top
        else:
            top = cat_levels[c]
            levels_out[c] = top
        cat = pd.Categorical(s.where(s.isin(top), "__other__"), categories=top + ["__other__"])
        x[c] = cat
    for c in num_cols:
        x[c] = pd.to_numeric(df[c], errors="coerce").fillna(0.0).astype("float32")
    return x, levels_out


def fit_quantile_hgbr(
    train_df: pd.DataFrame,
    cat_cols: list[str],
    num_cols: list[str],
    target_clip: tuple[float, float] = (-300.0, 300.0),
) -> tuple[HistGradientBoostingRegressor, HistGradientBoostingRegressor, dict[str, list[str]]]:
    x_tr, cat_levels = _prepare_matrix(train_df, cat_cols, num_cols)
    y_tr = np.clip(train_df["target_delta_s"].to_numpy(dtype=np.float32), target_clip[0], target_clip[1])

    p50 = HistGradientBoostingRegressor(
        loss="absolute_error",
        max_iter=200,
        learning_rate=0.06,
        max_leaf_nodes=63,
        min_samples_leaf=50,
        l2_regularization=5.0,
        categorical_features="from_dtype",
        random_state=42,
    )
    p50.fit(x_tr, y_tr)

    p80 = HistGradientBoostingRegressor(
        loss="quantile",
        quantile=0.8,
        max_iter=140,
        learning_rate=0.06,
        max_leaf_nodes=47,
        min_samples_leaf=60,
        l2_regularization=5.0,
        categorical_features="from_dtype",
        random_state=42,
    )
    p80.fit(x_tr, np.abs(y_tr - p50.predict(x_tr)))
    return p50, p80, cat_levels


def predict_quantiles(
    p50: HistGradientBoostingRegressor,
    p80: HistGradientBoostingRegressor,
    df: pd.DataFrame,
    cat_cols: list[str],
    num_cols: list[str],
    cat_levels: dict[str, list[str]],
    clip_bounds: tuple[float, float] = (-240.0, 240.0),
) -> tuple[np.ndarray, np.ndarray]:
    x, _ = _prepare_matrix(df, cat_cols, num_cols, cat_levels)
    delta = np.clip(p50.predict(x), clip_bounds[0], clip_bounds[1])
    spread = np.clip(p80.predict(x), 5.0, 600.0)
    return delta, spread


def compile_serving_adjustments(
    system: str,
    train_df: pd.DataFrame,
    train_delta: np.ndarray,
    train_spread: np.ndarray,
    max_rows: int = 12_000,
) -> pd.DataFrame:
    """Distills gradient-boosted outputs into SQL adjustments matching live runtime application."""
    if system == "subway":
        # Live subway applies delta once per trip (i === 1 in blendStops) without stacking.
        delta_vals = train_delta.astype(np.float64)
    else:
        legs = np.maximum(train_df["legs"].to_numpy(dtype=np.float64), 1.0)
        delta_vals = train_delta.astype(np.float64) / legs

    work = pd.DataFrame({
        "system": system,
        "route": train_df["route"].astype(str),
        "dir": train_df["dir"].astype(int),
        "from_stop": train_df["from_stop"].astype(str),
        "to_stop": train_df["to_stop"].astype(str),
        "sched": train_df["sched"].astype(int),
        "band": train_df["band"].astype(int),
        "lead_bucket": train_df["lead_bucket"].astype(int),
        "delta_s": delta_vals,
        "p80_spread_s": train_spread,
    })

    seg_grp = (
        work.groupby(["system", "route", "dir", "from_stop", "to_stop", "sched", "band", "lead_bucket"], as_index=False)
        .agg(delta_s=("delta_s", "median"), p80_spread_s=("p80_spread_s", "median"), cnt=("delta_s", "size"))
    )
    seg_grp = seg_grp[seg_grp["cnt"] >= 8].sort_values("cnt", ascending=False).head(max_rows)
    seg_shrink = seg_grp["cnt"] / (seg_grp["cnt"] + 40.0)
    seg_grp["delta_s"] = np.clip(seg_grp["delta_s"] * seg_shrink, -15.0, 15.0)
    seg_grp["weight_live"] = np.clip(0.85 - 0.10 * seg_grp["lead_bucket"], 0.50, 0.88)

    route_grp = (
        work.groupby(["system", "route", "sched", "band", "lead_bucket"], as_index=False)
        .agg(delta_s=("delta_s", "median"), p80_spread_s=("p80_spread_s", "median"), cnt=("delta_s", "size"))
    )
    route_shrink = route_grp["cnt"] / (route_grp["cnt"] + 40.0)
    route_grp["dir"] = -1
    route_grp["from_stop"] = "*"
    route_grp["to_stop"] = "*"
    route_grp["delta_s"] = np.clip(route_grp["delta_s"] * route_shrink, -15.0, 15.0)
    route_grp["weight_live"] = np.clip(0.85 - 0.10 * route_grp["lead_bucket"], 0.50, 0.88)

    cols = ["system", "route", "dir", "from_stop", "to_stop", "sched", "band", "lead_bucket", "weight_live", "delta_s", "p80_spread_s"]
    out = pd.concat([seg_grp[cols], route_grp[cols]], ignore_index=True)
    out["delta_s"] = out["delta_s"].round(2)
    out["p80_spread_s"] = out["p80_spread_s"].round(2)
    out["weight_live"] = out["weight_live"].round(3)
    return out.drop_duplicates(subset=["system", "route", "dir", "from_stop", "to_stop", "sched", "band", "lead_bucket"], keep="first")


def apply_lookup_predictions(eval_df: pd.DataFrame, table_df: pd.DataFrame, system: str = "bus") -> np.ndarray:
    """Applies exact SQL lookup hierarchy mirroring live subway (1x trip) vs bus (per-leg) scaling."""
    exact = table_df[table_df["from_stop"] != "*"].set_index(
        ["route", "dir", "from_stop", "to_stop", "sched", "band", "lead_bucket"]
    )["delta_s"].to_dict()
    fallback = table_df[table_df["from_stop"] == "*"].set_index(
        ["route", "sched", "band", "lead_bucket"]
    )["delta_s"].to_dict()

    preds = np.zeros(len(eval_df), dtype=np.float32)
    for i, r in enumerate(eval_df.itertuples(index=False)):
        rt = str(r.route)
        k1 = (rt, int(r.dir), str(r.from_stop), str(r.to_stop), int(r.sched), int(r.band), int(r.lead_bucket))
        if k1 in exact:
            val = exact[k1]
        else:
            k2 = (rt, int(r.sched), int(r.band), int(r.lead_bucket))
            val = fallback.get(k2, 0.0)
        if system == "subway":
            preds[i] = float(np.clip(val, -15.0, 15.0))
        else:
            legs_n = max(float(getattr(r, "legs", 1) or 1), 1.0)
            preds[i] = float(np.clip(val * legs_n, -120.0, 120.0))
    return preds


def run_training_pipeline(
    con,
    corridors_json: Path,
    artifacts_dir: Path,
    train_end_utc: str = "2026-11-27T00:00:00Z",
) -> dict[str, Any]:
    from .features import build_bus_features, build_subway_features

    artifacts_dir.mkdir(parents=True, exist_ok=True)
    sub_tr, sub_ev = build_subway_features(con, corridors_json, train_end_utc=train_end_utc)
    bus_tr, bus_ev = build_bus_features(con, train_end_utc=train_end_utc)

    sub_p50, sub_p80, sub_cats = fit_quantile_hgbr(sub_tr, SUBWAY_CATS, SUBWAY_NUMS)
    sub_tr_d, sub_tr_s = predict_quantiles(sub_p50, sub_p80, sub_tr, SUBWAY_CATS, SUBWAY_NUMS, sub_cats)
    sub_ev_d, sub_ev_s = predict_quantiles(sub_p50, sub_p80, sub_ev, SUBWAY_CATS, SUBWAY_NUMS, sub_cats)

    bus_p50, bus_p80, bus_cats = fit_quantile_hgbr(bus_tr, BUS_CATS, BUS_NUMS)
    bus_tr_d, bus_tr_s = predict_quantiles(bus_p50, bus_p80, bus_tr, BUS_CATS, BUS_NUMS, bus_cats)
    bus_ev_d, bus_ev_s = predict_quantiles(bus_p50, bus_p80, bus_ev, BUS_CATS, BUS_NUMS, bus_cats)

    sub_lookup = compile_serving_adjustments("subway", sub_tr, sub_tr_d, sub_tr_s)
    bus_lookup = compile_serving_adjustments("bus", bus_tr, bus_tr_d, bus_tr_s)
    all_lookup = pd.concat([sub_lookup, bus_lookup], ignore_index=True)

    sub_ev_lookup_d = apply_lookup_predictions(sub_ev, sub_lookup, system="subway")
    bus_ev_lookup_d = apply_lookup_predictions(bus_ev, bus_lookup, system="bus")

    lookup_path = artifacts_dir / "learned_adjustments.json"
    lookup_path.write_text(all_lookup.to_json(orient="records") + "\n", encoding="utf-8")

    return {
        "train_end_utc": train_end_utc,
        "subway": {
            "train_rows": len(sub_tr),
            "eval_rows": len(sub_ev),
            "train_max_ts": str(sub_tr["scored_at"].max()),
            "eval_min_ts": str(sub_ev["scored_at"].min()),
            "eval_max_ts": str(sub_ev["scored_at"].max()),
            "eval_err_base": sub_ev["err_base_s"].to_numpy(dtype=np.float64),
            "eval_err_old_model": sub_ev["err_model_s"].to_numpy(dtype=np.float64),
            "eval_learned_n": sub_ev["learned_n"].to_numpy(dtype=np.int64),
            "eval_lead_bucket": sub_ev["lead_bucket"].to_numpy(dtype=np.int64),
            "eval_legs": sub_ev["legs"].to_numpy(dtype=np.int64),
            "eval_lgbm_delta": sub_ev_d,
            "eval_lookup_delta": sub_ev_lookup_d,
            "lookup_rows": len(sub_lookup),
            "feature_importance": {"model": "HistGradientBoostingRegressor(loss=absolute_error/quantile)"},
        },
        "bus": {
            "train_rows": len(bus_tr),
            "eval_rows": len(bus_ev),
            "train_max_ts": str(bus_tr["scored_at"].max()),
            "eval_min_ts": str(bus_ev["scored_at"].min()),
            "eval_max_ts": str(bus_ev["scored_at"].max()),
            "eval_err_base": bus_ev["err_base_s"].to_numpy(dtype=np.float64),
            "eval_err_old_model": bus_ev["err_model_s"].to_numpy(dtype=np.float64),
            "eval_learned_n": bus_ev["learned_n"].to_numpy(dtype=np.int64),
            "eval_lead_bucket": bus_ev["lead_bucket"].to_numpy(dtype=np.int64),
            "eval_legs": bus_ev["legs"].to_numpy(dtype=np.int64),
            "eval_lgbm_delta": bus_ev_d,
            "eval_lookup_delta": bus_ev_lookup_d,
            "lookup_rows": len(bus_lookup),
            "feature_importance": {"model": "HistGradientBoostingRegressor(loss=absolute_error/quantile)"},
        },
    }
