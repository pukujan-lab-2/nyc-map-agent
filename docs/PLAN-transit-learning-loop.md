# Transit learning loop plan

On December 1, 2026 at 20:42 UTC, bus tracking samples and prediction scoring stopped updating in Octo for twelve days. Meanwhile, the live bus estimator was predicting arrivals 109.6 seconds late on average because 30-second GPS polls recorded only the slowest stops (`53.0 s` median dwell vs `16 s` typical) and added them on top of a fallback speed. All eight phases (Phases 0 through 7) plus seasonal multi-year backfill and condition-aware live serving are now built, tested against real historical Octo data, formally model-checked, and audited end-to-end.

Evidence, operational history, and research live in:
- Audit ledger: [`docs/eval/transit-learning/AUDIT_LEDGER.md`](eval/transit-learning/AUDIT_LEDGER.md) (and Octo `core.transit_retrain_runs` / `/api/transit-health/learning`)
- Issue log: [`docs/issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md`](issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md)
- Multi-year archives & service-state matrix: [`docs/research/2026-12-13-mta-multiyear-archives-and-service-states.md`](research/2026-12-13-mta-multiyear-archives-and-service-states.md)
- Earlier benchmarks & OSS stack: [`docs/research/2026-12-11-ride-benchmark-and-transfers.md`](research/2026-12-11-ride-benchmark-and-transfers.md) and [`docs/research/2026-12-11-mature-oss-and-open-data.md`](research/2026-12-11-mature-oss-and-open-data.md)

## Phase 0 baseline (measured before changes)

Every figure below comes directly from `raw.transit_prediction_scores` where at least one learned segment median applied (`learned_n IS NOT NULL`), covering 2026-11-15 to 2026-12-01.

Subway (`492,759` scored predictions with learned segments out of `529,600` total subway scores):

| Lead bucket | Predictions | Base MAE | Model MAE | Base median / p80 error | Model median / p80 error | Model win rate |
| --- | --- | --- | --- | --- | --- | --- |
| 1–3 min | 211,410 | 37.3 s | 36.1 s | 28.0 s / 55.0 s | 27.1 s / 52.4 s | 58.5% |
| 3–6 min | 178,108 | 49.5 s | 47.9 s | 37.0 s / 75.0 s | 36.5 s / 72.6 s | 59.6% |
| 6–10 min | 103,241 | 56.5 s | 54.3 s | 45.0 s / 88.0 s | 43.4 s / 83.4 s | 59.5% |

Bus (`419,340` scored predictions with learned segments out of `455,536` total bus scores, `+109.6 s` mean signed error):

| Lead bucket | Predictions | Base MAE | Model MAE | Base median / p80 error | Model median / p80 error | Model win rate |
| --- | --- | --- | --- | --- | --- | --- |
| 1–3 min | 226,394 | 41.5 s | 72.1 s | 34.8 s / 61.8 s | 67.9 s / 111.7 s | 26.1% |
| 3–6 min | 144,077 | 73.3 s | 145.7 s | 65.5 s / 115.3 s | 143.3 s / 219.5 s | 19.8% |
| 6–10 min | 48,869 | 113.7 s | 260.6 s | 106.0 s / 179.2 s | 263.4 s / 374.2 s | 12.6% |

## Holdout results achieved (measured on 173,976 unseen predictions)

Training ran strictly on observations before `2026-11-27T00:00:00Z` (`436,000` subway and `375,948` bus scores) and evaluated on unseen holdout dates (`2026-11-26 19:00 EST` through `2026-12-13 12:11 EST`: `94,000` subway and `79,976` bus predictions). Both full histogram gradient-boosted quantile models (`HistGradientBoostingRegressor`) and the distilled SQL lookup table (`lgbm-20261213T174901Z`, `26,166` adjustment rows) passed every promotion gate check (`ml/transit/artifacts/eval_report.json`):

Subway holdout MAE (`94,000` unseen predictions):

| Horizon | Raw feed MAE | Previous live blend MAE | Full GBDT MAE | Compiled lookup MAE |
| --- | --- | --- | --- | --- |
| 1–3 min | 36.71 s | 35.55 s | 26.80 s | 30.80 s |
| 3–6 min | 48.10 s | 46.59 s | 37.29 s | 43.01 s |
| 6–10 min | 55.97 s | 53.63 s | 44.56 s | 51.83 s |
| All / p90 | 44.96 s / 96.0 s | 43.53 s / 92.86 s | 33.81 s / 77.04 s | 39.29 s / 89.66 s |

Bus holdout MAE (`79,976` unseen predictions):

