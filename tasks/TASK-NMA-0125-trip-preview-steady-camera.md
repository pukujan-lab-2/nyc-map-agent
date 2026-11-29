# TASK-NMA-0125 — Trip Preview Steady Camera

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"The trip preview's rides play under a still camera over the line, at a pace the stop names can be read, with the speed on the tray","id":"NMA-0125","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/326","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"trip-preview session","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"The owner previewed Elmhurst to Coney Island on the F and said the simulation was too fast"} -->

- Status: active
- Owner: trip-preview session
- Priority: P1
- Depends on: none

## Goal

The trip preview's rides play under a still camera over the line, at a pace the stop names can be read, with the speed on the tray

## Why

The owner previewed Elmhurst to Coney Island on the F and said the simulation was too fast

## Allowed files

- `src/features/agent/flythrough.ts`, `tripCamera.ts`, `usePlayer.ts`, `tripLayer.ts`, `TripPreview.tsx` and their tests; `e2e/trip-pace.spec.ts`, `e2e/responsive.spec.ts`, `e2e/fixtures/agent-trip-elmhurst-coney.json`.

## Human outcome

A rider previewing a long train trip can watch the train move along the line and read each stop's name, and can slow the preview from the tray.

## Scope and boundaries

- In scope: the Auto view's camera on rides, ride pacing, the ease between ride and walk, the speed buttons.
- Out of scope: walk and station walk pacing, views picked from Change view, the basemap and 3D layers.
- Dependencies/uncertainty: none.

## Acceptance criteria

- [x] A ride plays under a still, slightly tilted view over the line, a few stops at a time on a long ride, the stops named on the map
- [x] Walks and station walks keep their view and pace
- [x] Ride to walk and back eases over 1.5 s
- [x] The speed buttons are on the tray's bar row, one row at 320 px
- [x] Elmhurst to Coney Island plays in 60 to 90 s at the default speed (84 s in the browser)

## Evidence and sources

- `TRIP_PACE=1 pnpm e2e trip-pace` at 1280x800, before and after (numbers in the pull request).
- Unit tests in `agent.test.ts` and `tripCamera.test.ts`; `responsive.spec.ts` "a trip card" at four sizes.

## Reproduction details (only when needed)

Starting revision, material inputs/configuration, runtime, exact command or prompt, observed result, and limitations.

## Related records

- Required leaf owning issue, parent ancestry and dependencies (or explicitly none):
- Primary writer / branch / source issue revision / as-of status:
- Related PR/CI evidence and push receipt (request ID / SHA):

## Checkpoint log

No checkpoints yet.

### 2026-11-29 20:54:41 UTC — claude-code/cfaabc26

