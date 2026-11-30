# TASK-NMA-0126 — Notice Walks Both Ways

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Skip notices play getting off and getting on under one stop chip that is up from the start, with the nearby stations said after why; elevator and escalator walks speak street places, not station parts, and play every direction in a row with no direction buttons","id":"NMA-0126","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/208","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner, 2026-11-29: 'Use 137 St or 116 St instead' came before any reason, the voice ran numbers together, the 125 St chip was not tappable during the overview, and the 42 St elevator walk said 'intermediate landing' with nothing moving on the map"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

Skip notices play getting off and getting on under one stop chip that is up from the start, with the nearby stations said after why; elevator and escalator walks speak street places, not station parts, and play every direction in a row with no direction buttons

## Why

Owner, 2026-11-29: 'Use 137 St or 116 St instead' came before any reason, the voice ran numbers together, the 125 St chip was not tappable during the overview, and the 42 St elevator walk said 'intermediate landing' with nothing moving on the map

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

### 2026-11-29 20:42:42 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["src/features/transit/outageWalk.ts, noticeWalk.ts, walkPatterns.ts, NoticeDiagram.tsx, OutageWalkCard.tsx, ask/AskWalk.tsx, noticeTrip.ts, server/features/transit/outagePlaces.ts, outages.ts, routes.ts, scripts/outage-walk-dump.ts"],"completed":["The 125 St skip's chip is up from the start and plays getting off, getting on, then the nearby stations with walking times; spoken trains say 'train' and counts are words. Elevator walks name street corners and play every detour in a row with no direction buttons; escalators ask nothing; the server places the broken elevator and the other street elevators so the map can walk between them."],"decisions":["no new decisions"],"evidence":["Unit suite passes (2,646 tests; the one clip test that pinned the old question flow was updated). The live check script finds no line naming a station part or our data across today's 26 outage walks."],"evidence_class":"observed","next_action":"Finish the notice browser tests, walk the 125 St skip and 42 St elevator in the real app silently, then open the pull request with auto-merge.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T20:42:42Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"1a2c85d82673a957439b581c15d07659f54b2ad45f40b4fb621f5d2074b7efa9","request_id":"fbb0f27cb7c345fa94a00b6c1b5dd331","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- The 125 St skip's chip is up from the start and plays getting off, getting on, then the nearby stations with walking times; spoken trains say 'train' and counts are words. Elevator walks name street corners and play every detour in a row with no direction buttons; escalators ask nothing; the server places the broken elevator and the other street elevators so the map can walk between them.

Evidence:
- Unit suite passes (2,646 tests; the one clip test that pinned the old question flow was updated). The live check script finds no line naming a station part or our data across today's 26 outage walks.

Decisions:
- no new decisions

Changed:
- src/features/transit/outageWalk.ts, noticeWalk.ts, walkPatterns.ts, NoticeDiagram.tsx, OutageWalkCard.tsx, ask/AskWalk.tsx, noticeTrip.ts, server/features/transit/outagePlaces.ts, outages.ts, routes.ts, scripts/outage-walk-dump.ts

Blocked/uncertain:
- none

Next:
- Finish the notice browser tests, walk the 125 St skip and 42 St elevator in the real app silently, then open the pull request with auto-merge.

### 2026-11-29 21:36:20 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["src/features/transit/outageWalk.ts, lineNotices.ts, TransitCard.tsx, noticeTrip.ts, checkpoints/CURRENT.md"],"completed":["Outage subtitles, unit rows and station cards say where in rider words; trip lines join their opening and action into one sentence and start after the walk card's voice stops; main merged in with the checkpoint conflict resolved."],"decisions":["no new decisions"],"evidence":["Unit tests pass (992 transit and server tests); all 50 notice browser cases and the notice cases in responsive.spec pass locally, muted; walked 125 St and 42 St in the real app silently against live feeds."],"evidence_class":"observed","next_action":"Let pull request 332 merge on green CI, then listen to the 42 St trip on a phone for the walk line.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T21:36:20Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"d691f8f5276c00c763a41ce36868f08ac60866fddf685469fe8f2ad3e591416d","request_id":"dd9ab32bba9c4e7ebcf6122091bf9b52","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- Outage subtitles, unit rows and station cards say where in rider words; trip lines join their opening and action into one sentence and start after the walk card's voice stops; main merged in with the checkpoint conflict resolved.

