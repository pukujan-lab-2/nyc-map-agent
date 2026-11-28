# TASK-NMA-0103 — Hybrid Walk Prototype

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Prototype a notice walk that moves between 3D and street level, for the owner to approve before code","id":"NMA-0103","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/208","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"The owner wants walks to show the station, the exit, the walk to a bus stop at street level and the bus ride back in 3D"} -->

- Status: active
- Owner: agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6
- Priority: P1
- Depends on: none

## Goal

Prototype a notice walk that moves between 3D and street level, for the owner to approve before code

## Why

The owner wants walks to show the station, the exit, the walk to a bus stop at street level and the bus ride back in 3D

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

### 2026-11-28 17:46:36 UTC — agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6

<!-- continuity:checkpoint {"agent":"agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6","blocked":[],"changed":["docs/design/hybrid-walk-preview.html"],"completed":["docs/design/hybrid-walk-preview.html plays the 4 shuttle walk from Bedford Park Blvd to Woodlawn in 3D, street level, map and an automatic mix"],"decisions":["no new decisions"],"evidence":["Each step was screenshotted at 390 by 844 in Auto, Map and Street views, and check-bloat found nothing"],"evidence_class":"observed","next_action":"Wait for the owner to approve or change the prototype, then brief the notice-walk-views session to build the approved version","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0103","timestamp":"2026-11-28T17:46:36Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"eb3d32565052fe57f8e51921eccd4880f655fc8764a8c538e987b053e9455c44","request_id":"64919cc880e4475d856962aa478917ef","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0103"} -->

Completed:
- docs/design/hybrid-walk-preview.html plays the 4 shuttle walk from Bedford Park Blvd to Woodlawn in 3D, street level, map and an automatic mix

Evidence:
- Each step was screenshotted at 390 by 844 in Auto, Map and Street views, and check-bloat found nothing

Decisions:
- no new decisions

Changed:
- docs/design/hybrid-walk-preview.html

Blocked/uncertain:
- none

Next:
- Wait for the owner to approve or change the prototype, then brief the notice-walk-views session to build the approved version

### 2026-11-28 17:48:34 UTC — agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6

<!-- continuity:checkpoint {"agent":"agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6","blocked":[],"changed":["docs/design/hybrid-walk-preview.html"],"completed":["Play now walks every step even when the voice never starts or fails"],"decisions":["no new decisions"],"evidence":["With the sound muted, Play moved from step 1 to step 2 on its own within 10 seconds"],"evidence_class":"observed","next_action":"Wait for the owner to approve or change the prototype, then brief the notice-walk-views session to build the approved version","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0103","timestamp":"2026-11-28T17:48:34Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"5c128ea936780e3b28b3aa8789fb19d258795713b85ac29a7fa441aa04656c88","request_id":"d3270a73db494573909c10a841cc0dfb","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0103"} -->

Completed:
- Play now walks every step even when the voice never starts or fails

Evidence:
- With the sound muted, Play moved from step 1 to step 2 on its own within 10 seconds

Decisions:
- no new decisions

Changed:
- docs/design/hybrid-walk-preview.html

Blocked/uncertain:
- none

Next:
- Wait for the owner to approve or change the prototype, then brief the notice-walk-views session to build the approved version

### 2026-11-28 18:49:48 UTC — agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6

<!-- continuity:checkpoint {"agent":"agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6","blocked":[],"changed":["docs/design/hybrid-walk-preview.html, docs/design/hybrid-walk/"],"completed":["The hybrid walk prototype shows real app frames for an uptown and a downtown 4 shuttle trip, marking which steps the app already does"],"decisions":["no new decisions"],"evidence":["The frames were recorded silently from a local build against the live data; the BX95 stops come from MTA Bus Time"],"evidence_class":"observed","next_action":"Owner reviews the prototype; then brief the notice-walk-views session on the approved steps","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0103","timestamp":"2026-11-28T18:49:48Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"6ac186189df9d5b593ee1822711e0dfe8f09d3befb398f3f5e300e0aa9331036","request_id":"a4b4459bb9d84e03947789c0bc51c144","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0103"} -->

Completed:
- The hybrid walk prototype shows real app frames for an uptown and a downtown 4 shuttle trip, marking which steps the app already does

Evidence:
- The frames were recorded silently from a local build against the live data; the BX95 stops come from MTA Bus Time

Decisions:
- no new decisions

Changed:
- docs/design/hybrid-walk-preview.html, docs/design/hybrid-walk/

Blocked/uncertain:
- none

Next:
- Owner reviews the prototype; then brief the notice-walk-views session on the approved steps

### 2026-11-28 19:10:16 UTC — agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6

<!-- continuity:checkpoint {"agent":"agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6","blocked":[],"changed":["docs/design/hybrid-walk-preview.html"],"completed":["The prototype asks where the rider is going after a notice's overview, for the 1 train skip and the 161 St elevators"],"decisions":["no new decisions"],"evidence":["Stepped through both notices at 390 by 844 with speech stubbed; picking 110 St played only its three steps"],"evidence_class":"observed","next_action":"Owner reviews the ask-where-you're-going flow; then brief the walk-builder and notice-walk-views sessions","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0103","timestamp":"2026-11-28T19:10:16Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"4dd6b2376b07c35eed552802e221b9469da0edf104d546bec0ac3e6f191616c4","request_id":"85376cadc8284e33875306d2c066bbd1","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0103"} -->

Completed:
- The prototype asks where the rider is going after a notice's overview, for the 1 train skip and the 161 St elevators

Evidence:
- Stepped through both notices at 390 by 844 with speech stubbed; picking 110 St played only its three steps

Decisions:
- no new decisions

Changed:
- docs/design/hybrid-walk-preview.html

Blocked/uncertain:
- none

Next:
- Owner reviews the ask-where-you're-going flow; then brief the walk-builder and notice-walk-views sessions

### 2026-11-28 19:19:37 UTC — agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6

<!-- continuity:checkpoint {"agent":"agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6","blocked":[],"changed":["docs/design/hybrid-walk-preview.html, docs/design/hybrid-walk/"],"completed":["Notices in the prototype open from the real 1 line panel into a small sheet over the map, then ask where the rider is going"],"decisions":["no new decisions"],"evidence":["Checked at 390 by 844: the map keeps about 60 percent of the screen at the question step"],"evidence_class":"observed","next_action":"Owner reviews the small-sheet notice flow","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0103","timestamp":"2026-11-28T19:19:37Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"c233ed8c295c62042b498afdc1c0b20e2c92e32d89a492d89e7cea76d242439e","request_id":"d93d821095ff4db5a5bca0bdde00e739","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0103"} -->

Completed:
- Notices in the prototype open from the real 1 line panel into a small sheet over the map, then ask where the rider is going

Evidence:
- Checked at 390 by 844: the map keeps about 60 percent of the screen at the question step

Decisions:
- no new decisions

Changed:
- docs/design/hybrid-walk-preview.html, docs/design/hybrid-walk/

Blocked/uncertain:
- none

Next:
- Owner reviews the small-sheet notice flow

### 2026-11-28 20:21:42 UTC — agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6

<!-- continuity:checkpoint {"agent":"agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6","blocked":[],"changed":["docs/design/notice-ask-preview.html, docs/design/hybrid-walk-preview.html"],"completed":["notice-ask-preview.html adds the ask step to the notice graph walk, with no play or voice buttons and a smaller sheet"],"decisions":["no new decisions"],"evidence":["At 390 by 844 with speech stubbed, the 161 St notice asked after its overview and To the B or D played only its two steps, then came back to the question"],"evidence_class":"observed","next_action":"Owner reviews notice-ask-preview; then brief the walk-builder and notice-walk-views sessions","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0103","timestamp":"2026-11-28T20:21:42Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"98bcc7d763080f0f442812d47576a4d3cace678a6d9ba46d512d9e17791cec93","request_id":"c7493c5c9dbd41dca8b0df80133a1cfe","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0103"} -->

Completed:
- notice-ask-preview.html adds the ask step to the notice graph walk, with no play or voice buttons and a smaller sheet

Evidence:
- At 390 by 844 with speech stubbed, the 161 St notice asked after its overview and To the B or D played only its two steps, then came back to the question

Decisions:
- no new decisions

Changed:
- docs/design/notice-ask-preview.html, docs/design/hybrid-walk-preview.html

Blocked/uncertain:
- none

Next:
- Owner reviews notice-ask-preview; then brief the walk-builder and notice-walk-views sessions

### 2026-11-28 20:25:36 UTC — agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6

<!-- continuity:checkpoint {"agent":"agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6","blocked":[],"changed":["docs/design/notice-ask-preview.html, docs/design/hybrid-walk-preview.html"],"completed":["Somewhere else appears only on the 4 shuttle notice, and the trip page plays by itself with only back and next"],"decisions":["no new decisions"],"evidence":["Checked at 390 by 844 with speech stubbed: the shuttle notice offered Somewhere else, and the trip opened with no play, voice or tabs"],"evidence_class":"observed","next_action":"Owner reviews notice-ask-preview","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0103","timestamp":"2026-11-28T20:25:36Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"a71ef0d0ab5b02b7f5e60db36a18e27e1fb80f900918270e96d6bf6034bb7a94","request_id":"04e31990524c4fd8b62828fe209664b8","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0103"} -->

Completed:
- Somewhere else appears only on the 4 shuttle notice, and the trip page plays by itself with only back and next

Evidence:
- Checked at 390 by 844 with speech stubbed: the shuttle notice offered Somewhere else, and the trip opened with no play, voice or tabs

Decisions:
- no new decisions

Changed:
- docs/design/notice-ask-preview.html, docs/design/hybrid-walk-preview.html

Blocked/uncertain:
- none

Next:
- Owner reviews notice-ask-preview

### 2026-11-28 20:29:55 UTC — agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6

<!-- continuity:checkpoint {"agent":"agent:claude-code/bf69a9d6-00a8-40c8-a53f-fa55af80f5e6","blocked":[],"changed":["docs/design/notice-ask-preview.html"],"completed":["The elevator notice asks Do you need an elevator first, then Where are you going step-free"],"decisions":["no new decisions"],"evidence":["Checked at 390 by 844 with speech stubbed on the 161 St elevator notice"],"evidence_class":"observed","next_action":"Sessions build the approved notice flow, escalator walks and the hybrid trip walk","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0103","timestamp":"2026-11-28T20:29:55Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"512e474f43b1861b0a9e5e73406cfcfd8bb0da0346c82ec45fdc50011c6eb74b","request_id":"781b92fa12fe4699855b6f9c0814a345","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0103"} -->

Completed:
- The elevator notice asks Do you need an elevator first, then Where are you going step-free

Evidence:
- Checked at 390 by 844 with speech stubbed on the 161 St elevator notice

Decisions:
- no new decisions

Changed:
- docs/design/notice-ask-preview.html

Blocked/uncertain:
- none

Next:
- Sessions build the approved notice flow, escalator walks and the hybrid trip walk

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
