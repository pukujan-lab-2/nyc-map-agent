# TASK-NMA-0098 — One Sheet

<!-- continuity:task {"acceptance":["at 390x844, 768x1024 and 1280x800 every card (station, line, follow, trip, lost helper, exits, More layers, line chooser, underground, answer) opens in the phone sheet or the left card, and two never show at once","walking guidance and following keep only a banner at the top; the rest is in the sheet","the top right is one map-style button over Center on my location; the compass shows only when the map is turned; + and - only from 640 px","expectLayout passes in e2e/responsive.spec.ts for the idle map, a station card, the line panel, following a train, walking guidance and More layers"],"depends_on":[],"goal":"Open every panel in one place: the one bottom sheet on phones and one left card with the chat bar at its foot from 640 px, with Apple Maps' stacked map-style and locate pair at the top right.","id":"NMA-0098","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/180","next_action":"open the pull request with auto-merge armed and let CI run the browser suite","owner":"agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Panels opened in about six places on desktop and more on tablet; the owner chose Apple Maps' layout on 2026-11-27 (pull request 2 of 3, after the design rules in #292)."} -->

- Status: active
- Owner: agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127
- Priority: P1
- Depends on: none

## Goal

Open every panel in one place: the one bottom sheet on phones and one left card with the chat bar at its foot from 640 px, with Apple Maps' stacked map-style and locate pair at the top right.

## Why

Panels opened in about six places on desktop and more on tablet; the owner chose Apple Maps' layout on 2026-11-27 (pull request 2 of 3, after the design rules in #292).

## Allowed files

- `src/components/{PullSheet,MapPanel,LayersDrawer,MapViewSwitch,MapChrome}.tsx`, `src/components/task-screens.css`, `src/lib/store/{pullSheet,leftColumn}.ts`
- the layout parts of `src/features/agent/{AgentHome,AgentOverlay,TripPreview}.tsx`, `src/features/agent/lost/LostHelper.tsx`, `src/features/liveview/RouteGuide.tsx`, `src/features/underground/{ExitTask,Underground}.tsx`
- where the panel mounts in `src/features/transit/{LinePanel,FollowSheet,LineChooser,TransitCard}.tsx`
- `index.html` (first-paint chat bar), `docs/PDD.md` (Screen space), the e2e specs that drive these screens, this task file and `checkpoints/CURRENT.md`

## Human outcome

Whatever you open, a station, a line, a train, More layers, it shows in the same place: the bottom sheet on a phone, the left card on a laptop or tablet, with Back to the one before it.

## Scope and boundaries

- In scope: placement of every map panel, the navigation banners, the top-right buttons, zoom.
- Out of scope: the menu row, My day, the person button and `/city-data` (map cleanup), restrooms, the server.
- Dependencies/uncertainty: the map-cleanup pull request also edits `MapChrome.tsx` and `AgentHome.tsx`; whichever lands second rebases.

## Acceptance criteria

- [x] Every card opens in the phone sheet or the left card, one at a time, with Back.
- [x] Walking and following keep a top banner; the rest is in the sheet.
- [x] The top right is Apple's stacked pair; compass only when turned; zoom only from 640 px.
- [x] `expectLayout` cases for the idle map, a station, the line panel, following, walking and More layers.

## Evidence and sources

Link repository state at a revision and cite external factual claims directly. Record commands and results for claims that need verification.

## Reproduction details (only when needed)

Starting revision, material inputs/configuration, runtime, exact command or prompt, observed result, and limitations.

## Related records

- Required leaf owning issue, parent ancestry and dependencies (or explicitly none):
- Primary writer / branch / source issue revision / as-of status:
- Related PR/CI evidence and push receipt (request ID / SHA):

## Checkpoint log

No checkpoints yet.

### 2026-11-28 08:04:23 UTC — agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127

