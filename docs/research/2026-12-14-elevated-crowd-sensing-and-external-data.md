# Crowdsourced elevated sensing and external transit data

How close does our live transit setup get to the official MTA app, why commercial crowd GPS stops short for underground riders, and how an opt-in rider signal on elevated tracks could measure platform holds directly.

See [`docs/research/2026-12-13-mta-multiyear-archives-and-service-states.md`](2026-12-13-mta-multiyear-archives-and-service-states.md) and [`docs/PLAN-transit-learning-loop.md`](../PLAN-transit-learning-loop.md) for the live learning pipeline already running on [nyc.design-bakery.com](https://nyc.design-bakery.com).

## 1. Parity with the official MTA app

We consume the exact same public real-time GTFS feeds that power the official MTA app: subway arrivals and train positions across all 8 feeds (`gtfs` through `gtfs-si`), MTA Bus Time SIRI/GTFS-RT vehicle positions (~30 s polls), official Mercury service alerts, and live elevator outages (`nyct_ene.json`).

Where the two diverge is what happens after the feed arrives. The MTA app mostly displays its raw countdown clock as-is. Our pipeline blends that live feed against learned segment travel times trained across 5 years of Subwaydata archives (`1,825` days), 2023–2026 Open NY bus speeds, 5-borough Open-Meteo rainfall/snowfall, live FloodNet street sensors, 158 transfer interlockings, origin-terminal hold ratios, and preceding-bus spacing (`lgbm-20261214T051557Z`). That cuts unseen 1–3 minute error below the raw MTA clock (`32.36 s` vs `35.01 s` subway MAE; `+0.3 s` bias vs `+4.21 s`).

Two gaps remain against MTA internal operations: dispatchers may see a crew hold a minute or two before it hits the public feed, and on legacy signal blocks without CBTC (anything outside modern links like the 7, L, and Queens Blvd), MTA itself estimates train location between track circuits.

## 2. Why third-party crowd GPS does not cover subway holds

- **Google Maps, Apple Maps, Transit App:** Each infers train progress from its own users' devices (for example Transit App's GO mode), and none opens or licenses that raw rider stream externally.
- **Commercial road traffic feeds (TomTom, Mapbox Traffic, HERE):** Strong candidates if we ever buy a commercial key for surface buses on avenues and side streets outside NYC DOT's highway/bridge links, **but they explicitly strip transit riders out** and ignore subterranean/elevated rail.
- **Location brokers (Replica, StreetLight, Placer.ai) and Waze:** Brokers deliver delayed historical OD matrices aimed at planning studies rather than live operations; Waze shares live crowd alerts only with municipal DOT partners.

## 3. Opt-in rider sensing design for elevated stations (future proposal)

Because no public or paid API exposes live subway rider locations, higher-precision platform hold timing above ground would come from **opt-in anonymous sensing** from riders using this app — without breaking our phone-first privacy boundary (`docs/PRIVACY.md` / `docs/DESIGN_RULES.md`).

### Detecting train boarding vs. street traffic underneath

On elevated viaducts (such as the 7, J/Z, and elevated B/D/F/M/N/Q/W segments), surface traffic moves directly below the tracks. A client detector combines three signals already on phones:

1. **Barometric elevation:** Elevated platforms sit roughly 8–18 m above street grade; a climb onto the viaduct platform separates riders from cars and buses below (`native/sensors`).
2. **Inter-station stop rhythm:** Sustained 50–70 km/h runs paired with deceleration only inside known elevated station polygons, ignoring street traffic lights between blocks.
3. **Motion profile:** Smooth linear rail acceleration and rail hum rather than walking cadence or tight street turns.

### Filtering underground drift and noisy fixes

1. **Discard wide fixes:** Drop any GPS fix with horizontal accuracy worse than 35–40 m, and suppress cross-block steel-viaduct multipath jumps unless two consecutive readings confirm movement.
2. **Pause cleanly in tunnels:** Whenever barometric pressure rises sharply at a tunnel portal or GPS accuracy collapses past threshold, pause location hold emission immediately so stale underground pins cannot fake station delays.
3. **Separate getting off from a held train:** A platform timer starts when speed stays near zero inside an elevated station box; walking steps or descending pressure cancels the timer so deboarding riders never look like held trains.

### Consensus before notifying other riders

An individual bench-waiting rider should never alert an entire line. Require **either two independent rider devices** reporting the same station hold **or one device plus a slipping MTA next-stop ETA** (`>= 30 s` slip), emitting only a stripped observation (route, direction, elevated station ID, hold duration) with zero user identifiers or trip history uploaded.

## 4. Visual cues on the live map

Today (`feat/transit-map-caution-cues`), live map caution markings remain grounded strictly in official feeds (`src/lib/transit/holds.ts` and `src/features/transit/TransitLayer.tsx`):
- At city/neighborhood zooms (`< 14.5`), overdue origin-terminal trains (`>= 180 s` past planned departure) and bunched buses (`8–220 m` apart on the same route and direction) show only the compact amber `"!"` badge on their icon.
- At street zoom (`>= 14.5`), that badge is paired with honest hedged text — `"May be held"` or `"May be delayed"` — while confirmed mid-line holds continue showing `"Held X min"`.
