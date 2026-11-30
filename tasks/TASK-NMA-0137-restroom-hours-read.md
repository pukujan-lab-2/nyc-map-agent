# TASK-NMA-0137 — Restroom Hours Read

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Read the city's free-text restroom hours and prefer Google's business hours, so closed places stop showing as open","id":"NMA-0137","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/249","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner's walk on 2026-11-29: Bryant Park and the library showed in the open list at 10:22 PM, and Brooklyn Diner said open until 11 PM while Google said closed"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

Read the city's free-text restroom hours and prefer Google's business hours, so closed places stop showing as open

## Why

Owner's walk on 2026-11-29: Bryant Park and the library showed in the open list at 10:22 PM, and Brooklyn Diner said open until 11 PM while Google said closed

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

### 2026-11-30 10:14:05 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["server/lib/openingHours.ts","server/features/place-toilets/routes.ts","src/lib/openHours.ts"],"completed":["City free-text hours read (86 of 101 unreadable now read), Hours unclear label, seasonal open-later only May to September, scrape's Google hours before OpenStreetMap's"],"decisions":["no new decisions"],"evidence":["At 10:22 PM Sunday the live list's Bryant Park is closed until 8 AM and the library until 10 AM; 125 hours and restroom unit tests and 24 restroom layout checks pass"],"evidence_class":"observed","next_action":"Merge, then check the restroom list at Bryant Park after dark","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0137","timestamp":"2026-11-30T10:14:05Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"2fec88f7df30a40b075b750d9ed4fbac95af138dcda91981e857dcb6685ece62","request_id":"8d3bb3eceb034cbdac30f2ca6dac3cce","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0137"} -->

Completed:
- City free-text hours read (86 of 101 unreadable now read), Hours unclear label, seasonal open-later only May to September, scrape's Google hours before OpenStreetMap's

Evidence:
- At 10:22 PM Sunday the live list's Bryant Park is closed until 8 AM and the library until 10 AM; 125 hours and restroom unit tests and 24 restroom layout checks pass

Decisions:
- no new decisions

Changed:
- server/lib/openingHours.ts
- server/features/place-toilets/routes.ts
- src/lib/openHours.ts

Blocked/uncertain:
- none

Next:
- Merge, then check the restroom list at Bryant Park after dark

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
