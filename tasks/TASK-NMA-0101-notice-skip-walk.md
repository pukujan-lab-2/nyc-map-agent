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

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
