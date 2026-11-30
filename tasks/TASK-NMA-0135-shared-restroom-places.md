# TASK-NMA-0135 — Shared Restroom Places

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Show places from the shared Google Maps scrape that we do not have, such as the Jollibee at 1500 Broadway in Times Square, with guesses labelled Likely has a restroom","id":"NMA-0135","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/249","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"On the owner's 2026-11-29 walk the Times Square Jollibee they used was not in our data; a friend's Octo workspace lists it among 17,515 places and keeps updating"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

Show places from the shared Google Maps scrape that we do not have, such as the Jollibee at 1500 Broadway in Times Square, with guesses labelled Likely has a restroom

## Why

On the owner's 2026-11-29 walk the Times Square Jollibee they used was not in our data; a friend's Octo workspace lists it among 17,515 places and keeps updating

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

### 2026-11-30 07:10:07 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["server/features/place-toilets/shared.ts","src/features/restrooms/data.ts","src/features/restrooms/pick.ts"],"completed":["The server reads the shared scrape every 15 minutes and serves 7,409 places we did not have; the list labels guesses Likely has a restroom"],"decisions":["no new decisions"],"evidence":["At Times Square in the local app the list shows Jollibee, 1500 Broadway, 1 min, Likely has a restroom, and its card walks there; 27 restroom layout checks pass at four sizes; 102 restroom unit tests pass"],"evidence_class":"observed","next_action":"Merge, add OCTO_RESTROOMS_API_KEY and OCTO_RESTROOMS_WORKSPACE_ID to the live env file, check Times Square on the live site","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0135","timestamp":"2026-11-30T07:10:07Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"4d2d17adc4572d5c5f663670831ef3ac04732c03f63a3c2c47dc0913686eebd5","request_id":"5761cbadbc2342b992af6672d556c202","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0135"} -->

Completed:
- The server reads the shared scrape every 15 minutes and serves 7,409 places we did not have; the list labels guesses Likely has a restroom

Evidence:
- At Times Square in the local app the list shows Jollibee, 1500 Broadway, 1 min, Likely has a restroom, and its card walks there; 27 restroom layout checks pass at four sizes; 102 restroom unit tests pass

Decisions:
- no new decisions

Changed:
- server/features/place-toilets/shared.ts
- src/features/restrooms/data.ts
- src/features/restrooms/pick.ts

Blocked/uncertain:
- none

Next:
- Merge, add OCTO_RESTROOMS_API_KEY and OCTO_RESTROOMS_WORKSPACE_ID to the live env file, check Times Square on the live site

### 2026-11-30 07:10:41 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["docs/ARCHITECTURE.md"],"completed":["Named the two shared restroom settings in docs/ARCHITECTURE.md"],"decisions":["no new decisions"],"evidence":["The settings appear beside Octo's own in the architecture notes and both env examples"],"evidence_class":"observed","next_action":"Merge, add the two settings to the live env file, check Times Square on the live site","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0135","timestamp":"2026-11-30T07:10:41Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"951a08ed12ccde0cedcef8e09660e3f2fb9240d81d05c2f3418c3522a4b5d30e","request_id":"28b4eb2d31ed416993261668008871fb","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0135"} -->

Completed:
- Named the two shared restroom settings in docs/ARCHITECTURE.md

Evidence:
- The settings appear beside Octo's own in the architecture notes and both env examples

Decisions:
- no new decisions

Changed:
- docs/ARCHITECTURE.md

Blocked/uncertain:
- none

Next:
- Merge, add the two settings to the live env file, check Times Square on the live site

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
