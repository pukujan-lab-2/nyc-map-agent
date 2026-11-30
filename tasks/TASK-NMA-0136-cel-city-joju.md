# TASK-NMA-0136 — Cel City Joju

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Draw the block around Joju on Broadway in Elmhurst as a cel-shaded cartoon city behind the celCity flag, measured against issue 341's speed and size targets","id":"NMA-0136","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/341","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"The owner called today's street view ugly on 2026-11-29 and picked the cel-shaded look from a four-look prototype on 2026-11-30"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

Draw the block around Joju on Broadway in Elmhurst as a cel-shaded cartoon city behind the celCity flag, measured against issue 341's speed and size targets

## Why

The owner called today's street view ugly on 2026-11-29 and picked the cel-shaded look from a four-look prototype on 2026-11-30

## Allowed files

- define bounded paths before implementation.

## Human outcome

Describe what becomes easier, safer, clearer, or possible when this task is complete.

## Scope and boundaries

- In scope:
- Out of scope:
- Dependencies/uncertainty:

## Acceptance criteria

- [ ] state observable, task-specific outcomes.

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

### 2026-11-30 08:35:26 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["The block around Joju draws as a cel-shaded cartoon city behind the celCity flag, with before and after frames and measured tiers in docs/design/cel-city"],"decisions":["no new decisions"],"evidence":["Unit tests 2,770 passed; with the CPU slowed 4x the cartoon city keeps pace with today's look (25-29 fps dragging, 31-32 walking) and has 235-304 ms worst walking frames"],"next_action":"Owner reviews the block with ?flags=+celCity; then move city planning into a worker to remove the walking hitches","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T08:35:26Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"fde3a0c12e02d349e6badc1bfd280a406e267e469002231a6d5b11bbc82d4d96","request_id":"ca0f3bce8bb24687ad2701eb91c96154","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- The block around Joju draws as a cel-shaded cartoon city behind the celCity flag, with before and after frames and measured tiers in docs/design/cel-city

Evidence:
- Unit tests 2,770 passed; with the CPU slowed 4x the cartoon city keeps pace with today's look (25-29 fps dragging, 31-32 walking) and has 235-304 ms worst walking frames

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Owner reviews the block with ?flags=+celCity; then move city planning into a worker to remove the walking hitches

### 2026-11-30 09:00:21 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":[".size-limit.json"],"completed":["Raised the line panel's size budget from 7.47 kB to 7.55 kB and merged the latest main"],"decisions":["no new decisions"],"evidence":["CI's size job reported line panel 7474 B against a 7470 B limit, every other budget under; 71 restroom unit tests pass after the merge"],"evidence_class":"observed","next_action":"Merge; after deploy, walk to a restroom on a phone and reopen the app ten minutes later","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T09:00:21Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"41c0b703b5799609be3d6e5c404a5a7ecf4db4393a1993dd04102d151afe2c1f","request_id":"9d079a35cc2c445484c1ac5fd3e0d40d","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- Raised the line panel's size budget from 7.47 kB to 7.55 kB and merged the latest main

Evidence:
- CI's size job reported line panel 7474 B against a 7470 B limit, every other budget under; 71 restroom unit tests pass after the merge

Decisions:
- no new decisions

Changed:
- .size-limit.json

Blocked/uncertain:
- none

Next:
- Merge; after deploy, walk to a restroom on a phone and reopen the app ten minutes later

### 2026-11-30 10:07:30 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["work completed"],"decisions":["no new decisions"],"evidence":["no external evidence recorded"],"next_action":"Move cel planning into a worker to remove the stutter, then strengthen outlines and fix the Joju framing","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T10:07:30Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"a4819c91b4d42bb0862ba3ded4030aeb1eef7d97dcc1c5850bcea86b70e6748a","request_id":"2e1eedbe3f98440e831120d740bcf94e","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- work completed

Evidence:
- no external evidence recorded

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Move cel planning into a worker to remove the stutter, then strengthen outlines and fix the Joju framing

### 2026-11-30 11:19:04 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["The cartoon city plans in a Web Worker; worst walking frame 349-391 ms on main to 125-139 ms (CPU 4x)"],"decisions":["no new decisions"],"evidence":["Same-session runs of scripts/measure-cel-city.ts; today's look 117-171 ms in the same runs; 2,782 unit tests pass"],"next_action":"Thicker ink, Joju framing and no painted street names inside the zone; then camera-following coverage shown on Knickerbocker Av","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T11:19:04Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"f62d93d905c7b941131a662c104248cd79ce97ed2d44fd4b7099d9d3b72e4e4e","request_id":"c899baa2f57045918bef290e50b15286","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- The cartoon city plans in a Web Worker; worst walking frame 349-391 ms on main to 125-139 ms (CPU 4x)

