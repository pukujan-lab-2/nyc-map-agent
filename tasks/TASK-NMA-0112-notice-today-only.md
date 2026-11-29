# TASK-NMA-0112 — Notice Today Only

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"A notice's walk says only what applies today: a note's own dates and stops stay out of it, and the ask chips are today's skipped stops","id":"NMA-0112","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/208","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner, 2026-11-29: the live 'Downtown 1 skips 125 St' (alert 35124) read its note's December weekends, which have nothing to do with today"} -->

- Status: active
- Owner: agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f
- Priority: P1
- Depends on: none

## Goal

A notice's walk says only what applies today: a note's own dates and stops stay out of it, and the ask chips are today's skipped stops

## Why

Owner, 2026-11-29: the live 'Downtown 1 skips 125 St' (alert 35124) read its note's December weekends, which have nothing to do with today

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

### 2026-11-29 06:44:18 UTC — agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f

<!-- continuity:checkpoint {"agent":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","blocked":[],"changed":["none"],"completed":["A notice's walk leaves out a note's own dates (alert 35124's December weekends); committed on fix/notice-today-only, no pull request yet by the owner's hold"],"decisions":["Chip wording, Somewhere else and Coming up wait for the owner's final list"],"evidence":["Type check, lint, size and unit tests (970) pass; every dated note in the saved feed (9 of 9) is a notice of its own"],"next_action":"Wait for the owner's final list, then open one pull request","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0112","timestamp":"2026-11-29T06:44:18Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"37dab52627998f3caf341f6b72b9406f750e72e547103525f45c57f226a81648","request_id":"c862c6a1250241c081938363b3f2db07","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0112"} -->

Completed:
- A notice's walk leaves out a note's own dates (alert 35124's December weekends); committed on fix/notice-today-only, no pull request yet by the owner's hold

Evidence:
- Type check, lint, size and unit tests (970) pass; every dated note in the saved feed (9 of 9) is a notice of its own

Decisions:
- Chip wording, Somewhere else and Coming up wait for the owner's final list

Changed:
- none

Blocked/uncertain:
- none

Next:
- Wait for the owner's final list, then open one pull request

### 2026-11-29 07:15:06 UTC — agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f

<!-- continuity:checkpoint {"agent":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","blocked":[],"changed":["none"],"completed":["Pull request 322 is open with auto-merge: today-only overview with the MTA's tips once, To <stop> chips only, no Somewhere else, the shuttle following the MTA's plan, and directions read from the rider's stop"],"decisions":["no new decisions"],"evidence":["Live feed 2026-11-29: skip notices 77 of 79 correct (48 before), shuttle 8 of 14 complete; type check, lint, size and unit tests (2506) pass"],"next_action":"Let pull request 322 merge; then the E's Jamaica Center-bound skip and the 7's 74 St chip","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0112","timestamp":"2026-11-29T07:15:06Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"8fd2905f56c05ce5531a05bcba6873fd95d4b6dbcd843c8d05c7bd9d1f2bf24e","request_id":"36e955e2f96d49e3b9b1780cfe34138f","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0112"} -->

Completed:
- Pull request 322 is open with auto-merge: today-only overview with the MTA's tips once, To <stop> chips only, no Somewhere else, the shuttle following the MTA's plan, and directions read from the rider's stop

Evidence:
- Live feed 2026-11-29: skip notices 77 of 79 correct (48 before), shuttle 8 of 14 complete; type check, lint, size and unit tests (2506) pass

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let pull request 322 merge; then the E's Jamaica Center-bound skip and the 7's 74 St chip

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
