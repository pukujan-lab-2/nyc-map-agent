# TASK-NMA-0145 — Cel Sidewalk Band

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"The cartoon street view draws no see-through band where walls meet the sidewalk","id":"NMA-0145","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/341","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner, 2026-11-30: a pale streaky band across the shop fronts on Broadway at Elmhurst Av"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

The cartoon street view draws no see-through band where walls meet the sidewalk

## Why

Owner, 2026-11-30: a pale streaky band across the shop fronts on Broadway at Elmhurst Av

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

### 2026-11-30 20:09:15 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["src/lib/map/three/celCity.ts"],"completed":["The cartoon city hides the basemap's flat building footprints while it shows"],"decisions":["no new decisions"],"evidence":["At Broadway and Vietor Av, facing north-east, full tier: with the footprints shown the wall bases carry a pale streaky band, with them hidden the walls meet the sidewalk cleanly; the layer is hidden while the cartoon city is active and visible again at zoom 13; 417 map unit tests pass"],"evidence_class":"observed","next_action":"Merge, then look at Broadway at Elmhurst Av in street view","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0145","timestamp":"2026-11-30T20:09:15Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"1ddb5cae9db7e680711ce3539ed1f1dc7f9772e4d9d04c654d9689a1097ec41b","request_id":"6d217a229f4d415ab67640d24b4a4cb9","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0145"} -->

Completed:
- The cartoon city hides the basemap's flat building footprints while it shows

Evidence:
- At Broadway and Vietor Av, facing north-east, full tier: with the footprints shown the wall bases carry a pale streaky band, with them hidden the walls meet the sidewalk cleanly; the layer is hidden while the cartoon city is active and visible again at zoom 13; 417 map unit tests pass

Decisions:
- no new decisions

Changed:
- src/lib/map/three/celCity.ts

Blocked/uncertain:
- none

Next:
- Merge, then look at Broadway at Elmhurst Av in street view

### 2026-11-30 20:09:25 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["src/lib/map/three/celCity.ts"],"completed":["The cartoon city hides the basemap's flat building footprints while it shows"],"decisions":["no new decisions"],"evidence":["At Broadway and Vietor Av, facing north-east, full tier: with the footprints shown the wall bases carry a pale streaky band, with them hidden the walls meet the sidewalk cleanly; the layer is hidden while the cartoon city is active and visible again at zoom 13; 417 map unit tests pass"],"evidence_class":"observed","next_action":"Merge, then look at Broadway at Elmhurst Av in street view","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0145","timestamp":"2026-11-30T20:09:25Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"1ddb5cae9db7e680711ce3539ed1f1dc7f9772e4d9d04c654d9689a1097ec41b","request_id":"70a517da1e8842d0b7ca8de5d782285b","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0145"} -->

Completed:
- The cartoon city hides the basemap's flat building footprints while it shows

Evidence:
- At Broadway and Vietor Av, facing north-east, full tier: with the footprints shown the wall bases carry a pale streaky band, with them hidden the walls meet the sidewalk cleanly; the layer is hidden while the cartoon city is active and visible again at zoom 13; 417 map unit tests pass

Decisions:
- no new decisions

Changed:
- src/lib/map/three/celCity.ts

Blocked/uncertain:
- none

Next:
- Merge, then look at Broadway at Elmhurst Av in street view

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
