# TASK-NMA-0117 — Outage Walk Wording

<!-- continuity:task {"acceptance":["step-free detours are labelled From X to Y and play with no lead-in line; Stairs are fine is not offered again", "escalators ask Going in or coming out?, and after one plays only the other is offered, with nothing said", "no line says our data can't tell which entrance it is; station and street names are written in full", "unit tests assert the exact sentences and labels for 161 St and 125 St; e2e checks them at four sizes"],"depends_on":[],"goal":"Fix the outage walks' wording the owner reviewed: detours labelled by where they start and go, no repeated lead-in or stairs chip, escalators asked Going in or Coming out, no unsure line, names in full.","id":"NMA-0117","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/208","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"The owner reviewed the live elevator and escalator walks on 2026-11-29 and approved these fixes."} -->

- Status: active
- Owner: agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686
- Priority: P1
- Depends on: none

## Goal

Fix the outage walks' wording the owner reviewed: detours labelled by where they start and go, no repeated lead-in or stairs chip, escalators asked Going in or Coming out, no unsure line, names in full.

## Why

The owner reviewed the live elevator and escalator walks on 2026-11-29 and approved these fixes.

## Allowed files

- src/features/transit/outageWalk.ts, OutageWalkCard.tsx and their tests
- one opt-in field in src/features/transit/ask/AskWalk.tsx (told the walk-builder session)
- e2e/line-notices.spec.ts, checkpoints/CURRENT.md, this task record

## Human outcome

A rider picks the detour that starts where they are, and an escalator rider hears only the way they asked for.

## Scope and boundaries

- In scope:
- Out of scope:
- Dependencies/uncertainty:

## Acceptance criteria

- [ ] step-free detours are labelled From X to Y and play with no lead-in line; Stairs are fine is not offered again
- [ ] escalators ask Going in or coming out?, and after one plays only the other is offered, with nothing said
- [ ] no line says our data can't tell which entrance it is; station and street names are written in full
- [ ] unit tests assert the exact sentences and labels for 161 St and 125 St; e2e checks them at four sizes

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

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
