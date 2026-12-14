# Multi-year MTA archives, seasonal baselines, and live service states

This reference document records the open historical transit datasets, the complete service-state matrix, and the live serving fallback design added after Run 2 (`lgbm-20261213T235719Z`) proved multi-leg live accuracy gains across both subway and bus routes. See [`docs/PLAN-transit-learning-loop.md`](../PLAN-transit-learning-loop.md), [`docs/eval/transit-learning/AUDIT_LEDGER.md`](../eval/transit-learning/AUDIT_LEDGER.md), and [`docs/issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md`](../issue-logs/2026-12-11-transit-motion-blend-and-notice-rank.md).

## 1. Verified multi-year and external open sources

| Source | Endpoint / Slug | Verified Structure & Coverage | Role in Pipeline |
| --- | --- | --- | --- |
| **Subwaydata.nyc GTFS-RT daily archives** | `https://subwaydata.nyc/data/subwaydatanyc_YYYY-MM-DD_csv.tar.xz` | Daily ~1.4 MB `.tar.xz` archives containing `trips.csv` (`trip_uid`, `route_id`, `direction_id`, `num_schedule_rewrites`) and `stop_times.csv` (`stop_id` already suffixed with `N`/`S`, `arrival_time`, `departure_time`, `last_observed`, `marked_past`). Verified live availability back 5 years (`2021-12-15` through `2026-12-11`). | 5-year (1,825-day) seasonal segment travel-time distributions (`subwaydata-seasonal.parquet`, streamed and rolled up in 60-day batches so memory and output size stay tiny), wet-vs-dry splits via Open-Meteo pairing, and schedule rewrite rate (`seasonal_med_s`, `seasonal_p80_s`, `seasonal_rewrite_rate`). |
| **Open-Meteo Historical Archive & Forecast** | `archive-api.open-meteo.com/v1/archive` & `api.open-meteo.com/v1/forecast` | Hourly NYC weather (`temperature_2m`, `precipitation`, `rain`, `snowfall`, `wind_speed_10m`, `weather_code` in `America/New_York`). | Labels historical Subwaydata trips and Postgres scored trips as dry vs wet (`rain >= 0.3 mm` or `snow >= 0.05 cm` or `precip >= 0.4 mm` or WMO code `>= 51`) and supplies continuous weather features. |
| **Open NY MTA Bus Route Segment Speeds (2023–2024 & 2025+)** | `58t6-89vi` (`2023-2024`) & `kufs-yh3x` (`2025+`) | Socrata SoQL server-side aggregation verified on `(route_id, month, day_of_week, hour_of_day)` with `bus_trip_count`, `average_travel_time` (minutes -> `avg_leg_s`), and `average_road_speed` (mph -> `speed_mps = mph * 0.44704`). | Multi-year seasonal bus baselines (`mta-bus-segment-speeds-seasonal.parquet`) joined by `(route, month, sched, hour)` -> `seasonal_bus_speed_mps`, `seasonal_bus_leg_s`. |
| **Open NY MTA Subway Delay-Causing Incidents (2020+)** | `g937-7k7c` | Socrata SoQL verified fields: `month`, `division`, `line`, `day_type` (`1` weekday, `2` weekend/holiday), `incidents`. | Monthly line reliability feature (`mta-subway-delays.parquet`) joined by `(route, month, is_weekend)` -> `seasonal_delay_incidents`. |
| **Open NY MTA Elevator & Escalator Asset Inventory** | `94fv-bak7` | Socrata SoQL verified fields: `equipment_code`, `elevator_or_escalator`, `original_installation_date`, `latest_installation_date`, `station_name`, `borough`, `subway_line`, `service_status_code` (excluding sentinel `< 1910` placeholder years). | Supplies `age_years` equipment-age covariate (`mta-elevator-inventory.parquet`) into `lifelines` `CoxPHFitter` repair survival (`ml/transit/elevators.py`). |
| **Open-Meteo 5-Borough Hourly Weather** | `archive-api.open-meteo.com` & `/v1/forecast` (batched 5 borough centroids) | Verified 5-element batched response for Manhattan, Brooklyn, Queens, Bronx, and Staten Island (`nyc-weather-boroughs.parquet` + live 5-min cache). | Distinguishes localized Queens/Brooklyn downpours from dry Manhattan conditions for both offline GBDT training (`features.py`) and live bus/single-borough subway endpoints. |
| **NYC Flood Vulnerability Index** | `mrjc-v9pm` (NYC Open Data) | Verified `2,209` census tracts with `the_geom`, `fshri` (Flood Susceptibility/Risk Index), and `ss_80s` (storm surge risk). Mapped to `subway.json` stations via ray-casting (`nyc-stop-flood-risk.parquet`). | Static `stop_flood_risk` vulnerability covariate (`0–5`) without triggering standalone false alarms. |
| **NYC FloodNet Sensors & Historical Events** | Live `api.floodnet.nyc` (`/api/hazards` cache) + Open Data `aq7i-eu5q` (`3,714` events) / `kb2e-tjy3` (`496` sensors) | Verified ultrasonic street depth readings (`>= 25 mm` active threshold live) and full interval flood event archive (`nyc-floodnet-events.parquet`). | Live flood confirmation per borough (`floodActive`, forces wet adjustment) plus causal `active_floodnet_events` feature. |
| **NYC 311 Street Flooding Reports (5y)** | `erm2-nwe9` (NYC Open Data) | Verified `52,026` street flooding complaints over the trailing 5 years (`descriptor LIKE '%Flood%'`), aggregated by `(borough, event_hour)` in UTC (`nyc-311-flood-events.parquet`). | Causal trailing 3-hour street-flooding signal (`recent_311_floods_3h`) for flood-sensitive corridors. |