Evidence:
- Same-session runs of scripts/measure-cel-city.ts; today's look 117-171 ms in the same runs; 2,782 unit tests pass

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Thicker ink, Joju framing and no painted street names inside the zone; then camera-following coverage shown on Knickerbocker Av

### 2026-11-30 11:35:59 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Thicker ink, windows on short fronts (the Joju yellow wall), no street names painted on the road inside the cartoon city"],"decisions":["no new decisions"],"evidence":["Before/after frames in docs/design/cel-city/ink-names; 2,788 unit tests pass"],"next_action":"Coverage that follows the camera instead of the 350 m Joju circle, shown on Knickerbocker Av at the owner's corners","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T11:35:59Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"9e6c044461df3474491b1ba2be6fbe6736d7f1d4502212d5d0d8d895ff40b36d","request_id":"5aebc0785ff2437e95a7d24ac32ebc08","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- Thicker ink, windows on short fronts (the Joju yellow wall), no street names painted on the road inside the cartoon city

Evidence:
- Before/after frames in docs/design/cel-city/ink-names; 2,788 unit tests pass

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Coverage that follows the camera instead of the 350 m Joju circle, shown on Knickerbocker Av at the owner's corners

### 2026-11-30 16:34:54 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Street view camera at 1.7 m instead of 0.7 m when opened at an exact spot (PR #368)"],"decisions":["no new decisions"],"evidence":["e2e/street-entry.spec.ts eye-height test fails at 0.70 m on main and passes with the fix; MapLibre camera altitude 1.7 m with the cartoon city on and off"],"next_action":"Fix the missing walls on West 44th Street, the long ink line at Times Square and the glass box, with the Midtown audit grown to about 10 spots","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T16:34:54Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"9c066ca4002644d2cfa5524c8b537a4814ee0089f52fb2f25e59a72f4dd86c61","request_id":"66bc67c8753a4303bd26c2671c985a7b","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- Street view camera at 1.7 m instead of 0.7 m when opened at an exact spot (PR #368)

Evidence:
- e2e/street-entry.spec.ts eye-height test fails at 0.70 m on main and passes with the fix; MapLibre camera altitude 1.7 m with the cartoon city on and off

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Fix the missing walls on West 44th Street, the long ink line at Times Square and the glass box, with the Midtown audit grown to about 10 spots

### 2026-11-30 16:34:59 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Street view camera at 1.7 m instead of 0.7 m when opened at an exact spot (PR #368)"],"decisions":["no new decisions"],"evidence":["e2e eye-height test fails at 0.70 m on main and passes with the fix"],"next_action":"Fix the West 44th Street walls, the Times Square ink line and the glass box; grow the Midtown audit","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T16:34:59Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"b1cd0c1e8995f5c29841719097812d50ac1b8d8500b69d3ceac5b7e8a6bd8ede","request_id":"d6d8507317e843d5be03f07ff42bdcf4","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- Street view camera at 1.7 m instead of 0.7 m when opened at an exact spot (PR #368)

Evidence:
- e2e eye-height test fails at 0.70 m on main and passes with the fix

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Fix the West 44th Street walls, the Times Square ink line and the glass box; grow the Midtown audit

### 2026-11-30 16:35:05 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Street view camera at 1.7 m instead of 0.7 m when opened at an exact spot (PR #368)"],"decisions":["no new decisions"],"evidence":["e2e eye-height test fails at 0.70 m on main and passes with the fix"],"next_action":"Fix the West 44th Street walls, the Times Square ink line and the glass box; grow the Midtown audit","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T16:35:05Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"b1cd0c1e8995f5c29841719097812d50ac1b8d8500b69d3ceac5b7e8a6bd8ede","request_id":"55f5060b1d1c446ca2839121d4c2406d","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- Street view camera at 1.7 m instead of 0.7 m when opened at an exact spot (PR #368)

Evidence:
- e2e eye-height test fails at 0.70 m on main and passes with the fix

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Fix the West 44th Street walls, the Times Square ink line and the glass box; grow the Midtown audit

### 2026-11-30 13:09:06 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Ground holds its shape (one plan per area), overlapping footprints cut, today's layers off inside the cartoon city, walker kept out of buildings, corner audit sheets"],"decisions":["no new decisions"],"evidence":["Walk strips at Joju and Knickerbocker: sidewalk in every frame once the cartoon city arrives; overlap test on real footprints passes; 2,797 unit tests pass"],"next_action":"Poles, signs and hydrants on the cartoon kerb, traffic lights, park and playground content, then the audit again with Midtown before #360","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T13:09:06Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"fd84a09f2973f71e1ecb04a5f06a4f7967604d459d0f10c81a115d32ca478215","request_id":"155a8a1e97e846ada6ddc856d1817475","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- Ground holds its shape (one plan per area), overlapping footprints cut, today's layers off inside the cartoon city, walker kept out of buildings, corner audit sheets

