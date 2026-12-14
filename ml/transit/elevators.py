"""Elevator outage duration and failure survival modeling with lifelines."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any

import duckdb
from lifelines import CoxPHFitter, KaplanMeierFitter
import numpy as np
import pandas as pd


def fit_elevator_survival(
    df_outages: pd.DataFrame,
    now_utc: datetime | None = None,
    df_inventory: pd.DataFrame | None = None,
) -> dict[str, Any]:
    """Fits Kaplan-Meier & CoxPH models over real MTA elevator outage durations and unit ages."""
    now = now_utc or datetime.now(timezone.utc)
    el = df_outages[df_outages["equipmenttype"] == "EL"].copy()
    if el.empty:
        return {"fitted": False, "equipment": [], "strata": {}}

    start_dt = pd.to_datetime(el["outagedate"], format="%m/%d/%Y %I:%M:%S %p", errors="coerce").dt.tz_localize(
        "America/New_York", ambiguous="NaT", nonexistent="NaT"
    ).dt.tz_convert("UTC")
    est_end = pd.to_datetime(el["estimatedreturntoservice"], format="%m/%d/%Y %I:%M:%S %p", errors="coerce").dt.tz_localize(
        "America/New_York", ambiguous="NaT", nonexistent="NaT"
    ).dt.tz_convert("UTC")

    # Planned outages carry explicit scheduled duration; active unplanned outages are right-censored at now
    # (or use estimated return if scheduled) so Kaplan-Meier estimates empirical duration distribution honestly.
    durations_h: list[float] = []
    events: list[int] = []
    for is_up, s, e in zip(el["is_upcoming"], start_dt, est_end):
        if pd.notna(s) and pd.notna(e) and e > s:
            dur = (e - s).total_seconds() / 3600.0
            ev = 1 if bool(is_up) or e <= now else 0
        elif pd.notna(s) and s <= now:
            dur = max(0.5, (now - s).total_seconds() / 3600.0)
            ev = 0  # Ongoing active outage: right-censored observation
        else:
            dur = 4.0
            ev = 0
        durations_h.append(float(np.clip(dur, 0.25, 24.0 * 180.0)))
        events.append(int(ev))

    el["duration_h"] = durations_h
    el["event"] = events
    el["is_planned"] = el["reason"].astype(str).str.contains("Maintenance|Capital|Modernization|Rehab", case=False, na=False).astype(int)
    el["ada_num"] = el["ada"].astype(int)
    el["redundant_num"] = el["redundant"].astype(int)

    has_age = False
    if df_inventory is not None and not df_inventory.empty and "age_years" in df_inventory.columns:
        inv = df_inventory[["equipment_id", "age_years"]].copy()
        inv["equipment_id"] = inv["equipment_id"].astype(str).str.strip().str.upper()
        inv["age_years"] = pd.to_numeric(inv["age_years"], errors="coerce")
        age_map = inv.dropna(subset=["age_years"]).drop_duplicates("equipment_id").set_index("equipment_id")["age_years"].to_dict()
        if age_map:
            med_age = float(np.median(list(age_map.values())))
            el["age_years"] = el["equipment_id"].astype(str).str.strip().str.upper().map(age_map).fillna(med_age).astype(float)
            has_age = el["age_years"].nunique() > 1
        else:
            el["age_years"] = 20.0
    else:
        el["age_years"] = 20.0

    # Fit stratified Kaplan-Meier curves
    strata: dict[str, dict[str, float]] = {}
    for label, mask in [
        ("planned", el["is_planned"] == 1),
        ("unplanned", el["is_planned"] == 0),
        ("all", pd.Series(True, index=el.index)),
    ]:
        sub = el[mask]
        if len(sub) < 3:
            continue
        kmf = KaplanMeierFitter()
        kmf.fit(sub["duration_h"], event_observed=sub["event"], label=label)
        med = kmf.median_survival_time_
        if not np.isfinite(med):
            med = float(np.median(sub["duration_h"]))
        # 80th percentile duration (survival <= 0.20)
        sf = kmf.survival_function_
        tail_idx = sf[sf[label] <= 0.20].index
        p80 = float(tail_idx[0]) if len(tail_idx) > 0 else float(max(med * 1.5, np.percentile(sub["duration_h"], 80)))
        strata[label] = {
            "count": int(len(sub)),
            "events": int(sub["event"].sum()),
            "median_repair_h": round(float(med), 2),
            "p80_repair_h": round(float(max(p80, med)), 2),
        }

    # Fit penalized CoxPH model if there are enough observed events & variance
    cph_ok = False
    cph = CoxPHFitter(penalizer=0.5)
    cov_cols = ["is_planned", "ada_num", "redundant_num"] + (["age_years"] if has_age else [])
    use_cols = [c for c in cov_cols if el[c].nunique() > 1]
    if el["event"].sum() >= 5 and len(use_cols) >= 1:
        try:
            cph.fit(el[["duration_h", "event", *use_cols]], duration_col="duration_h", event_col="event")
            cph_ok = True
        except Exception:
            cph_ok = False

    out_rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    for idx, row in el.iterrows():
        eid = str(row["equipment_id"])
        if eid in seen:
            continue
        seen.add(eid)
        stratum = strata.get("planned" if row["is_planned"] == 1 else "unplanned", strata["all"])
        med_h = stratum["median_repair_h"]
        p80_h = stratum["p80_repair_h"]
        if cph_ok:
            try:
                sf_row = cph.predict_survival_function(el.loc[[idx], use_cols], times=[24.0])
                p_still_out_24h = float(sf_row.iloc[0, 0])
            except Exception:
                p_still_out_24h = float(np.clip(med_h / 24.0, 0.05, 0.99))
        else:
            p_still_out_24h = float(np.clip(med_h / max(med_h + 24.0, 1.0), 0.05, 0.99))
        out_rows.append({
            "equipment_id": eid,
            "station": str(row["station"]),
            "ada": bool(row["ada"]),
            "redundant": bool(row["redundant"]),
            "is_upcoming": bool(row["is_upcoming"]),
            "reason": str(row["reason"]),
            "median_repair_h": round(float(med_h), 2),
            "p80_repair_h": round(float(max(p80_h, med_h)), 2),
            "risk_24h": round(float(np.clip(p_still_out_24h, 0.0, 1.0)), 3),
            "updated_at": now.isoformat(),
        })

    out_rows.sort(key=lambda r: (not r["ada"], -r["risk_24h"], r["equipment_id"]))
    return {
        "fitted": True,
        "cox_ph_fitted": cph_ok,
        "total_elevators_modeled": len(out_rows),
        "strata": strata,
        "equipment": out_rows,
    }


def main() -> None:
    from .lake import open_lake_connection

    con = open_lake_connection()
    df_outages = con.execute("SELECT * FROM elevator_outages").df()
    df_inv = con.execute("SELECT * FROM mta_elevator_inventory").df()
    result = fit_elevator_survival(df_outages, df_inventory=df_inv)
    out = Path(__file__).resolve().parent / "artifacts" / "elevator_risk.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(
        f"lifelines: modeled {result.get('total_elevators_modeled', 0)} elevators "
        f"(cox_ph={result.get('cox_ph_fitted')}) -> {out}"
    )


if __name__ == "__main__":
    main()
