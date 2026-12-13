# Transit learning loop plan

On December 1, 2026 at 20:42 UTC, bus tracking samples and prediction scoring stopped updating in Octo for twelve days. Meanwhile, the live bus estimator was predicting arrivals 109.6 seconds late on average because 30-second GPS polls recorded only the slowest stops (`53.0 s` median dwell vs `16 s` typical) and added them on top of a fallback speed. This plan captures the fixes already built in Phase 0 and lays out Phases 1 through 7 so the map, the line trouble state, and the prediction scorer learn from complete history without breaking production.

Evidence and observations live in [`docs/issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md`](issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md). Related research: [`docs/research/2026-12-11-ride-benchmark-and-transfers.md`](research/2026-12-11-ride-benchmark-and-transfers.md) and [`docs/research/2026-12-11-mature-oss-and-open-data.md`](research/2026-12-11-mature-oss-and-open-data.md).

## Phase 0 baseline (measured before changes)

Every figure below comes directly from `raw.transit_prediction_scores` where at least one learned segment median applied (`learned_n IS NOT NULL`), covering 2026-11-15 to 2026-12-01. Any Phase 3 or Phase 4 model must beat these numbers on held-out future weeks before touching live traffic.

Subway (`492,759` scored predictions with learned segments out of `529,600` total subway scores):

| Lead bucket | Predictions | Base MAE | Model MAE | Base median / p80 error | Model median / p80 error | Model win rate |
| --- | --- | --- | --- | --- | --- | --- |
| 1–3 min | 211,410 | 37.3 s | 36.1 s | 28.0 s / 55.0 s | 27.1 s / 52.4 s | 58.5% |
| 3–6 min | 178,108 | 49.5 s | 47.9 s | 37.0 s / 75.0 s | 36.5 s / 72.6 s | 59.6% |
| 6–10 min | 103,241 | 56.5 s | 54.3 s | 45.0 s / 88.0 s | 43.4 s / 83.4 s | 59.5% |

On `1,484` large subway surprises (off by 5 minutes or more), base MAE was `368.4 s` and model MAE was `361.8 s`. Rain did not make subway error worse: with an active notice, dry error was `47.2 s` base (`45.6 s` model) across `317,642` predictions vs `42.6 s` base (`41.0 s` model) in rain across `23,730` predictions. Without a notice, dry error was `42.5 s` base (`41.2 s` model) across `140,451` predictions vs `40.2 s` base (`38.4 s` model) in rain across `1,723` predictions.

Bus (`419,340` scored predictions with learned segments out of `455,536` total bus scores):

| Lead bucket | Predictions | Base MAE | Model MAE | Base median / p80 error | Model median / p80 error | Model win rate |
| --- | --- | --- | --- | --- | --- | --- |
| 1–3 min | 226,394 | 41.5 s | 72.1 s | 34.8 s / 61.8 s | 67.9 s / 111.7 s | 26.1% |
| 3–6 min | 144,077 | 73.3 s | 145.7 s | 65.5 s / 115.3 s | 143.3 s / 219.5 s | 19.8% |
| 6–10 min | 48,869 | 113.7 s | 260.6 s | 106.0 s / 179.2 s | 263.4 s / 374.2 s | 12.6% |

Across all scored bus legs (`153.8 s` average actual time), base signed error averaged `+24.6 s` while the learned model averaged `+109.6 s` over-prediction.

## Standing library and storage choices

Every stage relies on proven open libraries and the workspace's existing Octo infrastructure rather than hand-rolled statistics or unbundled extra databases:

