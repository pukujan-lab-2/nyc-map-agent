# TASK-NMA-0138 — Walk Banner Turns

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"The walk banner says the turn and names the place at the end; landmark hints only within 400 m; clean photo credits","id":"NMA-0138","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/327","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner's walk on 2026-11-29: the banner said Walk toward Chrysler Building, 690 m away, for a 170 m walk, with a raw wiki photo credit"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

The walk banner says the turn and names the place at the end; landmark hints only within 400 m; clean photo credits

## Why

Owner's walk on 2026-11-29: the banner said Walk toward Chrysler Building, 690 m away, for a 170 m walk, with a raw wiki photo credit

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

### 2026-11-30 10:16:54 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["src/features/liveview/RouteGuide.tsx","src/features/liveview/checkpoints.ts","src/lib/guide/photoCredit.ts"],"completed":["Walk banner says the turn and Arrive at the place; landmark hints within 400 m; photo credits cleaned"],"decisions":["no new decisions"],"evidence":["The walking guidance layout test shows Turn slight left, In 150 m, and Times Square ahead in 250 m, Photo: Terabass, at 390 and 1280 px; 38 guide and walk unit tests pass, including 11 real credits"],"evidence_class":"observed","next_action":"Merge, then walk a restroom route on a phone","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0138","timestamp":"2026-11-30T10:16:54Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"b747498317ecb8015b2e481802c426328b6fddbed0f32bb5565b771810872ecd","request_id":"d35e1f805ad14e458faa1afec1b0c734","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0138"} -->

Completed:
- Walk banner says the turn and Arrive at the place; landmark hints within 400 m; photo credits cleaned

Evidence:
- The walking guidance layout test shows Turn slight left, In 150 m, and Times Square ahead in 250 m, Photo: Terabass, at 390 and 1280 px; 38 guide and walk unit tests pass, including 11 real credits

Decisions:
- no new decisions

Changed:
- src/features/liveview/RouteGuide.tsx
- src/features/liveview/checkpoints.ts
- src/lib/guide/photoCredit.ts

Blocked/uncertain:
- none

Next:
- Merge, then walk a restroom route on a phone

### 2026-11-30 10:55:03 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged main (the hours fix) into the walk banner branch"],"decisions":["no new decisions"],"evidence":["Guide and walk unit tests pass after the merge; only checkpoints/CURRENT.md conflicted and both entries are kept"],"evidence_class":"observed","next_action":"Merge, then walk a restroom route on a phone","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0138","timestamp":"2026-11-30T10:55:03Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"5aaa6f3fbddc83b1d99df323f9ac968723c29c7cbe88e530a9070af3b12a2901","request_id":"da5bcbc7445246f1ab9de7fb55c78c34","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0138"} -->

Completed:
- Merged main (the hours fix) into the walk banner branch

Evidence:
- Guide and walk unit tests pass after the merge; only checkpoints/CURRENT.md conflicted and both entries are kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then walk a restroom route on a phone

### 2026-11-30 11:55:21 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into fix/walk-headline"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept"],"evidence_class":"observed","next_action":"Merge, then walk a restroom route on a phone","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0138","timestamp":"2026-11-30T11:55:21Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"7fdc61241146615b7d281c45036924a6d55d61d327aac74364d5ff9633874580","request_id":"433cb915eca649138a5d04c2b85ec130","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0138"} -->

Completed:
- Merged the latest main into fix/walk-headline

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then walk a restroom route on a phone

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
