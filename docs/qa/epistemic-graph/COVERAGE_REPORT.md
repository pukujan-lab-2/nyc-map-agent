# Epistemic QA Coverage Report

*Updated 2027-01-01 from `docs/qa/epistemic-graph/graph.json` (59 nodes, 50 links).*

## Confidence Summary

| Confidence level | Nodes |
| --- | ---: |
| Verified (all) | 3 |
| Verified (sample) | 39 |
| Partially verified | 15 |
| Unverified | 2 |

## Latest 1,200-Trip Stress Simulation

Run `2027-01-01T21:51:59.668Z` (seed `20270101`): **1152/1200 passed (96%)** across **392** station hubs.

| Category | Passed | Total | Avg distance | Max distance |
| --- | ---: | ---: | ---: | ---: |
| direct_entrance_to_platform | 379 | 400 | 86 m | 450 m |
| subway_to_subway_transfer | 285 | 300 | 90 m | 608 m |
| notices_and_elevator_outages | 242 | 250 | 13 m | 328 m |
| subway_to_bus_handoff | 246 | 250 | 131 m | 326 m |

Sample failures:
- `direct_entrance_to_platform`: church-av (5 S, stepFree=true): no route
- `direct_entrance_to_platform`: 50-st-ace (C N, stepFree=true): no route
- `direct_entrance_to_platform`: ozone-park-lefferts-blvd (A S, stepFree=true): no route
- `direct_entrance_to_platform`: court-sq-g (7 S, stepFree=true): no route
- `direct_entrance_to_platform`: fulton-st: wait calculation failed
- `direct_entrance_to_platform`: ozone-park-lefferts-blvd (A S, stepFree=true): no route
- `direct_entrance_to_platform`: 231-st (1 S, stepFree=true): no route
- `direct_entrance_to_platform`: 42-st-bryant-pk: wait calculation failed
- `direct_entrance_to_platform`: court-sq-23-st (7 S, stepFree=true): no route
- `direct_entrance_to_platform`: 3-av-149-st (2 S, stepFree=true): no route
- `subway_to_subway_transfer`: court-sq (E->F, stepFree=true): no transfer path
- `subway_to_subway_transfer`: church-av (5->2, stepFree=true): no transfer path
- `subway_to_subway_transfer`: court-sq-g (F->E, stepFree=true): no transfer path
- `subway_to_subway_transfer`: chambers-st-wtc (C->E, stepFree=true): no transfer path
- `subway_to_subway_transfer`: court-st-borough-hall (5->4, stepFree=true): no transfer path
- `subway_to_subway_transfer`: 168-st-washington-hts (1->C, stepFree=true): no transfer path
- `subway_to_subway_transfer`: 86-st-456 (6X->5, stepFree=true): no transfer path
- `subway_to_subway_transfer`: court-sq-g (E->F, stepFree=true): no transfer path
- `subway_to_subway_transfer`: marcy-av (M->J, stepFree=true): no transfer path
- `subway_to_subway_transfer`: canal-st (4->Z, stepFree=true): no transfer path
- `notices_and_elevator_outages`: 86-st-456: outage EL273 blocked without blockedByOutage flag
- `notices_and_elevator_outages`: court-sq-g: outage EL447 blocked without blockedByOutage flag
- `notices_and_elevator_outages`: 86-st-456: outage EL273 blocked without blockedByOutage flag
- `notices_and_elevator_outages`: 14-st-6-av: skip notice missed for L (14 St / 6 Av)
- `notices_and_elevator_outages`: 86-st-456: outage EL273 blocked without blockedByOutage flag
- `notices_and_elevator_outages`: chambers-st-wtc: outage EL728X blocked without blockedByOutage flag
- `notices_and_elevator_outages`: 77-st-r: skip notice missed for R (77 St)
- `notices_and_elevator_outages`: 168-st-washington-hts: outage EL114 blocked without blockedByOutage flag
- `subway_to_bus_handoff`: jay-st-metrotech (exit, stepFree=true): no exit/entry door
- `subway_to_bus_handoff`: mets-willets-point (board, stepFree=true): no exit/entry door
- `subway_to_bus_handoff`: 168-st (board, stepFree=true): no exit/entry door
- `subway_to_bus_handoff`: 14-st-6-av (board, stepFree=true): no exit/entry door

## Expectations by Area