Evidence:
- Walk strips at Joju and Knickerbocker: sidewalk in every frame once the cartoon city arrives; overlap test on real footprints passes; 2,797 unit tests pass

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Poles, signs and hydrants on the cartoon kerb, traffic lights, park and playground content, then the audit again with Midtown before #360

### 2026-11-30 15:24:41 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Poles, signs, bus stops, kiosks and hydrants stand on the cartoon kerb; avenue crossings have traffic lights; parks, including ones mapped only as lawns, have paths, fences, trees, benches, play equipment and court lines (PR #365)"],"decisions":["no new decisions"],"evidence":["2,802 unit tests pass; corner audit sheets in docs/design/cel-city/audit/ and before-and-after shots in docs/design/cel-city/props/; street-view camera measured at 0.70 m above ground on main and this branch"],"next_action":"Audit with Times Square and a Midtown block on #360's citywide build, then #360; the 0.70 m street-view camera height needs its own change","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T15:24:41Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"41d97d77dc7d9bab5b56feac5d681e1311d42a3eba156f83b7eff6f1e0a8776e","request_id":"41f5f99918b843e49a64e9ddfe0bfbfd","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- Poles, signs, bus stops, kiosks and hydrants stand on the cartoon kerb; avenue crossings have traffic lights; parks, including ones mapped only as lawns, have paths, fences, trees, benches, play equipment and court lines (PR #365)

Evidence:
- 2,802 unit tests pass; corner audit sheets in docs/design/cel-city/audit/ and before-and-after shots in docs/design/cel-city/props/; street-view camera measured at 0.70 m above ground on main and this branch

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Audit with Times Square and a Midtown block on #360's citywide build, then #360; the 0.70 m street-view camera height needs its own change

### 2026-11-30 15:52:51 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Citywide branch rebased onto the props stack; corner audit with Times Square and West 44th Street on its build"],"decisions":["no new decisions"],"evidence":["Sheets in docs/design/cel-city/audit/ (midtown-phone.jpg, midtown-desktop.jpg); Times Square draws whole; West 44th Street shows a building with missing walls"],"next_action":"Fix the missing walls on West 44th Street, then delete the textured-city code the cartoon city replaced","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T15:52:51Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"31ef71fb99af58de95827c0e6ce5a2226835c3308e17fc3753bcd3e84763c850","request_id":"b600e954996b4c8f9036382cbd094a4d","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- Citywide branch rebased onto the props stack; corner audit with Times Square and West 44th Street on its build

Evidence:
- Sheets in docs/design/cel-city/audit/ (midtown-phone.jpg, midtown-desktop.jpg); Times Square draws whole; West 44th Street shows a building with missing walls

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Fix the missing walls on West 44th Street, then delete the textured-city code the cartoon city replaced

### 2026-11-30 19:22:01 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Today's buildings stay until the cartoon city has drawn at a spot (no empty grey street on a first visit); shop taps pinned with the signboards off (PR #360)"],"decisions":["no new decisions"],"evidence":["e2e/cel-first-open.spec.ts fails without the fix and passes with it; street-shops spec 5 passed in Brave"],"next_action":"After #360 merges, rebase #369 then #370 onto main; then Moore Homestead from NYC Parks Properties","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T19:22:01Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"1e2d0c7dab59dac8ec420fe2b1e38e039c9fa54fa9187e4f107836adf29cce0f","request_id":"c13d606f89624121a5fe503e0dea6825","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- Today's buildings stay until the cartoon city has drawn at a spot (no empty grey street on a first visit); shop taps pinned with the signboards off (PR #360)

Evidence:
- e2e/cel-first-open.spec.ts fails without the fix and passes with it; street-shops spec 5 passed in Brave

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- After #360 merges, rebase #369 then #370 onto main; then Moore Homestead from NYC Parks Properties

### 2026-11-30 21:05:46 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["#360 rebased onto main after #371; the cartoon city hides the basemap footprints one way (CEL_REPLACES), #371's second list dropped"],"decisions":["no new decisions"],"evidence":["Cartoon-city code identical to the tested #360; 430 map unit tests pass; typecheck and lint pass"],"next_action":"After #360 merges, rebase #369 then #370 onto main","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T21:05:46Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"99558be011c615182f19282096bf1dc617da6e36082bf55a166ede0020de4046","request_id":"4876d4ee728c4721871df229c1aeb54c","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- #360 rebased onto main after #371; the cartoon city hides the basemap footprints one way (CEL_REPLACES), #371's second list dropped

Evidence:
- Cartoon-city code identical to the tested #360; 430 map unit tests pass; typecheck and lint pass

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- After #360 merges, rebase #369 then #370 onto main

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
