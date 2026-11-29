# TASK-NMA-0123 — Outage Detour Bounce

<!-- continuity:task {"acceptance":["tapping any step-free detour plays its steps, on the map or in the trip player", "a live train update while a detour plays leaves the walk where it is", "every chip under every question of every live elevator outage has steps to play", "an e2e case reproduces the bounce without the fix and passes with it, at four sizes"],"depends_on":[],"goal":"Every outage detour chip plays its steps: the walk no longer jumps back to its first question when a live train update rebuilds the line panel's notices.","id":"NMA-0123","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/208","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Walking main at 390x844 on 2026-11-29, 231 St's step-free detour jumped back to Do you need an elevator? instead of playing."} -->

- Status: active
- Owner: agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686
- Priority: P1
- Depends on: none

## Goal

Every outage detour chip plays its steps: the walk no longer jumps back to its first question when a live train update rebuilds the line panel's notices.

## Why

Walking main at 390x844 on 2026-11-29, 231 St's step-free detour jumped back to Do you need an elevator? instead of playing.

## Allowed files

- src/features/transit/OutageWalkCard.tsx, outageWalk.test.ts, e2e/line-notices.spec.ts
- checkpoints/CURRENT.md, this task record

## Human outcome

A step-free rider who picks a detour hears it to the end, even while trains move on the map.

## Scope and boundaries

- In scope:
- Out of scope:
- Dependencies/uncertainty:

## Acceptance criteria

- [ ] tapping any step-free detour plays its steps, on the map or in the trip player
- [ ] a live train update while a detour plays leaves the walk where it is
- [ ] every chip under every question of every live elevator outage has steps to play
- [ ] an e2e case reproduces the bounce without the fix and passes with it, at four sizes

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