| Area | Expectation | Confidence | Evidence |
| --- | --- | --- | --- |
| street-view | Real sidewalks and crosswalks before entering a station | Partially verified | docs/DESIGN_RULES.md (3D station walks) & owner review 2026-12-26 |
| station-3d | Street buildings disappear inside the 3D station cutaway | Verified (sample) | docs/DESIGN_RULES.md & owner review at 46 St 2026-12-26 |
| station-3d | Rider pin stays visible under upper decks and viaducts | Verified (sample) | docs/DESIGN_RULES.md & owner review at Jackson Heights 2026-12-25 |
| station-3d | Clear animated up/down callout on stairs and elevators | Verified (sample) | docs/DESIGN_RULES.md & owner review 2026-12-25 |
| mobile-layout | Static 3D depth stack replaces cryptic floor codes | Verified (sample) | docs/DESIGN_RULES.md & owner review 2026-12-25 |
| mobile-layout | Compact phone bottom bar with persistent line and step-free badge | Verified (sample) | docs/DESIGN_RULES.md & owner review 2026-12-26 |
| station-3d | Every station hub routes entrance-to-platform and step-free | Verified (all) | scripts/audit-schematics.ts & checkpoints/CURRENT.md |
| transfers | Subway-to-subway transfers connect platforms seamlessly | Partially verified | 285/300 (95.0%) passed in 1,200-trip sim; 15 step-free transfer gaps flagged (e.g. court-sq E->F, church-av 5->2, chambers-st-wtc C->E). |
| notices-and-outages | Live MTA notices and outages steer the walk automatically | Partially verified | 242/250 (96.8%) passed in 1,200-trip sim; caught blockedByOutage flag gaps on partially-accessible hubs (86-st-456, court-sq-g) and a skip-notice name mismatch at 14-st-6-av. |
| notices-and-outages | Live wait time reflects total walk distance and missed trains | Verified (sample) | src/features/transit/stationWalk/liveWalkContext.ts |
| subway-to-bus | Subway-to-bus transfers pick the best open exit toward the bus stop | Partially verified | 246/250 (98.4%, avg 131 m, max 326 m) passed in 1,200-trip sim; 4 step-free exit/entry gaps flagged (jay-st-metrotech, mets-willets-point, 168-st, 14-st-6-av). |
| location-and-agent | Airport trips target terminal curbs instead of runways | Verified (sample) | checkpoints/CURRENT.md (PR #449 & airport 3D branch) |
| subway-to-bus | Outdoor trip previews keep You and arriving bus visible | Verified (sample) | owner review 2026-12-26 (LaGuardia preview) |
| location-and-agent | Already-allowed browser location auto-syncs and resumes chat trips | Verified (sample) | checkpoints/CURRENT.md (PR #448) |
| basemap | Map opens on clean calm style without raw pink-highway flash | Partially verified | owner screenshot 2027-01-01 (fix in PR #450 awaiting merge) |
| street-view | iPhone Street View stays usable (>= 24 FPS) and quiet at idle | Verified (sample) | Apple WebKit real-tile benchmark 2027-01-01 (PR #453) |
| street-view | Street View edges, crosswalks, and radar mini-map look sharp | Verified (sample) | Apple WebKit screenshots 2027-01-01 |
| mobile-layout | Zero redundant Switch entrance or Tap for 3D prompts | Verified (sample) | docs/DESIGN_RULES.md & owner review 2026-12-25 |
| mobile-layout | Unverified restroom hours show clear amber warnings | Verified (sample) | checkpoints/CURRENT.md |
| mobile-layout | No clipped labels, overlaps, or off-screen tap targets | Partially verified | AGENTS.md & e2e/layout.ts |

## Open Blind Spots (Partially Verified or Unverified)

- **street-view** — Real sidewalks and crosswalks before entering a station (Partially verified): Outdoor approaches follow mapped sidewalks and crosswalks from the rider's location to the station door instead of cutting straight across buildings.
- **transfers** — Subway-to-subway transfers connect platforms seamlessly (Partially verified): Multi-line transfer hubs route platform-to-platform cleanly in both standard and step-free modes without routing through broken or stair-only paths.
- **notices-and-outages** — Live MTA notices and outages steer the walk automatically (Partially verified): Platform-change notices reroute to the alternate platform, skipped-stop warnings appear clearly, and elevator outages shift step-free walks to working backup doors.
- **subway-to-bus** — Subway-to-bus transfers pick the best open exit toward the bus stop (Partially verified): Exiting a subway platform toward a bus stop selects the nearest open street exit (step-free when required) with sane walking distance and visible bus badge.
- **basemap** — Map opens on clean calm style without raw pink-highway flash (Partially verified): Loading the app never flashes raw bright-pink highways or dark unstyled tiles before switching to the light or dark basemap.
- **mobile-layout** — No clipped labels, overlaps, or off-screen tap targets (Partially verified): Every screen keeps tap targets >= 24 px, zero horizontal scroll, zero panel collisions, and unobstructed map focus at 320, 375, 390, and 1280 px widths.
- **street-view** — Outdoor approach draws straight line slicing through buildings (Partially verified): Direct approaches drew a crow-flies line across city blocks instead of following mapped sidewalks and crosswalks.
- **basemap** — Raw pink-highway basemap flashes during app startup (Partially verified): Unstyled intermediate map layer with bright pink highways showed briefly before switching to the final theme.
- **notices-and-outages** — Step-free route pins an entrance whose elevator is out of service (Partially verified): Outdoor and indoor legs must switch together to a working backup elevator door when the primary elevator is offline.
- **notices-and-outages** — Night/weekend platform change sends rider to wrong track (Partially verified): Structured MTA platform-change notices must redirect the 3D walk to the alternate platform direction instead of an empty track.
- **subway-to-bus** — Subway-to-bus handoff exits on the wrong corner or broken elevator (Unverified): Platform exit routing toward a bus stop must pick the closest open step-free exit to that bus stop rather than an arbitrary entrance.
