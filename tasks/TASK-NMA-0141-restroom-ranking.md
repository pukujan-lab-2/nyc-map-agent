# TASK-NMA-0141 — Restroom Ranking

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Rank restrooms by walk with free public and rider-confirmed ones nearer and guesses further; places riders could not use drop below the unknowns","id":"NMA-0141","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/249","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner, 2026-11-30: how does it rank the best choices? Near Times Square the twenty nearest were all guesses"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

Rank restrooms by walk with free public and rider-confirmed ones nearer and guesses further; places riders could not use drop below the unknowns

## Why

Owner, 2026-11-30: how does it rank the best choices? Near Times Square the twenty nearest were all guesses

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

### 2026-11-30 10:44:29 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["src/features/restrooms/pick.ts","src/features/restrooms/data.ts","src/features/restrooms/RestroomPick.tsx"],"completed":["Restrooms rank by walk adjusted for free public, rider-confirmed and guessed; reported places below the unknowns; the twenty shown chosen the same way"],"decisions":["no new decisions"],"evidence":["24 restroom layout checks pass at four sizes, with Fulton Center (free, confirmed two days ago) first in the full list; 42 restroom unit tests pass, including a guess next door ranking after a station restroom three minutes away"],"evidence_class":"observed","next_action":"Merge, then open the list at Times Square","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0141","timestamp":"2026-11-30T10:44:29Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"082e0ad39c471269719343ffebd6ee4daddd961a27544577b138719abcf035b7","request_id":"39d0c8e688134a60adaa00d949a6b105","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0141"} -->

Completed:
- Restrooms rank by walk adjusted for free public, rider-confirmed and guessed; reported places below the unknowns; the twenty shown chosen the same way

Evidence:
- 24 restroom layout checks pass at four sizes, with Fulton Center (free, confirmed two days ago) first in the full list; 42 restroom unit tests pass, including a guess next door ranking after a station restroom three minutes away

Decisions:
- no new decisions

Changed:
- src/features/restrooms/pick.ts
- src/features/restrooms/data.ts
- src/features/restrooms/RestroomPick.tsx

Blocked/uncertain:
- none

Next:
- Merge, then open the list at Times Square

### 2026-11-30 10:44:40 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["src/features/restrooms/pick.ts","src/features/restrooms/data.ts","src/features/restrooms/RestroomPick.tsx"],"completed":["Restrooms rank by walk adjusted for free public, rider-confirmed and guessed; reported places below the unknowns; merged with the hours fix"],"decisions":["no new decisions"],"evidence":["24 restroom layout checks pass at four sizes, with Fulton Center (free, confirmed two days ago) first in the full list; restroom unit tests pass after the merge"],"evidence_class":"observed","next_action":"Merge, then open the list at Times Square","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0141","timestamp":"2026-11-30T10:44:40Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"433080c60fdae89b7d7c7e90c1c2f68d5bd244bbf5fcfbf69a1f02d3796f7970","request_id":"8473fd83916a4babaaa158ae379480ae","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0141"} -->

Completed:
- Restrooms rank by walk adjusted for free public, rider-confirmed and guessed; reported places below the unknowns; merged with the hours fix

Evidence:
- 24 restroom layout checks pass at four sizes, with Fulton Center (free, confirmed two days ago) first in the full list; restroom unit tests pass after the merge

Decisions:
- no new decisions

Changed:
- src/features/restrooms/pick.ts
- src/features/restrooms/data.ts
- src/features/restrooms/RestroomPick.tsx

Blocked/uncertain:
- none

Next:
- Merge, then open the list at Times Square

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
