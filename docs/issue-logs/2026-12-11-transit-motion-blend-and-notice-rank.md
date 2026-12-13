### Summary

The NYC Map Agent app drives train and bus motion blending, line trouble flags, and notice prioritization with fixed constants and headline keywords, even though millions of segment observations and live prediction scores already sit in Octo. Auditing live Octo data on 13 December 2026 also surfaced two immediate operational bugs: a 30-second Postgres statement timeout that halted bus sampling and scoring after 1 December, and a 30-second GPS dwell censoring bias that caused bus arrivals to over-predict by 109.6 seconds on average. Phase 0 fixes both bugs, backs up all historical data losslessly into Octo DuckLake, and commits the roadmap strictly to mature libraries (`river`, `ruptures`, `lifelines`).

### Identity and Lineage

Initial local observation record, 11 December 2026; updated 13 December 2026 with live Octo measurements and Phase 0 bug-fix provenance on branch `fix/transit-phase0-foundation` off `origin/main` (`b1a41122`). Local draft only; not submitted to GitHub.

### Acceptance Criteria

Every change to train or bus estimation, trouble detection, or notice ranking ships behind verification only after `server/features/transit/score.ts` beats the verified Phase 0 baseline on unseen holdout dates (36.1 s / 47.9 s / 54.3 s subway MAE across 1–3, 3–6, and 6–10 minute leads; elimination of the +109.6 s bus over-prediction bias) and satisfies all state-machine safety invariants in `docs/specs/transit_learning_loop.qnt`.

### Boundaries and Next Action

Phase 0 code fixes (`scripts/transit-observe.ts`, `db/migrations/20261213120000_transit_hourly_21d_window.sql`, and bus dwell fixes in `busObserve.ts`, `busSegments.ts`, `busEstimate.ts`, `score.ts`), lossless DuckLake archives, and Quint checks are complete locally without disturbing the main checkout's 3D station work. Next action: review and deploy `fix/transit-phase0-foundation` to the VPS so 15-minute bus sampling and live prediction scoring resume, then start Phase 1 shared-corridor extraction from MTA GTFS schedules.

### Symptoms

1. **Fixed blend weights.** `blendStops` in `src/features/transit/history.ts` weights the live arrival feed from 0.9 now down to 0.4 at twenty minutes out by lead time alone, ignoring sample count (`n`) and spread (`p80`) returned by `/api/transit-segments`.
2. **Collected spread unused.** `server/features/transit/segments.ts` serves `median`, `p80`, and sample counts, and `src/features/transit/health/summary.ts` marks thin segments below five samples, yet no estimator or ranker uses spread.
3. **Trouble by keyword.** `src/features/transit/noticeRank.ts` classifies service trouble from headline phrases (`no trains between`, `suspended`), missing slow creeping degradations when feeds lag without a headline alert.
4. **Hand-set thresholds.** Fixed 1–5 notice ranks and fixed 30 s / 50 s / 60 s station dwell defaults sit in `noticeRank.ts` and `dwell.ts` with no explicit cost matrix balancing false alarms vs missed disruptions.
5. **Drawn trains can overlap.** `src/features/transit/model.ts` places trips independently with no shared-track headway precedence, allowing two held trains on the same corridor to render overlapping.
6. **Retention clocks delete raw history.** `scripts/transit-observe.ts` trims `raw.transit_segment_obs` at 60 days and `raw.transit_prediction_scores` at 21 days. *(Addressed in Phase 0: 985,136 prediction scores, 5,300,220 bus samples, and 6,674,460 subway obs are now archived losslessly into Octo DuckLake via `datasets.register`.)*
7. **Dec 1 scoring and bus blackout from 30 s statement timeout.** Starting `2026-12-01T20:42Z`, `nyc-transit-observe.service` failed every 15 minutes with Postgres error `57014` (`canceling statement due to statement timeout`) when `REFRESH MATERIALIZED VIEW CONCURRENTLY marts.transit_segment_hourly` scanned ~6.67M rows over 60 days — aborting the script before `writeBus`, `writeScores`, or `importBusSpeeds` could run.
8. **Bus predictions systematically 109.6 seconds too slow.** Across `419,340` scored bus predictions (`raw.transit_prediction_scores`), learned bus MAE was `72.1 s` / `145.7 s` / `260.6 s` vs baseline `41.5 s` / `73.3 s` / `113.7 s` (`+109.6 s` average signed error). `BusObserver` recorded `kind = 'dwell'` only when consecutive 30-second GPS polls stayed within 10 m, censoring quick stops and skewing `dwell` median to `53.0 s` against a `65.0 s` departure-to-departure `travel` median.

### Hypotheses (unverified)

