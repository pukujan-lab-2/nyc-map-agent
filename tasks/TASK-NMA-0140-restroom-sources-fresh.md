# TASK-NMA-0140 — Restroom Sources Fresh

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Restrooms inside subway stations from the MTA's list, on the map and in the list; the shared scrape read on a timer","id":"NMA-0140","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/249","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner, 2026-11-30: the free restroom in Times Sq-42 St station was not on our map, and reading the shared data only when someone asks is worse than a timer"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

Restrooms inside subway stations from the MTA's list, on the map and in the list; the shared scrape read on a timer

## Why

Owner, 2026-11-30: the free restroom in Times Sq-42 St station was not on our map, and reading the shared data only when someone asks is worse than a timer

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

### 2026-11-30 10:38:35 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["server/features/restrooms/stations.ts","src/features/restrooms/layers.ts","server/features/place-toilets/shared.ts","server/node.ts"],"completed":["Station restrooms from the MTA's list on the map and in the list; shared scrape refreshed on a timer from server start"],"decisions":["no new decisions"],"evidence":["The local app at Times Square lists Times Sq-42 St/Port Authority Bus Terminal station, Public, free, Closed, opens 7 AM; the endpoint serves 59 stations from data.ny.gov; 111 restroom and place unit tests pass"],"evidence_class":"observed","next_action":"Merge, then check the station restroom on the live site","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0140","timestamp":"2026-11-30T10:38:35Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"dba3426ed7cc08f4498f032e31fea7f76917db5e0a40d56395a60ba1fad30b1d","request_id":"63bb88d8ab7d421993362f8d9a1257ec","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0140"} -->

Completed:
- Station restrooms from the MTA's list on the map and in the list; shared scrape refreshed on a timer from server start

Evidence:
- The local app at Times Square lists Times Sq-42 St/Port Authority Bus Terminal station, Public, free, Closed, opens 7 AM; the endpoint serves 59 stations from data.ny.gov; 111 restroom and place unit tests pass

Decisions:
- no new decisions

Changed:
- server/features/restrooms/stations.ts
- src/features/restrooms/layers.ts
- server/features/place-toilets/shared.ts
- server/node.ts

Blocked/uncertain:
- none

Next:
- Merge, then check the station restroom on the live site

### 2026-11-30 10:55:21 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into feat/restroom-sources"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept"],"evidence_class":"observed","next_action":"Merge","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0140","timestamp":"2026-11-30T10:55:21Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"f0986c044513e531a441c950ba7fab69bcac18d0097d4e882b968fa1f5d6bca2","request_id":"ef728e2153964cb8adfa851b5a5cffb1","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0140"} -->

Completed:
- Merged the latest main into feat/restroom-sources

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge

### 2026-11-30 10:55:49 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main (the hours fix) into feat/restroom-sources"],"decisions":["no new decisions"],"evidence":["shared.ts merged cleanly with the hours fix's sharedMatch; checkpoints/CURRENT.md kept both entries; place and restroom unit tests pass"],"evidence_class":"observed","next_action":"Merge, then check the station restroom on the live site","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0140","timestamp":"2026-11-30T10:55:49Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"b4f14bca81ca04b828ca3670cdaf7f48951e638db6828821e9e5711f55859c62","request_id":"e0f7f6df97fe4645b23a99f97621b308","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0140"} -->

Completed:
- Merged the latest main (the hours fix) into feat/restroom-sources

Evidence:
- shared.ts merged cleanly with the hours fix's sharedMatch; checkpoints/CURRENT.md kept both entries; place and restroom unit tests pass

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then check the station restroom on the live site

### 2026-11-30 11:55:30 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into feat/restroom-sources"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept"],"evidence_class":"observed","next_action":"Merge, then check the station restroom on the live site","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0140","timestamp":"2026-11-30T11:55:30Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"7f1bbd2476877c7c2d20cc9fbd3a71d7bb16ea94d494770bb2fcc2d2bce46727","request_id":"a6c8375f4c304c058fb50e1135ea2ab9","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0140"} -->

Completed:
- Merged the latest main into feat/restroom-sources

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then check the station restroom on the live site

### 2026-11-30 12:41:53 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into feat/restroom-sources"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept"],"evidence_class":"observed","next_action":"Merge, then check the station restroom on the live site","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0140","timestamp":"2026-11-30T12:41:53Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"7f1bbd2476877c7c2d20cc9fbd3a71d7bb16ea94d494770bb2fcc2d2bce46727","request_id":"5b7434bd2d9142d3ac9a0afdd76238e2","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0140"} -->

Completed:
- Merged the latest main into feat/restroom-sources

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then check the station restroom on the live site

### 2026-11-30 13:31:07 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into feat/restroom-sources"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept"],"evidence_class":"observed","next_action":"Merge, then check the station restroom on the live site","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0140","timestamp":"2026-11-30T13:31:07Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"7f1bbd2476877c7c2d20cc9fbd3a71d7bb16ea94d494770bb2fcc2d2bce46727","request_id":"ad4c351579c245cd976389c0a1a7297c","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0140"} -->

Completed:
- Merged the latest main into feat/restroom-sources

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then check the station restroom on the live site

### 2026-11-30 13:31:35 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["server/app.ts"],"completed":["The chat's restroom search includes station restrooms, counted once where the city list has them"],"decisions":["no new decisions"],"evidence":["Against live data at Times Sq-42 St after 7 AM the chat's search puts the station restroom first (free, open, 49 m), then Brooklyn Diner, Taco Bell Cantina, Bryant Park 40th St and the 42 St-Bryant Pk station"],"evidence_class":"observed","next_action":"Merge, then check the station restroom on the live site and in the chat","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0140","timestamp":"2026-11-30T13:31:35Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"dbc0809cea161949eece1581428931889f2b75722bf850af3e7e51e9234fd50b","request_id":"9ca1c94cd2be4b1697373c1445d336ff","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0140"} -->

Completed:
- The chat's restroom search includes station restrooms, counted once where the city list has them

Evidence:
- Against live data at Times Sq-42 St after 7 AM the chat's search puts the station restroom first (free, open, 49 m), then Brooklyn Diner, Taco Bell Cantina, Bryant Park 40th St and the 42 St-Bryant Pk station

Decisions:
- no new decisions

Changed:
- server/app.ts

Blocked/uncertain:
- none

Next:
- Merge, then check the station restroom on the live site and in the chat

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