| Concern | Choice | Role |
| --- | --- | --- |
| Streaming online learning | [river](https://github.com/online-ml/river) | Per-observation quantile regression and drift detection updated from each 15-minute cycle |
| Structural disruption checks | [ruptures](https://github.com/deepmind/ruptures) | Offline/windowed changepoint detection telling steady slowdowns from brief jitter |
| Elevator and equipment failure risk | [lifelines](https://github.com/CamDavidsonPilon/lifelines) | Survival analysis estimating time until outage on subway station elevators |
| Multi-horizon tabular ML | LightGBM / XGBoost (offline GPU/laptop) | Predicts 1–10+ minute subway and bus legs plus detour risk from DuckLake Parquet |
| Hot operational serving | Octo Postgres | Serves short-window lookup tables (21-day subway hourly view, bounded bus samples) under the 30 s statement timeout |
| Historical lakehouse | Octo DuckLake (`datasets.register` + Parquet/Zstd) | Immutable versioned archive in R2 so 21-day/60-day Postgres pruning never destroys training history |
| Multi-service invariant proofs | [Quint](https://github.com/informalsystems/quint) | Model-checks handoff, retention safety, and atomic promotion gates in `docs/specs/transit_learning_loop.qnt` |

TimescaleDB and Prophet are omitted: Octo Postgres runs only `plpgsql` and `vector`, making a bounded hot Postgres window paired with Octo DuckLake the native design, while hour-of-week schedule features and gradient-boosted trees handle calendar seasonality directly. Subways.io (`subs.nyc`) is excluded because its terms reserve all rights and forbid reproduction; shared-track corridors come from MTA GTFS schedules supplemented by OpenRailwayMap/OSM where verified.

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

| Phase | Scope | Concrete exit check |
| --- | --- | --- |
| **Phase 0: Foundation and bleeding stop** | Register full historical backups into Octo DuckLake via `datasets.register` (preserving `985,136` scores, `5,300,220` bus samples, and `6,674,460` subway observations without triggering the 100k per-run cap or boundary skips on `analytics/exports`); narrow `marts.transit_segment_hourly` to 21 days so refreshes stay well under 30 s; isolate writes and trim loops in `scripts/transit-observe.ts`; stop 30 s GPS dwell poisoning across `busObserve.ts`, `busSegments.ts`, `busEstimate.ts`, and `score.ts`. | DuckLake snapshots match exact source counts, 21-day view refresh finishes in `20.7 s` (< 30 s), and bus unit tests confirm short legs no longer inflate past 110 s. *(Done in Phase 0 worktree + Octo DB/DuckLake; VPS deploy waits on owner approval.)* |
| **Phase 1: City and network context** | Derive shared-track corridors (Queens Blvd E/F/M/R, 8th Ave A/C) and station adjacency from MTA GTFS `stop_times` and `trips`; pull Open-Meteo point-in-time historical and live weather; join `raw.mta_bus_segment_speeds` (`190,276` rows across 349 routes), `core.street_events` (`935` rows including `46` closures), 511NY roadwork/detours, and street incident tables; handle sparse DOT link coverage (`~2.1%` of bus stops sit within 80 m of a speed link). | Corridors and weather columns join cleanly in DuckLake without proprietary `subs.nyc` dependencies. |
| **Phase 2: DuckLake feature store** | Partition ongoing observations, bus travel samples, weather, closures, and MTA speeds into immutable dated Parquet partitions; compact partitions cleanly; publish versioned feature datasets reading strictly up to cutoff timestamp `T` with zero future leakage. | Training queries read exclusively from versioned DuckLake snapshots without querying live Postgres tables. |
| **Phase 3: Mature streaming and reliability detectors** | Run `river` online quantile regressors (p50 and p80) incrementally on each 15-minute batch; run `ruptures` over segment time series to catch quiet slowdowns before notice text updates; fit `lifelines` hazard models on historical elevator outage logs so accessibility routes reflect breakout risk. | Replay of a known slow week detects segment degradation before keyword notices fire, without elevating clean weeks. |
| **Phase 4: Multi-horizon offline ML** | Train tabular LightGBM/XGBoost models off-server (workstation or Mac connected via Tailscale to Octo DuckLake R2 objects) for subway and bus legs across 1–3, 3–6, and 6–10+ minute horizons, incorporating upstream train headways, shared corridors, road closures, and MTA baseline speed priors. | Candidate lookup/tree artifact outperforms Phase 0 baselines across every lead bucket on held-out dates and cuts tail p90 error. |
| **Phase 5: Offline replay and promotion gate** | Score every candidate strictly against unseen future holdout snapshots (never overlapping `trainSnap < evalSnap`). Automate the promotion gate so serving switches only when subway MAE, bus MAE, and worst-decile regression checks all pass simultaneously. | Automated report shows lower MAE across all buckets with zero tail regression; bad candidates are blocked before touching serving tables. |
| **Phase 6: Live serving and frontend visual sync** | Publish compact learned lookup tables and multipliers keyed by `(route, dir, from_stop, to_stop, sched_band)` with snapshot version stamps; add `Etag` / cache-version sync between backend API responses and browser `history.ts` / `busEstimate.ts` clients so train/bus motion updates atomically per 15-minute/hourly cadence with instant fallback to safe constants. | Map clients pick up updated learned tables smoothly without visual jumps or stale-cache mismatches. |
| **Phase 7: Continuous verification and watchdogs** | Maintain the 5-layer validation pyramid: Quint formal safety proofs (`docs/specs/transit_learning_loop.qnt`), deterministic math/property tests in Vitest, offline temporal holdout replay, metamorphic shift/weather invariance checks, and live production staleness watchdogs alerting when observation or score timestamps stop advancing. | Production freshness monitor alerts within 45 minutes of any pipeline stall, eliminating silent multi-day blackouts. |

## Validation pyramid

1. **Formal state-machine safety (`Quint`):** Models the handoff between live observer, Postgres short-window retention pruning, DuckLake immutable snapshots, offline evaluation (`trainSnap < evalSnap`), and atomic serving pointer switches (`docs/specs/transit_learning_loop.qnt`).
2. **Deterministic unit and contract verification:** Tests dwell clamping, travel extraction, scoring buckets, and API response shapes (`vitest` + TypeScript checks).
3. **Metamorphic relation checks:** Shifts timestamps, permutes batches safely within bounds, and tests null conditions (`traffic = null`) to confirm graceful unknowns rather than zero coercion.
4. **Strict temporal holdout replay:** Every candidate model trains strictly on snapshots earlier than its evaluation window (`raw.transit_prediction_scores` rules + DuckLake snapshots).
5. **Operational freshness watchdogs:** Tracks latest timestamp lag across subway observations, bus samples, prediction scores, and materialized view refreshes on `/transit-health`.
