# TASK-NMA-0101 — Notice Skip Walk

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"A skip notice walks to each skipped station: today's skip stays today's walk when a note adds weekend stops, every skipped stop can be picked with getting off and getting on both answered, and the map flies to each skipped station while its step is said, then back out","id":"NMA-0101","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/208","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"On the live 'Downtown 1 skips 125 St' (alert 35124) the walk listed the note's four weekend stops, never said how to reach 125 St, and the map showed the whole stretch at once"} -->

- Status: active
- Owner: agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f
- Priority: P1
- Depends on: none

## Goal

A skip notice walks to each skipped station: today's skip stays today's walk when a note adds weekend stops, every skipped stop can be picked with getting off and getting on both answered, and the map flies to each skipped station while its step is said, then back out

## Why

On the live 'Downtown 1 skips 125 St' (alert 35124) the walk listed the note's four weekend stops, never said how to reach 125 St, and the map showed the whole stretch at once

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

### 2026-11-28 19:19:12 UTC — agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f

<!-- continuity:checkpoint {"agent":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","blocked":[],"changed":["none"],"completed":["A skip notice now walks the way the approved preview does (ride past, cross over, ride back, each step's camera on its stations, When back on the skipped stations); alert 35124 walks today's 125 St skip with the MTA's 116 St and 168 St, its note's four stops said under their own dates; pull request 310 is open with auto-merge"],"decisions":["no new decisions"],"evidence":["line-notices and responsive pass locally at four sizes (183 passed, 3 skipped); type check, lint and size budgets pass; the notice walk, facts and map unit tests pass (372)"],"evidence_class":"observed","next_action":"Let pull request 310 merge, then check the walk on the live 1-line notice","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0101","timestamp":"2026-11-28T19:19:12Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"7b33f2906a752ac12a5da7138d744d8330720813ef19b31b360d9549ddb6de1f","request_id":"2ad195089aeb45bda7a2433a9607a4e8","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0101"} -->

Completed:
- A skip notice now walks the way the approved preview does (ride past, cross over, ride back, each step's camera on its stations, When back on the skipped stations); alert 35124 walks today's 125 St skip with the MTA's 116 St and 168 St, its note's four stops said under their own dates; pull request 310 is open with auto-merge

Evidence:
- line-notices and responsive pass locally at four sizes (183 passed, 3 skipped); type check, lint and size budgets pass; the notice walk, facts and map unit tests pass (372)

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let pull request 310 merge, then check the walk on the live 1-line notice

### 2026-11-28 21:34:57 UTC — agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f

<!-- continuity:checkpoint {"agent":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","blocked":[],"changed":["none"],"completed":["Rebased onto main with the escalator walk (#313); budgets measured again"],"decisions":["no new decisions"],"evidence":["Type check and size pass; transit unit tests 392 of 393 (one timed out under load average 20 and passed alone); the desktop time-buttons e2e case that failed in CI passes locally 7 of 7 with CI settings"],"next_action":"Let pull request 310 merge","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0101","timestamp":"2026-11-28T21:34:57Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"64a7556db09a212696d1ebfde084143b6ae497b43ed49cc3aa8ccdf84b1e55c0","request_id":"a611876a9e3b4579a6470fd97161def8","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0101"} -->

Completed:
- Rebased onto main with the escalator walk (#313); budgets measured again

Evidence:
- Type check and size pass; transit unit tests 392 of 393 (one timed out under load average 20 and passed alone); the desktop time-buttons e2e case that failed in CI passes locally 7 of 7 with CI settings

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let pull request 310 merge

### 2026-11-28 21:35:07 UTC — agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f

<!-- continuity:checkpoint {"agent":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","blocked":[],"changed":["none"],"completed":["Rebased onto main with the escalator walk (#313); budgets measured again"],"decisions":["no new decisions"],"evidence":["Type check and size pass; transit unit tests pass (one timed out under load and passed alone); the desktop time-buttons e2e case that failed in CI passes locally 7 of 7 with CI settings"],"next_action":"Let pull request 310 merge","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0101","timestamp":"2026-11-28T21:35:07Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"e591a2214c2563af039176e7f658be4176276ad2b4138438f444ba683d8f0924","request_id":"5c441d2c997b461a94a9aea9d9ada94f","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0101"} -->

Completed:
- Rebased onto main with the escalator walk (#313); budgets measured again

Evidence:
- Type check and size pass; transit unit tests pass (one timed out under load and passed alone); the desktop time-buttons e2e case that failed in CI passes locally 7 of 7 with CI settings

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let pull request 310 merge

### 2026-11-28 21:35:17 UTC — agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f

<!-- continuity:checkpoint {"agent":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","blocked":[],"changed":["none"],"completed":["Rebased onto main with the escalator walk (#313); budgets measured again"],"decisions":["no new decisions"],"evidence":["Type check and size pass; transit unit tests pass (one timed out under load and passed alone); the desktop time-buttons e2e case that failed in CI passes locally 7 of 7 with CI settings"],"next_action":"Let pull request 310 merge","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0101","timestamp":"2026-11-28T21:35:17Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"e591a2214c2563af039176e7f658be4176276ad2b4138438f444ba683d8f0924","request_id":"edef14cfa3e7485c9f37b615050a574f","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0101"} -->

Completed:
- Rebased onto main with the escalator walk (#313); budgets measured again

Evidence:
- Type check and size pass; transit unit tests pass (one timed out under load and passed alone); the desktop time-buttons e2e case that failed in CI passes locally 7 of 7 with CI settings

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let pull request 310 merge

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
