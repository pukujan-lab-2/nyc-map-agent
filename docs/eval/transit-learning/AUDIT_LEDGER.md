# Transit learning loop audit ledger

Append-only operational ledger recording every baseline measurement, promoted or rolled-back model run, live post-deploy accuracy check, and verification gate across Octo Postgres, Octo DuckLake, and production serving on `nyc.design-bakery.com`. Automated run telemetry is also stored persistently in `core.transit_retrain_runs` and exposed via `GET /api/transit-health/learning` (`recentRuns`).

Related documents:
- Plan & architecture: [`docs/PLAN-transit-learning-loop.md`](../../PLAN-transit-learning-loop.md)
- Multi-year archives & service states: [`docs/research/2026-12-13-mta-multiyear-archives-and-service-states.md`](../../research/2026-12-13-mta-multiyear-archives-and-service-states.md)
- Observational issue log: [`docs/issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md`](../../issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md)
- Formal model check: [`docs/specs/transit_learning_loop.qnt`](../../specs/transit_learning_loop.qnt)

---

## Phase 0 baseline (2026-11-15 to 2026-12-01, pre-upgrade)

- **Scope:** `492,759` learned subway predictions (`529,600` total) and `419,340` learned bus predictions (`455,536` total) in `raw.transit_prediction_scores`.
- **Subway baseline MAE:** `37.3 s` (1–3 min), `49.5 s` (3–6 min), `56.5 s` (6–10 min) feed vs `36.1 s` / `47.9 s` / `54.3 s` legacy model.
- **Bus baseline MAE (broken dwell censoring):** `72.1 s` (1–3 min vs `41.5 s` unlearned), `145.7 s` (3–6 min vs `73.3 s` unlearned), `260.6 s` (6–10 min vs `113.7 s` unlearned); `+109.6 s` mean signed lateness bias (`53.0 s` median dwell vs `16 s` typical).
- **Operational defect:** On `2026-12-01T20:42:45Z`, `REFRESH MATERIALIZED VIEW CONCURRENTLY marts.transit_segment_hourly` hit Postgres `57014` statement timeout, silently halting bus sampling and live scoring for 12 days until Phase 0 deployed (`17:11 UTC` resumption, 21-day view `20.7 s`).

---

## Run 1 — `lgbm-20261213T174901Z` (Promoted, then rolled back after live catch)

- **Outcome:** Promoted cleanly under initial gate, then **caught by live score audit & rolled back**.
- **Holdout metrics (`94,000` subway / `79,976` bus):** Subway compiled lookup `39.29 s` MAE (`p90 89.66 s`) vs `44.96 s` feed; bus compiled lookup `45.16 s` MAE (`p90 97.88 s`) vs `119.41 s` broken legacy / `60.34 s` unlearned.
- **Root cause found live:** Multi-stop subway trips stacked per-segment `delta_s` across every stop (`+delta * legs`), hurting `4plus_legs` trips in live scoring even when aggregate `1_leg` holdout improved.
- **Engineering safeguards added before Run 2:**
  1. Single-trip subway cap (`±15 s` applied once per trip in both `compile_serving_adjustments` and `blendStops`) and true per-leg scaling for bus (`[-120, 120] s`).
  2. Mandatory `by_legs` holdout parity gate (`1_leg`, `2_3_legs`, `4plus_legs`) in `ml/transit/gate.py` rejecting any candidate that regresses multi-stop trips.
  3. Automated 2-hour live accuracy guardrail (`scripts/transit-guardrail.ts` / `nyc-transit-guardrail.timer`) firing automatic rollback on live regression.

---

## Run 2 — `lgbm-20261213T235719Z` (Promoted and verified live win)