<!-- continuity:checkpoint {"agent":"agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127","blocked":[],"changed":["PullSheet, pullSheet store, AgentHome card, MapChrome, MapPanel, LayersDrawer, RouteGuide, FollowSheet, LineChooser, the other cards' placement, e2e specs"],"completed":["Every map panel opens in one place: the phone's bottom sheet or, from 640 px, one left card with the chat bar at its foot; walking and following keep a top banner; the top right is Apple's map-style and locate pair."],"decisions":["no new decisions"],"evidence":["Unit tests pass (295 files). 20 new layout cases pass at 320x568, 375x667, 390x844, 1280x800 and 768x1024; presenter, recorder and trip-station specs fail on this Mac on main as well."],"evidence_class":"observed","next_action":"Open the pull request with auto-merge armed and let CI run the full browser suite","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0091","timestamp":"2026-11-28T08:04:23Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"00e8d2cda9f7626bb1260698d81ba4c24680a036dfee19b9ec64de77a43e031b","request_id":"b24a7e9127fd4e1e9deeab31d41f299e","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0091"} -->

Completed:
- Every map panel opens in one place: the phone's bottom sheet or, from 640 px, one left card with the chat bar at its foot; walking and following keep a top banner; the top right is Apple's map-style and locate pair.

Evidence:
- Unit tests pass (295 files). 20 new layout cases pass at 320x568, 375x667, 390x844, 1280x800 and 768x1024; presenter, recorder and trip-station specs fail on this Mac on main as well.

Decisions:
- no new decisions

Changed:
- PullSheet, pullSheet store, AgentHome card, MapChrome, MapPanel, LayersDrawer, RouteGuide, FollowSheet, LineChooser, the other cards' placement, e2e specs

Blocked/uncertain:
- none

Next:
- Open the pull request with auto-merge armed and let CI run the full browser suite

### 2026-11-28 13:16:51 UTC — agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127

<!-- continuity:checkpoint {"agent":"agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127","blocked":[],"changed":["none"],"completed":["Fixed the desktop CI failure where an answer's own line covered the answer (the open-under is keyed by the line's tag, not one second), made the J/M/Z chooser test tap only once the camera has stopped, rebased onto main and moved the task to its own number."],"decisions":["no new decisions"],"evidence":["The 8 cases that failed on CI pass at 1280x800 with one worker on Chromium 1223; pullSheet unit tests pass. The skip-notice test at 1280 also fails on #287's CI run, which has none of these changes."],"evidence_class":"observed","next_action":"Let CI rerun on #295 with auto-merge armed; if a line-notices test fails at 1280 again, compare it with main's run","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0098","timestamp":"2026-11-28T13:16:51Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"d457ab54c01f002913b306eeecd8473a52d59418263106e68632c112f8238d66","request_id":"7dd2a55e06ca4fa181d5517805993beb","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0098"} -->

Completed:
- Fixed the desktop CI failure where an answer's own line covered the answer (the open-under is keyed by the line's tag, not one second), made the J/M/Z chooser test tap only once the camera has stopped, rebased onto main and moved the task to its own number.

Evidence:
- The 8 cases that failed on CI pass at 1280x800 with one worker on Chromium 1223; pullSheet unit tests pass. The skip-notice test at 1280 also fails on #287's CI run, which has none of these changes.

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let CI rerun on #295 with auto-merge armed; if a line-notices test fails at 1280 again, compare it with main's run

### 2026-11-28 15:36:18 UTC — agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127

<!-- continuity:checkpoint {"agent":"agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127","blocked":[],"changed":["none"],"completed":["Rebased onto main after map cleanup (#293) and the notice-walk pull requests (#287, #288): kept #293's person button and its removals of the language chip, QR and Record buttons; dropped the deleted menu-row spec; the screen-space spec opens the map style sheet."],"decisions":["no new decisions"],"evidence":["Typecheck and lint clean; 442 unit tests in transit, store, agent and components pass; responsive, screen-space, task-screens, line-chooser, one-sheet and panel-slot specs pass (174 passed, 3 skipped; three desktop cases failed under 3 workers and passed alone)."],"evidence_class":"observed","next_action":"Let CI run on #295 with auto-merge armed","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0098","timestamp":"2026-11-28T15:36:18Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"f045667dc0f96a9da41a1ae1a37af8eee56ec5631c424e0a8c6150b190fc725e","request_id":"0d1c98f18d1c44219f87866bbf9039a9","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0098"} -->

Completed:
- Rebased onto main after map cleanup (#293) and the notice-walk pull requests (#287, #288): kept #293's person button and its removals of the language chip, QR and Record buttons; dropped the deleted menu-row spec; the screen-space spec opens the map style sheet.

Evidence:
- Typecheck and lint clean; 442 unit tests in transit, store, agent and components pass; responsive, screen-space, task-screens, line-chooser, one-sheet and panel-slot specs pass (174 passed, 3 skipped; three desktop cases failed under 3 workers and passed alone).

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let CI run on #295 with auto-merge armed

### 2026-11-28 15:50:49 UTC — agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127

<!-- continuity:checkpoint {"agent":"agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127","blocked":[],"changed":["none"],"completed":["Fixed a race in e2e/one-sheet.spec.ts: the test restroom card is pushed again until it shows, because the test handle can fire before the panel listens."],"decisions":["no new decisions"],"evidence":["one-sheet.spec passes 12 of 12 (3 repeats, 2 workers) on Chromium 1223; the failure was reported by the sheet-machine session on 5037fab2, 2 of 2 with 1 worker."],"evidence_class":"observed","next_action":"Let CI run on #295 with auto-merge armed","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0098","timestamp":"2026-11-28T15:50:49Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"85eb5d190cea2d9cba9e80cfdfe071110cb4ee3d02e8c33aa92419d95eaeedf6","request_id":"903a06f97b6f44289fb3b0afd9cea75e","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0098"} -->

Completed:
- Fixed a race in e2e/one-sheet.spec.ts: the test restroom card is pushed again until it shows, because the test handle can fire before the panel listens.

Evidence:
- one-sheet.spec passes 12 of 12 (3 repeats, 2 workers) on Chromium 1223; the failure was reported by the sheet-machine session on 5037fab2, 2 of 2 with 1 worker.

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let CI run on #295 with auto-merge armed

### 2026-11-28 17:18:38 UTC — agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127

<!-- continuity:checkpoint {"agent":"agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127","blocked":[],"changed":["none"],"completed":["Rebased onto main after restrooms (#294): kept its restroom-pick import in AgentOverlay; restroom cards open through the map panel, so they land in the one sheet."],"decisions":["no new decisions"],"evidence":["Typecheck and lint clean; 731 unit tests pass; responsive, one-sheet, task-screens and screen-space specs pass (178 passed, 3 skipped, 2 workers, muted)."],"evidence_class":"observed","next_action":"Let CI run on #295 with auto-merge armed","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0098","timestamp":"2026-11-28T17:18:38Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"0e9d2b33151015b64b55845fb6626288d09d1c87609c2951f58ce13d4bf9644b","request_id":"137afce207684bf4aef4b2f0e2a5a189","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0098"} -->

Completed:
- Rebased onto main after restrooms (#294): kept its restroom-pick import in AgentOverlay; restroom cards open through the map panel, so they land in the one sheet.

Evidence:
- Typecheck and lint clean; 731 unit tests pass; responsive, one-sheet, task-screens and screen-space specs pass (178 passed, 3 skipped, 2 workers, muted).

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let CI run on #295 with auto-merge armed

### 2026-11-28 17:52:55 UTC — agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127

<!-- continuity:checkpoint {"agent":"agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127","blocked":[],"changed":["none"],"completed":["Rebased onto main after #304, #305 and #307 (#307 keeps a My train tap that comes before the lines list has loaded, the race behind the flaky Lines list test at 1280). The notice diagram chunk now measures 24,747 bytes against its 24.75 kB budget; on the old base it was 26 bytes over, which failed CI's size job."],"decisions":["no new decisions"],"evidence":["Typecheck clean; agent, store and linesControl unit tests pass; local e2e not meaningful at load 22-25 (the preview server dropped connections)."],"evidence_class":"observed","next_action":"Let CI run on #295 with auto-merge armed","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0098","timestamp":"2026-11-28T17:52:55Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"590c246337f74b75ac52c574123c3829869e1380168c8df305aef55756aedc90","request_id":"3600e9c4642e47188df9d7dbfbfc7d2e","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0098"} -->

Completed:
- Rebased onto main after #304, #305 and #307 (#307 keeps a My train tap that comes before the lines list has loaded, the race behind the flaky Lines list test at 1280). The notice diagram chunk now measures 24,747 bytes against its 24.75 kB budget; on the old base it was 26 bytes over, which failed CI's size job.

Evidence:
- Typecheck clean; agent, store and linesControl unit tests pass; local e2e not meaningful at load 22-25 (the preview server dropped connections).

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let CI run on #295 with auto-merge armed

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
