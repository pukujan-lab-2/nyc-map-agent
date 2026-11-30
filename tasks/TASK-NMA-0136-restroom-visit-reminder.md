# TASK-NMA-0136 — Restroom Visit Reminder

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Ask once, after the visit, whether the rider got to use the restroom: one tap, optional chips, never at the door or after a Street view preview","id":"NMA-0136","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/249","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner, 2026-11-30: nobody knows at the door whether they will get to use it, and nobody wants a questionnaire"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

Ask once, after the visit, whether the rider got to use the restroom: one tap, optional chips, never at the door or after a Street view preview

## Why

Owner, 2026-11-30: nobody knows at the door whether they will get to use it, and nobody wants a questionnaire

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

### 2026-11-30 08:16:33 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["src/features/restrooms/visit.ts","src/features/restrooms/VisitQuestion.tsx","src/features/restrooms/RestroomOverlay.tsx","db/migrations/20261130090000_restroom_answers_no_restroom.sql"],"completed":["Arrival shows the card without a question; one reminder asks later with one tap and optional chips; the server takes no_restroom and staff_let_in"],"decisions":["no new decisions"],"evidence":["The arrival-and-reminder layout test passes at all four sizes: no question at the door, the visit remembered, the panel eleven minutes on, Used it then Had to buy sent once with paid true; 70 restroom unit tests pass"],"evidence_class":"observed","next_action":"Merge; after deploy, walk to a restroom on a phone and reopen the app ten minutes later","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0136","timestamp":"2026-11-30T08:16:33Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"2ae7becd66e2575302e16ca62e5d51031bd2a92991460325d1ee538fc8f60648","request_id":"4a95474002fb4d83a6212abbe59071ef","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0136"} -->

Completed:
- Arrival shows the card without a question; one reminder asks later with one tap and optional chips; the server takes no_restroom and staff_let_in

Evidence:
- The arrival-and-reminder layout test passes at all four sizes: no question at the door, the visit remembered, the panel eleven minutes on, Used it then Had to buy sent once with paid true; 70 restroom unit tests pass

Decisions:
- no new decisions

Changed:
- src/features/restrooms/visit.ts
- src/features/restrooms/VisitQuestion.tsx
- src/features/restrooms/RestroomOverlay.tsx
- db/migrations/20261130090000_restroom_answers_no_restroom.sql

Blocked/uncertain:
- none

Next:
- Merge; after deploy, walk to a restroom on a phone and reopen the app ten minutes later

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