| Horizon | Unlearned base MAE | Previous broken model MAE | Full GBDT MAE | Compiled lookup MAE |
| --- | --- | --- | --- | --- |
| 1–3 min | 41.02 s | 70.95 s | 27.88 s | 34.74 s |
| 3–6 min | 74.05 s | 150.09 s | 45.60 s | 54.03 s |
| 6–10 min | 115.62 s | 269.17 s | 61.60 s | 70.46 s |
| All / p90 / signed bias | 60.34 s / 130.83 s / +30.10 s | 119.41 s / 254.21 s / +111.19 s | 37.55 s / 82.99 s / -2.23 s | 45.16 s / 97.88 s / +1.18 s |

## Standing library and storage choices

| Concern | Choice | Verified artifact / status |
| --- | --- | --- |
| Streaming drift & online checks | [river](https://github.com/online-ml/river) | `ml/transit/online_river.py`: detected `180` subway and `185` bus ADWIN drift shifts; confirmed linear SGD lags non-linear boosted trees (`81.39 s` vs `33.81 s`) |
| Structural disruption checks | [ruptures](https://github.com/deepmind/ruptures) | `ml/transit/changepoints.py`: PELT RBF detector across 8 NYC shared-track trunks over `6.67M` obs -> `marts.transit_corridor_status` |
| Elevator reliability risk | [lifelines](https://github.com/CamDavidsonPilon/lifelines) | `ml/transit/elevators.py`: Kaplan-Meier + CoxPH across `181` outage records (`8.0 h` median, `11.0 h` unplanned p80) -> `marts.transit_elevator_risk` |
| Multi-horizon prediction | `scikit-learn` `HistGradientBoostingRegressor` | `ml/transit/train_ml.py`: native histogram GBDT (`absolute_error` + `quantile(0.8)`) with zero external OpenMP binary dependencies |
| Hot operational serving | Octo Postgres | `db/migrations/20261213120000` (21-day view refreshing in `20.7 s`) + `20261213150000` (serving tables & model registry) |
| Historical lakehouse | Octo DuckLake (`datasets.register` + Parquet/Zstd) | Holds 7 registered datasets (`transit-segment-obs` `6.67M`, `transit-bus-segment-samples` `5.30M`, `transit-prediction-scores` `985K`, `nyc-weather-hourly` `1,272`, `nyc-street-events` `935`, `mta-bus-segment-speeds` `190,374`, `nyc-elevator-outages` `192`) |
| Multi-service invariant proofs | [Quint](https://github.com/informalsystems/quint) | `docs/specs/transit_learning_loop.qnt` verified across 5,000 random traces with zero invariant violations |

## Phases 0 through 7

```mermaid
graph TD
    P0[Phase 0: DuckLake backup and bleeding stop] --> P1[Phase 1: Network and city context]
    P1 --> P2[Phase 2: DuckLake feature snapshots]
    P2 --> P3[Phase 3: Online river and ruptures]
    P3 --> P4[Phase 4: Offline tabular ML]
    P4 --> P5[Phase 5: Shadow promotion gate]
    P5 --> P6[Phase 6: Live serving and UI sync]
    P6 --> P7[Phase 7: Monitoring and Quint]
```

| Phase | Built module / table | Status |
| --- | --- | --- |
| **Phase 0: DuckLake archival & bleeding stop** | `scripts/transit-observe.ts`, `db/migrations/20261213120000_transit_hourly_21d_window.sql`, `busObserve.ts`, `busSegments.ts`, `busEstimate.ts`, `score.ts` | Merged & deployed live (`17:11 UTC` resumption verified) |
| **Phase 1: City & network context** | `ml/transit/corridors.py` (`1,422` shared/interlocking segments from MTA GTFS, zero `subs.nyc`), Open-Meteo `nyc-weather-hourly`, `nyc-street-events`, `mta-bus-segment-speeds`, `nyc-elevator-outages` | Built & registered in Octo DuckLake |
| **Phase 2: DuckLake feature store** | `ml/transit/lake.py`, `ml/transit/features.py` (strict `train_max_ts < eval_min_ts` guard, lagged 15-min corridor ratios, travel-only bus stats) | Built & verified |
| **Phase 3: Online, changepoint & survival models** | `ml/transit/online_river.py`, `ml/transit/changepoints.py`, `ml/transit/elevators.py` | Built & published into Postgres marts |
| **Phase 4: Multi-horizon GBDT & distillation** | `ml/transit/train_ml.py` (`26,166` serving adjustment rows covering exact segment & route/band fallbacks) | Built & verified |
| **Phase 5: Shadow promotion gate** | `ml/transit/gate.py`, `ml/transit/publish.py` (`by_legs` holdout parity, lead & p90 tail checks) | Enforced before promotion |
| **Phase 6: Live serving & frontend sync** | `server/features/transit/segments.ts`, `busSegments.ts`, `src/features/transit/history.ts`, `score.ts`, `learningHealth.ts` | Built, tested & live |
| **Phase 7: Closed-loop automation & verification** | `ml/transit/retrain_job.py` (weekly DuckLake sync + retrain), `scripts/transit-guardrail.ts` (2 h live auto-rollback), `docs/specs/transit_learning_loop.qnt` (Quint 5,000 traces), `scripts/feeds.ts`, `ml/transit/tests/` | Automated & verified |

## Platform countdowns at 40 St

A delayed Flushing-bound 7 [stayed at 1 min on the station sign for two to three minutes](issue-logs/2026-12-14-7-trains-at-74-st.md#provenance-and-context). Starting a 60-second animation on the first reading could put the marker at the platform over a minute early. The rider saw 0 during braking, so counting every second at 0 as stopped time could inflate dwell.

### What the archive can verify

Octo began saving public reports in `raw.transit_replay` at 21:00:27 New York time on December 14, 2026, after the reported arrival. The following examples from that evening describe feed reports only. The archive does not capture station signs.

| New York time | Recorded example | Implication for scoring |
| --- | --- | --- |
| 21:26:10 | At 40 St toward Flushing (platform 715N), local trip `126750_7..N` was incoming with 16 seconds left. | The [app's minute calculation](../src/features/transit/model.ts) already rounds down to 0 here. An app zero alone cannot establish platform entry. |
| 21:26:41 and 21:27:12 | Both polls showed that trip stopped with the same vehicle timestamp of 21:26:10. | Keep both poll times to measure how long the report persisted. Count one distinct stopped report. The second poll cannot establish another 31 seconds of dwell. |
| 21:24:05 | At Flushing–Main St, outbound trip `129500_7..S` was reported stopped at its origin (701S) with 10 min 55 sec until scheduled departure. | Score boarding at the origin separately from intermediate stops and inbound terminal arrivals. |

### Proposed field check

Pair timestamped sign readings with phone and feed observations for the same trip, platform, direction and local or express service. Measure how long 1 persists and compare the first 0 with visible platform entry. Record full stop, door opening and departure independently when visible. Leave missing events unknown. The [segment observer](../server/features/transit/observe.ts) detects a stop disappearing from predictions, which can happen after the train has moved on.

Replay the delayed approach and measure how early the marker reaches the platform and how long it lingers after departure. Keep the rider's rough 30-second stop and directional spacing as context until repeated visits establish a distribution. This check is a proposal. It introduces no countdown or dwell rules.

### December 14 fallback review

The [station motion model](../src/features/transit/dwell.ts) uses a fallback only when live departure and usable hourly history are missing. In the seven days reviewed on December 14, weekday medians in Octo’s subway dwell records (`raw.transit_segment_obs`) were 20 seconds at 40 St in both windows. At 74 St–Broadway they were 20 seconds outside peak and 30 during peak. The review grouped both directions by station and used New York observation times from 7 to 10 a.m. and 4 to 7 p.m., excluding the ending hour. These records reflect feed timings. They cannot establish how long doors stayed open.

The local change uses those station medians and a 25-second general fallback. Transfers use 35 seconds and named major complexes use 45 seconds at weekday peaks. The Queens Boulevard platforms at Jackson Heights (G14) had no dwell records in this sample. Their peak allowance is a working estimate based on the rider’s report. Crowding is unmeasured. Compare against observed departures before treating that allowance as calibrated.

### Detecting a subway departure on the phone

The rider wanted trip progress to start automatically after boarding the M. [Google Maps describes tracking transit progress and notifying riders about transfers](https://blog.google/products-and-platforms/products/maps/never-miss-your-stop-again-step-step-directions-transit-navigation/). Its [original Android transit description](https://maps.googleblog.com/2011/07/google-maps-57-for-android-introduces.html) describes GPS along the route. These sources do not specify a boarding threshold.

Our [departure detector](../src/features/underground/boarding.ts) uses location already shared with the app after the rider chooses Go. It keeps two readings in memory. The first subway leg starts after a slow or stationary reading within 120 metres of the boarding point and at least three forward updates spanning 110 metres and eight seconds, averaging at least six metres per second. The phone can estimate speed from successive locations when the browser omits speed. These initial settings need field testing.

Test Elmhurst Av to Jackson Heights in both directions, including a rider waiting on the platform, one on a parallel road and one losing signal before departure. Compare the observed departure with the start of ride progress. Location can support the planned leg without identifying a particular train on shared tracks. During a blackout, keep the manual fallback available.