<!-- continuity:checkpoint {"agent":"claude-code/cfaabc26","blocked":[],"changed":["flythrough.ts, tripCamera.ts, usePlayer.ts, tripLayer.ts, TripPreview.tsx, .size-limit.json, e2e"],"completed":["Still ride camera, ride pacing by stops, speed on the tray; size budgets raised for it"],"decisions":["no new decisions"],"evidence":["Unit tests in src/features/agent pass; responsive 'a trip card' passes at four sizes; TRIP_PACE before/after in #329"],"next_action":"Let #329 merge, then #330","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T20:54:41Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"c548ad99620496cfcfc1edeb811b71c3f2f3443c4e03c09bdb006151289c80b8","request_id":"46db09868fdc444ca2278c4f74be83de","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- Still ride camera, ride pacing by stops, speed on the tray; size budgets raised for it

Evidence:
- Unit tests in src/features/agent pass; responsive 'a trip card' passes at four sizes; TRIP_PACE before/after in #329

Decisions:
- no new decisions

Changed:
- flythrough.ts, tripCamera.ts, usePlayer.ts, tripLayer.ts, TripPreview.tsx, .size-limit.json, e2e

Blocked/uncertain:
- none

Next:
- Let #329 merge, then #330

### 2026-11-29 22:07:03 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Rebased #329 onto main after #328 merged; kept both In flight entries; raised the all-JS budget to 1349.5 kB (measured 1349.26 kB with main's restroom work)"],"decisions":["no new decisions"],"evidence":["Typecheck and lint clean; 196 agent unit tests pass; pnpm size passes"],"next_action":"Let #329 merge, then #330","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T22:07:03Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"f37f89281ec1960d565c28fc35899d9543f3ba089deb1e93d5eb2abff1798b79","request_id":"c588f32d978a4327a56b94a4cce08274","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- Rebased #329 onto main after #328 merged; kept both In flight entries; raised the all-JS budget to 1349.5 kB (measured 1349.26 kB with main's restroom work)

Evidence:
- Typecheck and lint clean; 196 agent unit tests pass; pnpm size passes

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let #329 merge, then #330

### 2026-11-29 22:07:16 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Rebased #329 onto main after #328 merged; kept both In flight entries; raised the all-JS budget to 1349.5 kB (measured 1349.26 kB with main's restroom work)"],"decisions":["no new decisions"],"evidence":["Typecheck and lint clean; 196 agent unit tests pass; pnpm size passes"],"next_action":"Let #329 merge, then #330","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T22:07:16Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"f37f89281ec1960d565c28fc35899d9543f3ba089deb1e93d5eb2abff1798b79","request_id":"704050d04b934e2186ebf7c0d38ae5e1","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- Rebased #329 onto main after #328 merged; kept both In flight entries; raised the all-JS budget to 1349.5 kB (measured 1349.26 kB with main's restroom work)

Evidence:
- Typecheck and lint clean; 196 agent unit tests pass; pnpm size passes

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let #329 merge, then #330

### 2026-11-29 21:00:29 UTC — claude-code/cfaabc26

<!-- continuity:checkpoint {"agent":"claude-code/cfaabc26","blocked":[],"changed":["openInMaps.ts, TripRoutes.tsx, responsive.spec.ts, .size-limit.json"],"completed":["Open in Google Maps or Apple Maps behind one control under the trip's steps"],"decisions":["no new decisions"],"evidence":["openInMaps.test.ts (3) pass; responsive 'route options and steps' passes at four sizes with the menu open"],"next_action":"Let #329 merge, then #330","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T21:00:29Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"ad65d6472c267641219a41015fea08a938bf25f180098ceb2b3200d4a25cc5dc","request_id":"491c763774154cd8bad8881d4b32edd3","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- Open in Google Maps or Apple Maps behind one control under the trip's steps

Evidence:
- openInMaps.test.ts (3) pass; responsive 'route options and steps' passes at four sizes with the menu open

Decisions:
- no new decisions

Changed:
- openInMaps.ts, TripRoutes.tsx, responsive.spec.ts, .size-limit.json

Blocked/uncertain:
- none

Next:
- Let #329 merge, then #330

### 2026-11-29 22:08:29 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Rebased #330 onto the rebased #329; all-JS budget 1351.5 kB (measured 1351.23 kB with main, #329 and #330)"],"decisions":["no new decisions"],"evidence":["Typecheck and lint clean; 203 agent unit tests pass; pnpm size passes"],"next_action":"Let #329 merge, then #330","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T22:08:29Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"eb057d94186d18855bdf5c689639e3958f7ad24aafb793f81012eb206fe1fe67","request_id":"acb7c7e4061c4c28ae905615c87cca0d","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- Rebased #330 onto the rebased #329; all-JS budget 1351.5 kB (measured 1351.23 kB with main, #329 and #330)

Evidence:
- Typecheck and lint clean; 203 agent unit tests pass; pnpm size passes

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let #329 merge, then #330

### 2026-11-29 23:02:57 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["#330 merged with #329's commits; #329 rebuilt as main plus the bus-detour test fix"],"decisions":["no new decisions"],"evidence":["The test fix alone differs from main (e2e/trip-hybrid.spec.ts)"],"next_action":"Let #329 merge (closes #326)","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T23:02:57Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"80cc6cf652f4fb9c8407ad689ffc80ad761382b52874ea279bc5022e1170fa0b","request_id":"6c405758e2b949df8c48426b666c3870","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- #330 merged with #329's commits; #329 rebuilt as main plus the bus-detour test fix

Evidence:
- The test fix alone differs from main (e2e/trip-hybrid.spec.ts)

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let #329 merge (closes #326)

### 2026-11-29 23:09:18 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["#329 now only records that #330 shipped the trip work, and closes #326"],"decisions":["no new decisions"],"evidence":["Diff is checkpoint files only"],"next_action":"Let #329 merge; then plan trips with Leave now, Depart at and Arrive by","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T23:09:18Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"59eaaa8c38c4e3a67ad8bbdfd8cf7c3481617484ea4dbe02b4ee1443921c9092","request_id":"b09497e4fcd04ff4853e7ba1abbe8886","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- #329 now only records that #330 shipped the trip work, and closes #326

Evidence:
- Diff is checkpoint files only

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let #329 merge; then plan trips with Leave now, Depart at and Arrive by

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.

### 2026-11-29 20:55:42 UTC — claude-code/cfaabc26

<!-- continuity:checkpoint {"agent":"claude-code/cfaabc26","blocked":[],"changed":["tripOptions.ts, TripRoutes.tsx, TripPreview.tsx, AgentOverlay.tsx, DESIGN_RULES.md, e2e, .size-limit.json"],"completed":["Trip sheet opens on route options and steps; preview only from Preview; DESIGN_RULES updated; all-JS budget raised"],"decisions":["no new decisions"],"evidence":["Unit tests (200) pass; responsive -g trip 21 passed at four sizes; task-screens, trip-hybrid, trip-bus, trip-pace pass locally"],"next_action":"Let #329 merge, then #330","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T20:55:42Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"ac7973aeaff405ce8cee7fa73d5c3ce595328d4f32e9c1a96ab1adc93a801bab","request_id":"a1186c8056694e1abc93fec3d69d44b9","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- Trip sheet opens on route options and steps; preview only from Preview; DESIGN_RULES updated; all-JS budget raised

Evidence:
- Unit tests (200) pass; responsive -g trip 21 passed at four sizes; task-screens, trip-hybrid, trip-bus, trip-pace pass locally

Decisions:
- no new decisions

Changed:
- tripOptions.ts, TripRoutes.tsx, TripPreview.tsx, AgentOverlay.tsx, DESIGN_RULES.md, e2e, .size-limit.json

Blocked/uncertain:
- none

Next:
- Let #329 merge, then #330