- **Outcome:** **Promoted and verified winning on live production traffic across all 8 lead/leg buckets.**
- **Holdout metrics (post-Phase 0 + closed-loop per-leg fix):**
  - **Subway:** Lookup `43.78 s` MAE (`p90 96.0 s`) vs `44.95 s` prior model / `45.57 s` raw feed (`1_leg 42.36 s`, `2_3_legs 42.57 s`, `4plus_legs 47.30 s`).
  - **Bus:** Lookup `53.12 s` MAE (`4plus_legs 73.40 s` vs `82.92 s` base / `101.65 s` legacy).
- **Verified live accuracy post-deploy (`2026-12-14 00:00:00Z+`, 800 subway + 800 bus live predictions):**

| System & Slice | Unlearned / Raw Feed MAE | Run 2 Active Model MAE | Delta |
| --- | --- | --- | --- |
| **Subway — Overall (800 trips)** | `40.66 s` | `36.31 s` | `-4.35 s` (`-10.7%`) |
| **Subway — `1_leg`** | `42.81 s` | `38.80 s` | `-4.01 s` |
| **Subway — `2_3_legs`** | `36.41 s` | `32.40 s` | `-4.01 s` |
| **Subway — `4plus_legs`** | `47.21 s` | `41.71 s` | `-5.50 s` |
| **Bus — Overall (800 trips)** | `50.60 s` | `48.65 s` | `-1.95 s` |
| **Bus — `1_leg`** | `38.86 s` | `30.98 s` | `-7.88 s` |
| **Bus — `2_3_legs`** | `35.96 s` | `35.44 s` | `-0.52 s` |
| **Bus — `4plus_legs`** | `70.52 s` | `68.37 s` | `-2.15 s` |

---

## Run 3 — `lgbm-20261214T031550Z` (5-year archive + 5-borough local weather & floods — promoted live)

- **Outcome:** Promoted cleanly (`run-20261214T031501Z`, `promoted: true`, `temporal_leakage_free: true`, `16,610` learned adjustments across all 4 conditions) on the full 5-year Subwaydata (`865,698` rows), 2023–2026 bus speeds (`92,647` rows), 5-borough Open-Meteo weather (`219,000` rows), Flood Vulnerability Index (`496` stations), FloodNet (`3,714` events), and 311 flood reports (`33,781` hourly buckets) lake.
- **Holdout metrics (`50,354` subway / `46,170` bus unseen eval rows):**
  - **Subway:** Lookup `42.99 s` MAE (`+0.3 s` bias, `p90 94.26 s`; `1-3m 34.39 s`, `3-6m 46.59 s`, `6-10m 54.15 s`; `1_leg 41.06 s`, `2_3_legs 41.83 s`, `4plus_legs 47.24 s`) vs `44.62 s` prior / `45.44 s` base; full GBDT `34.87 s` MAE (`p90 80.63 s`).
  - **Bus:** Lookup `52.40 s` MAE (`p90 115.12 s`; `1-3m 37.54 s`, `3-6m 63.23 s`, `6-10m 97.71 s`; `1_leg 40.46 s`, `2_3_legs 41.01 s`, `4plus_legs 72.07 s`) vs `58.15 s` base / `98.26 s` prior; full GBDT `39.83 s` MAE (`p90 88.45 s`).
- **Operational upgrades queued for Run 4 (`feat/transit-holds-bunching-sync`):**
  - Year-by-year Socrata sync for Open NY bus speeds and 311 floods, non-clobbering Parquet cache protection on transient 0-row upstream fetches, and DuckLake HTTP 404 fallback creation in `retrain_job.py`.
  - Subway terminal-holding features (`is_terminal_origin`, `is_near_terminal`, `lagged_terminal_hold_ratio_15m`, `lagged_terminal_gap_ratio_15m`) and bus bunching/headway features (`prev_bus_headway_s`, `bus_headway_ratio`, `is_bus_bunched`, `is_bus_big_gap`, `lagged_bus_route_ratio_15m`), plus live overdue-hold and bunched-bus telemetry in `GET /api/transit-health/learning` (`0 B` client JS delta).