Evidence:
- Unit tests pass (992 transit and server tests); all 50 notice browser cases and the notice cases in responsive.spec pass locally, muted; walked 125 St and 42 St in the real app silently against live feeds.

Decisions:
- no new decisions

Changed:
- src/features/transit/outageWalk.ts, lineNotices.ts, TransitCard.tsx, noticeTrip.ts, checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Let pull request 332 merge on green CI, then listen to the 42 St trip on a phone for the walk line.

### 2026-11-29 22:05:05 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["server/features/transit/outagePlaces.ts, server/app.ts, server/features/transit/outagePlaces.test.ts, scripts/outage-walk-dump.ts, .size-limit.json"],"completed":["CI's module-boundary, lint and size checks failed; the corner lookup is now handed in by server/app.ts, the test's untyped matcher is two plain checks, and the notice walk's size budgets reflect its new code."],"decisions":["no new decisions"],"evidence":["depcruise reports no violations; eslint clean on the changed files; 134 transit server tests pass; the live wording check finds no station-part or our-data lines."],"evidence_class":"observed","next_action":"Let pull request 332 merge on green CI and deploy, then listen to the 42 St trip on a phone.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T22:05:05Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"6c1e6cfb5204700da68d120a0efa9a08d911d2397c24b0b7eec2abb941c298ad","request_id":"cc48104d9ee84316848f17129beb6320","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- CI's module-boundary, lint and size checks failed; the corner lookup is now handed in by server/app.ts, the test's untyped matcher is two plain checks, and the notice walk's size budgets reflect its new code.

Evidence:
- depcruise reports no violations; eslint clean on the changed files; 134 transit server tests pass; the live wording check finds no station-part or our-data lines.

Decisions:
- no new decisions

Changed:
- server/features/transit/outagePlaces.ts, server/app.ts, server/features/transit/outagePlaces.test.ts, scripts/outage-walk-dump.ts, .size-limit.json

Blocked/uncertain:
- none

Next:
- Let pull request 332 merge on green CI and deploy, then listen to the 42 St trip on a phone.

### 2026-11-29 22:45:48 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Main merged in again (#330, the trip preview change) with the CURRENT.md conflict resolved; a handed-over walk still starts the trip at once."],"decisions":["no new decisions"],"evidence":["Type check clean after the merge; every CI check passed on the previous head."],"evidence_class":"observed","next_action":"Let pull request 332 merge on green CI and deploy, then listen to the 42 St trip on a phone.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T22:45:48Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"a0f5532436d092d15e3479674c878b636a39af73f401e4b9296a520aed6011fd","request_id":"1a7679c1588148a7ace6c455f9d014cc","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- Main merged in again (#330, the trip preview change) with the CURRENT.md conflict resolved; a handed-over walk still starts the trip at once.

Evidence:
- Type check clean after the merge; every CI check passed on the previous head.

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Let pull request 332 merge on green CI and deploy, then listen to the 42 St trip on a phone.

### 2026-11-29 23:27:08 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":[".size-limit.json"],"completed":["Size budgets raised to fit main's trip preview change plus this branch: whole app 1354 kB, agent chunk 38 kB."],"decisions":["no new decisions"],"evidence":["CI's size job measured 1353.36 kB total and 37.91 kB for the agent chunk; every other check passed."],"evidence_class":"observed","next_action":"Let pull request 332 merge on green CI and deploy, then listen to the 42 St trip on a phone.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0125","timestamp":"2026-11-29T23:27:08Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"0d410f492c7c4ee9f3a1bdaf2d46e1252c6f721270ec574d2e602c77959a694f","request_id":"c8b7ea01ec8648ec9f3e472c9ef2ecd6","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0125"} -->

