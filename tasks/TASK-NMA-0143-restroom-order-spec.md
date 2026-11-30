# TASK-NMA-0143 — Restroom Order Spec

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"The restroom list does what its heading says: open now, nearest first; specified in the PDD and checked by metamorphic tests and a hidden holdout","id":"NMA-0143","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/249","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner, Elmhurst, 2026-11-30: a 16-minute station came before a 1-minute playground, and open places read Hours may have changed"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

The restroom list does what its heading says: open now, nearest first; specified in the PDD and checked by metamorphic tests and a hidden holdout

## Why

Owner, Elmhurst, 2026-11-30: a 16-minute station came before a 1-minute playground, and open places read Hours may have changed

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

### 2026-11-30 15:40:20 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["docs/PDD.md","src/features/restrooms/pick.ts","src/features/restrooms/data.ts","src/features/restrooms/layers.ts","server/features/agent/services.ts"],"completed":["Restroom list order specified in the PDD and rebuilt to it; lists refetched every 5 minutes; the chat ranks the same way"],"decisions":["no new decisions"],"evidence":["The hidden holdout's 25 cases pass, 8 metamorphic relations hold over 300 generated lists, 24 restroom layout checks pass at four sizes, and the local app in Elmhurst lists the open places nearest first: library 3 min, Moore Homestead 8, Macy's 12"],"evidence_class":"observed","next_action":"Merge, then open the list in Elmhurst","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0143","timestamp":"2026-11-30T15:40:20Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"728745c53953854e6a41649e67b488c31f43bec717da5c7ee08175f1f42c8722","request_id":"36e01bb379e54dee8d3229289808e34f","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0143"} -->

Completed:
- Restroom list order specified in the PDD and rebuilt to it; lists refetched every 5 minutes; the chat ranks the same way

Evidence:
- The hidden holdout's 25 cases pass, 8 metamorphic relations hold over 300 generated lists, 24 restroom layout checks pass at four sizes, and the local app in Elmhurst lists the open places nearest first: library 3 min, Moore Homestead 8, Macy's 12

Decisions:
- no new decisions

Changed:
- docs/PDD.md
- src/features/restrooms/pick.ts
- src/features/restrooms/data.ts
- src/features/restrooms/layers.ts
- server/features/agent/services.ts

Blocked/uncertain:
- none

Next:
- Merge, then open the list in Elmhurst

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
