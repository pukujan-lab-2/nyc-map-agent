# TASK-NMA-0144 — Sheet Light Text

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Text on the dark glass sheet reads in every theme, at least 4.5:1","id":"NMA-0144","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/249","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner, 2026-11-30: in a light theme the restroom list's grey lines were unreadable"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

Text on the dark glass sheet reads in every theme, at least 4.5:1

## Why

Owner, 2026-11-30: in a light theme the restroom list's grey lines were unreadable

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

### 2026-11-30 15:52:05 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["src/components/task-screens.css","src/features/restrooms/RestroomPick.tsx","src/features/restrooms/RestroomPlace.tsx","e2e/responsive.spec.ts"],"completed":["Sheet text uses dark-glass colours in every theme; light themes get nearly solid glass; contrast check in the restroom pick layout test"],"decisions":["no new decisions"],"evidence":["In the local app in the ivory theme the restroom row's grey line measures rgb(184,192,204) on a 90% glass over the pale map, about 7.8:1; before it was rgb(107,106,102) on 55% glass; screenshots before and after"],"evidence_class":"observed","next_action":"Full screen layout run, then open the pull request","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0144","timestamp":"2026-11-30T15:52:05Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"5fd7e9947994e520d19ab006915b8328f22241f7dd7453e36a24d4d9d87a5817","request_id":"8e36ef1030b540c49f9b62d4cc8585f7","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0144"} -->

Completed:
- Sheet text uses dark-glass colours in every theme; light themes get nearly solid glass; contrast check in the restroom pick layout test

Evidence:
- In the local app in the ivory theme the restroom row's grey line measures rgb(184,192,204) on a 90% glass over the pale map, about 7.8:1; before it was rgb(107,106,102) on 55% glass; screenshots before and after

Decisions:
- no new decisions

Changed:
- src/components/task-screens.css
- src/features/restrooms/RestroomPick.tsx
- src/features/restrooms/RestroomPlace.tsx
- e2e/responsive.spec.ts

Blocked/uncertain:
- none

Next:
- Full screen layout run, then open the pull request

### 2026-11-30 16:12:57 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into fix/restroom-sheet-light-text"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept"],"evidence_class":"observed","next_action":"Merge, then look at the restroom list in a light theme","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0144","timestamp":"2026-11-30T16:12:57Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"c3bba767dafa4ecc922d0149a162eb2504832f34d704dbfed8117c16a338734e","request_id":"1a132e0e84934fd4ba89ce1f9cf49a08","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0144"} -->

Completed:
- Merged the latest main into fix/restroom-sheet-light-text

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then look at the restroom list in a light theme

### 2026-11-30 16:46:07 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into fix/restroom-sheet-light-text"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept"],"evidence_class":"observed","next_action":"Merge, then look at the restroom list in a light theme","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0144","timestamp":"2026-11-30T16:46:07Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"c3bba767dafa4ecc922d0149a162eb2504832f34d704dbfed8117c16a338734e","request_id":"6690097f50dd47b59abed17cb2bcb548","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0144"} -->

Completed:
- Merged the latest main into fix/restroom-sheet-light-text

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then look at the restroom list in a light theme

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