H1, unverified. Feeding per-segment reliability parameters (`river` online quantile estimates using sample count, spread, weather, and schedule band) into `history.ts` lowers 1–10 minute prediction error compared to today's fixed `liveWeight` schedule. Would confirm if held-out scorer replay beats `36.1 s` / `47.9 s` / `54.3 s` MAE. Would refute if error rises or ties.

H2, unverified. Running mature changepoint detection (`ruptures`) on observed segment distributions and combining it with MTA GTFS shared-track corridor bunching catches silent degradation earlier than headline keywords (`noticeRank.ts`) while keeping clean weeks quiet. Would confirm if historical replay flags known slow corridors before the MTA alert posts.

H3, unverified. Writing an explicit false-banner vs missed-outage cost table with the owner shifts notice thresholds and ranks measurably toward severity stability.

H4, unverified. Removing censored `kind = 'dwell'` emission from 30-second BusTime GPS polls and capping stop dwell against total leg travel restores bus MAE below the unlearned `41.5 s` / `73.3 s` / `113.7 s` baseline once live scoring resumes.

### Counter-signal

Subway segment medians already improve meaningfully on the raw MTA feed across all three short-to-medium horizons (`58.5%`–`59.6%` win rates across `492,759` predictions, lowering MAE by `1.2 s`–`2.2 s`). The failures concentrated in uncapped bus dwell censoring and tail disruptions (`1,484` subway errors >= 5 minutes averaging `361.8 s` model / `368.4 s` base).

### Honest Caveat

Unit tests and Octo SQL audits verify the root causes of the Dec 1 timeout, the `+109.6 s` bus dwell bias, the `20.7 s` 21-day view refresh timing, and the DuckLake archive counts (`985,136`, `5,300,220`, `6,674,460`), while post-fix live production scoring accuracy (`H4`) and `river` / `ruptures` / `lifelines` gains (`H1`–`H2`) remain unmeasured until deployed on the VPS and tested on holdout weeks.

### Problems vs Gaps

Problems evidenced in live data and code: symptoms 1–8 above (especially the verified Dec 1 30 s timeout crash, the `+109.6 s` bus dwell censoring error, and unused `p80`/`n` statistics).

Gaps separated as unbuilt missing capabilities:
- **Terminal and origin holdups (explicit gap):** Layover holding at terminals and dispatching delays at origin stations are not modeled by either mainline rail benchmarks (`RIDE`) or our live segment observer, which treats origin departures separately and leaves terminal hold behavior unmodeled beyond static dwell constants.
- **Shared-track corridors and interlockings:** No table currently links shared trunk lines (Queens Blvd E/F/M/R, 8th Ave A/C) or switches (DeKalb Junction, Jay St–MetroTech). Because `subs.nyc` is proprietary ("All rights reserved"), this must be built from MTA GTFS schedules plus open OpenRailwayMap/OSM geometry.
- **Sparse arterial traffic coverage for buses:** Live DOT highway speed links sit within 80 m of only ~2.1% (`9,615 / 455,536`) of scored bus stops, so Phase 1–4 bus models must integrate `raw.mta_bus_segment_speeds` (`190,276` rows across 349 routes), `core.street_events`, and 511NY road closures.
- **Owner cost table:** No written cost weights exist yet for missed suspensions vs noisy banners.

### Issue Type

operational

### Lifecycle Status

open

### Filer Origin (who initiated this filing)

human-via-agent

### Filing Authorization Evidence

claimed

### Session, Authorization Evidence, and Instruction Reference

The owner instructed the previous session on 11 December 2026 to write the issue log and research, and instructed this session on 13 December 2026 to audit live Octo data, archive to DuckLake, verify with Quint, update the planning/research docs, and execute Phase 0 fixes in an isolated worktree. Local draft only; no GitHub issue filed.

### Content Author Account or Runtime Identity

Antigravity planning + execution sessions in `/Users/pujanbajracharya/development/nyc-map-agent` and isolated worktree `fix/transit-phase0-foundation`.

### Directing Human GitHub Account ID

Unknown

### Destination Repository

pukujan-lab-2/nyc-map-agent

### Ontology Versions Used

OIO issue-log ontology 1.1.0, extended by project ontology 1.0.0 (project id pukujan-nyc-map-agent)

### Project Priority Path

Unassigned

### Project Priority Concept ID

Unassigned

### Affected App, Adopter, Users, or Systems

The NYC Map Agent app's live subway and bus motion layers, trouble state detector, prediction scorer (`nyc-transit-observe.service`), and tracker health reporting.

### Observed Consequence and Workaround

Between 1 December and 13 December 2026, bus segment learning and prediction scoring produced zero new rows while failing silently in `journalctl` (`statement timeout`), and previously learned bus predictions ran +109.6 s slower than reality due to censored GPS dwell values. Restoring live scoring after Phase 0 fixes requires deploying branch `fix/transit-phase0-foundation` to the VPS.

