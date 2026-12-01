# TASK-NMA-0146 — Restroom Confirmed Label

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"The restroom list says clearly whether a place has a restroom; a nearby public restroom is not evidence","id":"NMA-0146","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/249","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner, 2026-11-30: does the friend's data still not say clearly whether they have a restroom"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

The restroom list says clearly whether a place has a restroom; a nearby public restroom is not evidence

## Why

Owner, 2026-11-30: does the friend's data still not say clearly whether they have a restroom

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

### 2026-12-01 02:09:01 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["src/features/restrooms/pick.ts","server/features/place-toilets/shared.ts","server/features/agent/services.ts"],"completed":["Businesses with a known restroom say Has a restroom, guesses say Likely, nearby-public-restroom guesses dropped; same in the chat"],"decisions":["no new decisions"],"evidence":["The local app at Elmhurst on live data lists Elm Roastery, Georgia Diner and Florence Prime Diner as Has a restroom, Asian Taste Store and Better Half as Likely, and no Fuji Foods; 24 restroom layout checks and 117 unit tests pass"],"evidence_class":"observed","next_action":"Merge","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0146","timestamp":"2026-12-01T02:09:01Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"12a6f053e4c3efcdce8438fe131190342e376f3982d5103761ab72b84880b55e","request_id":"8776480cdb6d4eab8b1507a2634b99c8","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0146"} -->

Completed:
- Businesses with a known restroom say Has a restroom, guesses say Likely, nearby-public-restroom guesses dropped; same in the chat

Evidence:
- The local app at Elmhurst on live data lists Elm Roastery, Georgia Diner and Florence Prime Diner as Has a restroom, Asian Taste Store and Better Half as Likely, and no Fuji Foods; 24 restroom layout checks and 117 unit tests pass

Decisions:
- no new decisions

Changed:
- src/features/restrooms/pick.ts
- server/features/place-toilets/shared.ts
- server/features/agent/services.ts

Blocked/uncertain:
- none

Next:
- Merge

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
