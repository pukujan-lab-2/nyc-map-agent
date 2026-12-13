# Mature libraries and open data sources for the transit learning loop

Written 2026-12-11; updated 2026-12-13 after auditing live Octo capabilities, Postgres extensions, and data licensing. Companion to [`docs/PLAN-transit-learning-loop.md`](../PLAN-transit-learning-loop.md) and [`docs/issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md`](../issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md).

## Core constraint

Every stage of the learning loop builds on mature open libraries proven on physical transit and reliability data instead of bespoke formulas or hand-tuned detectors. Python is appropriate where standard statistical and ML tooling lives in Python, while live serving remains fast SQL and TypeScript inside the existing Octo workspace.

## Library choices evaluated against live infrastructure

| Concern | Chosen tool | Status in plan | Reality verified on 2026-12-13 |
| --- | --- | --- | --- |
| Streaming online learning | [river](https://github.com/online-ml/river) | Active target (Phase 3) | Suits 15-minute observation batches cleanly without reloading multi-month tables per update |
| Equipment failure survival analysis | [lifelines](https://lifelines.readthedocs.io/) | Active target (Phase 3) | Best suited for subway elevator outages (time-to-breakdown) rather than train bunching |
| Segment regime shifts | [ruptures](https://github.com/deepmind/ruptures) | Active target (Phase 3) | Direct way to detect step changes in segment travel times ahead of keyword notices |
| Multi-horizon prediction | LightGBM / XGBoost | Active target (Phase 4) | Trained offline on Mac/GPU workstations reading Parquet directly from Octo DuckLake |
| Historical lakehouse | Octo DuckLake (Parquet + Zstd in R2) | Live (Phase 0 complete) | Octo supports `datasets.register`, snapshots, compaction, and analytics specs. Scheduled `analytics/exports` enforces a 100,000-row cap per run and `>` boundary filtering, so initial historical backfills (`985,136` scores, `5.30M` bus samples, `6.67M` subway obs) used lossless Postgres `COPY` chunks registered directly via `datasets.register`. |
| Operational serving DB | Octo Postgres (`plpgsql`, `vector` only) | Live (Phase 0 fixed) | **`timescaledb` is not available** on Octo Postgres (`statement_timeout` is `30 s`). Heavy 60-day `percentile_cont` refreshes crossed 30 s on Dec 1; keeping hot Postgres views to 21 days keeps `marts.transit_segment_hourly` refreshes at ~`20.7 s` while DuckLake holds unlimited history. |
| Calendar smoothing check | Prophet | Dropped | Redundant alongside NYC schedule-band features and gradient-boosted tabular trees |

## Live Octo inventory audited on 2026-12-13

- `raw.transit_segment_obs`: `6,674,460` subway segment travel and dwell rows (`2026-10-22` through `2026-12-13`). Archived in DuckLake dataset `transit-segment-obs`.
- `raw.transit_bus_segment_samples`: `5,300,220` aggregated key rows across `361` bus routes (`2026-10-22` through `2026-12-01` before the timeout stall): `4,232,371` `travel` rows (`65.0 s` median, `78.9 s` average) and `1,067,849` right-censored `dwell` rows (`53.0 s` median, `55.8 s` average). Archived in DuckLake dataset `transit-bus-segment-samples`.
- `raw.transit_prediction_scores`: `985,136` scored live predictions (`529,600` subway, `455,536` bus from `2026-11-15` to `2026-12-01`). Only `9,615` of `455,536` bus predictions (~2.1%) and `0` subway predictions had a DOT highway/bridge traffic speed link within 80 m. Archived in DuckLake dataset `transit-prediction-scores`.
- `raw.mta_bus_segment_speeds`: `190,276` historical MTA segment speed rows across `349` routes, supplying strong prior travel speeds per timepoint pair even where live probes are thin.
- City context tables already present in Octo: `core.street_events` (`935` rows: `401` parks, `268` fair, `111` other, `78` market, `46` street closures, `28` show, `3` popup), `core.events` (`897,104` rows), `raw.noise_311` (`816,221` rows), `raw.crashes` (`85,196` rows), and `core.restrooms` (`1,075` rows).

## Open data and topology licence findings

| Source | What it supplies | Audit outcome |
| --- | --- | --- |
| [Open-Meteo](https://open-meteo.com/) | Free hourly point-in-time historical archive (back to 1940) and live weather by coordinate | Cleared; already matches RIDE benchmark weather pipeline |
| [MTA GTFS-realtime archive](https://groups.google.com/g/mtadeveloperresources/c/aQqS_f9oYSY) & static GTFS | 30-second rail/bus snapshots plus exact stop sequences to derive shared-track corridors | Cleared; replaces proprietary interlocking DBs for Phase 1 shared-corridor bunching |
| [NYC DOT Traffic Speeds](https://data.cityofnewyork.us/Transportation/DOT-Traffic-Speeds/i4gi-tjb9) | Live arterial/bridge speed links via Socrata | Already wired into `conditions.ts`; sparse near surface bus stops (~2.1% coverage at 80 m), so bus ML should pair it with `mta_bus_segment_speeds` and route corridor averages |
| [511NY Developer API](https://511ny.org/developers/help) | Active construction closures, roadwork, incidents, and detours | Cleared for Phase 1 bus detour and road-repair features alongside `core.street_events` |
| OpenStreetMap / [OpenRailwayMap](https://openrailwaymap.org/) | Open switch/track geometry for selected interlockings (DeKalb, Jay St) | ODbL-licensed; usable with attribution where MTA GTFS corridor grouping needs switch refinement |
| [subs.nyc (Subways.io)](https://www.subs.nyc/) | Track interlockings and tower diagrams | **Rejected (proprietary):** copyright notice states *"All rights reserved. Data and diagrams may not be reproduced or redistributed without permission."* Excluded unless explicit written permission is obtained. |

## Open questions remaining

- Whether bus GPS speed estimates improve more from 511NY roadwork closures or neighborhood corridor smoothing across neighboring routes where DOT speed links are absent.
- Defining the explicit cost trade-off table with the owner between missed severe service alerts and extra notice banners.
- Modeling terminal/origin dispatch holdups, where neither our live observer nor mainline benchmarks capture departure holding at layover terminals cleanly.