### Evidence Confidence

confirmed

### Impact if Unresolved

high

### Likelihood

observed

### Exposure

production

### Exposure Duration

Bus dwell censoring active since `BusObserver` deployment (`2026-10-22`); observer crash active continuously since `2026-12-01T20:42:45Z`.

### Recoverability

manual

### Recovery Evidence

All 985,136 prediction scores, 5,300,220 bus samples, and 6,674,460 subway observations are archived in Octo DuckLake; applying the 21-day migration reduced `marts.transit_segment_hourly` refresh time to `20.7 s`, and deploying `scripts/transit-observe.ts` + bus dwell fixes restores isolated bus learning and scoring.

### Risk if the Observation Remains Unresolved

Live bus ETAs remain absent or inflated by over a minute per leg, prediction scoring remains blind in production, and future Postgres retention sweeps past 21 days would lose unarchived history without DuckLake sync.

### Risk Introduced by a Proposed Change

Narrowing `marts.transit_segment_hourly` to 21 days keeps three full weekly cycles hot in Postgres while relying on DuckLake for multi-month ML; capping dwell at 40% of known leg travel assumes stop dwell is included within departure-to-departure bus travel time (confirmed in `busObserve.ts`).

### Product or Release Relevance

affects

### Named Product Outcome and Cost of Delay

Reliable arrival motion and live prediction scoring across both subway and bus routes without silent multi-week telemetry blackouts.

### Cost of Delay

high

### Smallest Useful Product Slice

Deploy Phase 0 (`fix/transit-phase0-foundation`: DuckLake archive complete, 21-day summary view, error-isolated observer, and `kind = 'travel'` bus filter + `effectiveDwell` guard) and verify resumed `raw.transit_prediction_scores` accuracy over the next 24 hours.

### Provenance and Context

On 11 December 2026 the owner set a standing constraint to use mature, purpose-built libraries (`river`, `lifelines`, `ruptures`, `Open-Meteo`, DuckLake) with no custom detectors or math. On 13 December 2026 an end-to-end audit of Octo Postgres (`ce74d86f`), `journalctl`, and `origin/main` code established the Dec 1 `57014` timeout root cause, quantified the exact baseline accuracy numbers across 912,099 learned predictions, confirmed `subs.nyc` is proprietary, verified Octo lacks TimescaleDB, and completed full DuckLake archival before any Postgres schema changes.

### Reproducibility Steps and Evidence

1. Query `raw.transit_prediction_scores` (`learned_n IS NOT NULL`) in Octo workspace `ce74d86f` to reproduce the exact subway (`492,759`) and bus (`419,340`) MAE and signed error (`+109.6 s`) numbers.
2. Inspect `journalctl -u nyc-transit-observe.service` on `ssh vps` to confirm Postgres error `57014` at `REFRESH MATERIALIZED VIEW CONCURRENTLY marts.transit_segment_hourly`.
3. Read `server/features/transit/busObserve.ts`, `server/features/transit/busSegments.ts`, `src/features/transit/busEstimate.ts`, and `server/features/transit/score.ts` for the 30-second dwell censoring and `effectiveDwell` fix.
4. Run `npx @informalsystems/quint run --max-samples=2000 --max-steps=30 --invariant=allInvariants docs/specs/transit_learning_loop.qnt` to verify the cross-service archival and promotion invariants.

### Issue Relations

related: docs/PLAN-transit-learning-loop.md
related: docs/research/2026-12-11-mature-oss-and-open-data.md
related: docs/research/2026-12-11-ride-benchmark-and-transfers.md

### Citations and References

- Elliker, C. et al. "RIDE: An Open Dataset and Benchmark for Train Delay Prediction." arXiv:2606.05070.
- `river` (https://github.com/online-ml/river), `ruptures` (https://github.com/deepmind/ruptures), `lifelines` (https://github.com/CamDavidsonPilon/lifelines), `Quint` (https://github.com/informalsystems/quint).
- Open-Meteo (https://open-meteo.com/), MTA GTFS/GTFS-realtime (https://api.mta.info/), NYC DOT Traffic Speeds, 511NY Developer API, OpenRailwayMap (excluded proprietary `subs.nyc`).

### Non-Binding Proposed Next Actions

1. Deploy `fix/transit-phase0-foundation` to `ssh vps` and confirm `nyc-transit-observe.service` logs resumed `raw.transit_bus_segment_samples` and `raw.transit_prediction_scores` rows with reduced bus MAE.
2. Build Phase 1 shared-track corridor tables from MTA GTFS `stop_times` alongside Open-Meteo historical weather and 511NY closure joins in DuckLake.
3. Implement Phase 3 `river` online quantile regressors and `ruptures` disruption detection evaluated strictly via the Phase 5 shadow gate.
