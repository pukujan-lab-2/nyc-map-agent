# Research: train-delay prediction benchmarks, and what transfers to the NYC subway

Written 2026-12-11. Companion to [`docs/PLAN-transit-learning-loop.md`](../PLAN-transit-learning-loop.md) and [`docs/issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md`](../issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md). This file records what was read, what it found, and which parts apply to our network. Nothing here is built; it is assessment material for further study.

## The benchmark we read: RIDE

**Paper:** "RIDE: An Open Dataset and Benchmark for Train Delay Prediction" (arXiv:2606.05070), Elliker et al., on the Belgian national railway network.

**Scale:** 94.5M train events, 3.6M journeys, 35.7M weather records, 2023–2025.

**Task:** from a snapshot of live train positions and their recent history, predict the delay at each train's next 15 scheduled events (~40 minutes ahead).

**Models compared:** a translation baseline (predict the last known delay), a rule-based graph-event propagation model, XGBoost on tabular features, MLP, LSTM, a Transformer, and a graph neural network.

**Results (test MAE, seconds):**

| Model | Overall | 0–5 min ahead | Delay change ≥ 10 min |
| --- | --- | --- | --- |
| Translation (last known delay) | 96.7 | 37.5 | 428 |
| Graph-event (rule-based propagation) | 88.4 | 30.5 | 170 |
| MLP | 77.2 | 25.9 | 236 |
| XGBoost | **76.6** | **24.0** | 265 |
| LSTM | 74.6 | 24.1 | — |
| Transformer | 74.5 | 25.2 | — |
| GNN | **73.6** | 25.8 | — |

## What the paper found, and what it means here

1. **The dumb baseline is hard to beat.** Predicting that a train's delay stays what it is now scored 96.7 s MAE; the best learned model (GNN) scored 73.6 s — a 24% improvement, not a transformation. The paper's own conclusion: *"architectural changes alone do not lead to dramatic gains on this benchmark, and further progress may also depend on better feature design and problem-specific modeling choices."*
   - **For us:** the plan's insistence on scoring the current blend before replacing it is not paranoia. Whatever we build has to beat it honestly or not ship.

2. **Fancier is not better.** XGBoost (76.6) beat the MLP (77.2) and essentially tied the deep models (74.5–74.6) — on tabular features. The deep models only pulled ahead at longer horizons, and even then not by much.
   - **For us:** the mature-OSS constraint already points at tree/tabular models (XGBoost-class, river for the online stream). That is a validated choice, not a compromise.

3. **Everyone is bad at the case that matters most.** The last column — delay *change* of 10+ minutes ("the train was fine, then it wasn't") — is where every model's MAE explodes to 170–1260 seconds. No architecture fixes that, because it is a feature problem: the signal for "this train is about to get much worse" lives in network structure (junctions, shared track, the train ahead), which none of the seven model families was given. The paper's Graph-event model (rule-based propagation with precedence constraints between trains sharing infrastructure) is the only one that closes the gap meaningfully (170 s vs 1050+), and it is the one that *models the physical coupling*.
   - **For us:** this independently validates the plan's two priorities — baseline discipline, and the junction/shared-track feature. Our bunching detector and junction table are the parts worth building first.

4. **Weather from Open-Meteo is established practice.** RIDE used the same source our plan proposes, at a much larger scale.
   - **For us:** the weather feature is not speculative. Whether zone-level granularity matters is a question the residual-error analysis answers after step 3, not before.

## What does not transfer

- **Scope:** RIDE is mainline rail at nationwide scale (94.5M events). We have a fraction of that data, at 15-minute resolution, on one city's network. Their absolute numbers are a ceiling, not a target.
- **Task:** they predict delay at the next 15 scheduled events (~40 minutes ahead). Our leads are 1–10 minutes. Our problem is easier in the short horizon (their 24–37 s MAE at 0–5 minutes suggests as much) and harder in the structure (junctions, shared corridors, terminal holdups).
- **Terminal/origin holdups:** not covered. Our plan's terminal-constant gap stands as written — the paper neither validates nor corrects it, and it now carries its own dedicated gap entry in [`docs/issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md`](../issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md).

## Comparison against our live Octo baseline (audited 2026-12-13)

Before Phase 0 model changes, we measured `912,099` scored predictions with learned segment history (`492,759` subway and `419,340` bus) in `raw.transit_prediction_scores`. Two RIDE findings already show up verbatim in our own numbers:

1. **Short-horizon accuracy vs rare large jumps:** On subway predictions with learned times, MAE is `36.1 s` at 1–3 minutes, `47.9 s` at 3–6 minutes, and `54.3 s` at 6–10 minutes (beating the raw feed across all three buckets, with 58.5%–59.6% win rates). On the `1,484` predictions off by 5 minutes or more, however, MAE spikes to `361.8 s` model (`368.4 s` base) — showing the exact tail failure RIDE warns cannot be fixed without upstream train spacing and shared-track features.
2. **Weather nuance and bus bugs:** Across dry vs rain runs (`317,642` dry+notice at `45.6 s` vs `23,730` rain+notice at `41.0 s`), rain did not degrade subway travel-time accuracy underground. On buses, however, censored 30-second dwell sampling turned a `+24.6 s` baseline signed error into a `+109.6 s` systematic over-prediction across `419,340` legs — reinforcing why automated baseline checks matter before trusting any learned multiplier.

## What we should read next

- The RIDE dataset and benchmark code (public release) for their feature-engineering details — the part about what features actually moved the needle.
- Papers on delay *propagation* rather than delay *prediction*: the graph-event model's structure is the one that closed the stuck-train gap, and our junction/shared-track work is the same problem.
- Anything on terminal and origin-station holdups — currently a gap in our plan and, apparently, in the literature we have read so far.

## Sources

- Elliker, C. et al. "RIDE: An Open Dataset and Benchmark for Train Delay Prediction." arXiv:2606.05070. https://arxiv.org/abs/2606.05070
- Open-Meteo historical weather API: https://open-meteo.com/ (point-in-time archive, no key)
- MTA developer resources: https://api.mta.info/ (GTFS-realtime feeds)
- NYC DOT Traffic Speeds: https://data.cityofnewyork.us/Transportation/DOT-Traffic-Speeds/i4gi-tjb9
- 511NY developer API: https://511ny.org/developers/help