## 2. Service-state matrix modeled offline and served live

Live transit travel times vary simultaneously across time of day, schedule regime, weather, active service advisories/reroutes, and calendar seasonality:

| Dimension | Values / Bins | Offline Feature & Backfill Mapping | Live Serving Mapping (`segments.ts`, `busSegments.ts`, `transit-observe.ts`) |
| --- | --- | --- | --- |
| **Schedule regime (`sched`)** | `1` Weekday (non-holiday Mon–Fri), `6` Saturday, `7` Sunday & US/MTA major holidays (actual + observed) | `us_holiday_dates()` in `ml/transit/lake.py` maps Federal/MTA holidays to `sched = 7`, `is_holiday = 1`, `is_rush = 0` | Client & live SQL map NY local day-of-week + upcoming holiday matching into `sched` |
| **Time-of-day band (`band`)** | `0` (`00–04`), `5` (`05–06`), `7` (`07–09` AM rush), `10` (`10–15` midday), `16` (`16–19` PM rush), `20` (`20–23` evening) | Identical `BAND_CASE_SQL` across Subwaydata backfill, `features.py`, and serving SQL | Client & observer send NY `hour` -> SQL band mapping |
| **Prediction lead horizon (`lead_bucket`)** | `0` (`1–3 min`), `1` (`3–6 min`), `2` (`6–10 min`) | `LEAD_BUCKET_SQL` + Bayesian-shrunk per-horizon weights | `blendStops` / `busEstimate` pick bucket by seconds to stop |
| **Live condition state (`condition`)** | `normal`, `wet`, `alert`, `wet_alert` | `condition` column derived from live/archive weather + `notice` boolean; trained as categorical feature + compiled into condition-specific slices | `liveConditions.ts` resolves query args (`weather`, `alert`, `alertRoutes`) or cached feeds into per-route/system `ConditionKey` |
| **Seasonality & network context** | `month` (`1–12`), corridor shared tracks & interlockings (`1,422` segments), 15-min lagged route ratio, NYC street closures (`core.street_events`) | Joined cleanly prior to `train_end_utc` (`assert_temporal_split` enforced) | Fed to GBDT training (`SUBWAY_NUMS` / `BUS_NUMS`) |

## 3. Four-level live fallback hierarchy and latency budget

1. **Exact segment + live condition** (`from_stop != '*'`, `condition = live_condition`, requires `cnt >= 12` offline).
2. **Exact segment + normal** (`from_stop != '*'`, `condition = 'normal'`, requires `cnt >= 8` offline).
3. **Route baseline + live condition** (`from_stop = '*'`, `condition = live_condition`, requires `cnt >= 15` offline).
4. **Route baseline + normal** (`from_stop = '*'`, `condition = 'normal'`).
5. Zero (`0.0 s`) if no row applies.

All lookups execute inside existing server SQL queries (`/api/transit-segments/all`, `/api/transit-segments`, `/api/transit-bus-segments`) using indexed `(version_id, system, route, sched, band, condition)` access with zero additional client JavaScript loaded (`0 B` bundle delta).

## 4. Verified facts vs. open assumptions

- **Verified:** All four Open NY Socrata schemas/aggregations and Subwaydata `.tar.xz` stop IDs (`701S`, `A42N`) match production telemetry keys directly without synthetic cross-walking. Postgres migration `20261214010000_transit_learning_conditions_and_audit.sql` preserves all existing `'normal'` rows on primary-key upgrade.
- **Unverified prior to Run 3 VPS backfill:** Exact holdout MAE delta once all 5 years (1,825 days) of Subwaydata and 2023–2026 Open NY bus speeds populate DuckLake on the VPS; holdout promotion remains strictly gated by `ml/transit/gate.py` without relaxation.
- **Boundary assumption:** Live condition overrides at segment level require `>= 12` historical wet/alert trips and at route level `>= 15`; routes with rare rain/snow exposure fall back automatically to their normal adjustment without extrapolation risk.