Completed:
- Size budgets raised to fit main's trip preview change plus this branch: whole app 1354 kB, agent chunk 38 kB.

Evidence:
- CI's size job measured 1353.36 kB total and 37.91 kB for the agent chunk; every other check passed.

Decisions:
- no new decisions

Changed:
- .size-limit.json

Blocked/uncertain:
- none

Next:
- Let pull request 332 merge on green CI and deploy, then listen to the 42 St trip on a phone.

### 2026-11-29 23:27:29 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":[".size-limit.json, checkpoints/CURRENT.md, tasks/TASK-NMA-0126-notice-walks-both-ways.md"],"completed":["Size budgets raised to fit main's trip preview change plus this branch (whole app 1354 kB, agent chunk 38 kB); main merged again; this work moved to task NMA-0126 because another session's trip preview work took NMA-0125 on main first."],"decisions":["no new decisions"],"evidence":["CI's size job measured 1353.36 kB total and 37.91 kB for the agent chunk; every other check passed on the previous head."],"evidence_class":"observed","next_action":"Let pull request 332 merge on green CI and deploy, then listen to the 42 St trip on a phone.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0126","timestamp":"2026-11-29T23:27:29Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"41c9fa2f360acaf9d565e461925d7ae54bb8ab20fcfe04f45750642e66b7ea0b","request_id":"d577f1df4e7a437ba07f055484ae9372","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0126"} -->

Completed:
- Size budgets raised to fit main's trip preview change plus this branch (whole app 1354 kB, agent chunk 38 kB); main merged again; this work moved to task NMA-0126 because another session's trip preview work took NMA-0125 on main first.

Evidence:
- CI's size job measured 1353.36 kB total and 37.91 kB for the agent chunk; every other check passed on the previous head.

Decisions:
- no new decisions

Changed:
- .size-limit.json, checkpoints/CURRENT.md, tasks/TASK-NMA-0126-notice-walks-both-ways.md

Blocked/uncertain:
- none

Next:
- Let pull request 332 merge on green CI and deploy, then listen to the 42 St trip on a phone.

### 2026-11-30 00:01:34 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Leave now control, Plan trip form, one-line working state and POST /api/agent/plan, in #337, rebased on main"],"decisions":["no new decisions"],"evidence":["631 agent unit tests pass; new browser tests pass at four sizes; wider run 209 of 211, the two misses pass alone; size passes"],"next_action":"Let #337 merge","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0126","timestamp":"2026-11-30T00:01:34Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"0bf27dbdadb89dc1b3b5d3a6e8021e13b9021f5e4131484104558665f62ab830","request_id":"7ffa9c14b96445869bb4077c2710aca4","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0126"} -->

Completed:
- Leave now control, Plan trip form, one-line working state and POST /api/agent/plan, in #337, rebased on main

Evidence:
- 631 agent unit tests pass; new browser tests pass at four sizes; wider run 209 of 211, the two misses pass alone; size passes

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let #337 merge

### 2026-11-30 00:02:17 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Leave now control, Plan trip form, one-line working state and POST /api/agent/plan, in #337, rebased on main"],"decisions":["no new decisions"],"evidence":["631 agent unit tests pass; new browser tests pass at four sizes; wider run 209 of 211, the two misses pass alone; size passes"],"next_action":"Let #337 merge","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0126","timestamp":"2026-11-30T00:02:17Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"0bf27dbdadb89dc1b3b5d3a6e8021e13b9021f5e4131484104558665f62ab830","request_id":"7993720d88d341a3b3eef1727f829e72","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0126"} -->

Completed:
- Leave now control, Plan trip form, one-line working state and POST /api/agent/plan, in #337, rebased on main

Evidence:
- 631 agent unit tests pass; new browser tests pass at four sizes; wider run 209 of 211, the two misses pass alone; size passes

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let #337 merge

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
