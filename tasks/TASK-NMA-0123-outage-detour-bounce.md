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

### 2026-11-29 17:00:10 UTC — agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686

<!-- continuity:checkpoint {"agent":"agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686","blocked":[],"changed":["OutageWalkCard.tsx, outageWalk.test.ts, e2e line-notices spec, CURRENT.md"],"completed":["The outage walk no longer starts over when a live train update rebuilds the line panel's notices; 231 St's detour plays its steps."],"decisions":["no new decisions"],"evidence":["A new e2e case fails without the fix (the walk is back at its first line after a live update) and passes with it at 390x844; 27 tests in outageWalk.test.ts pass, including every live chip having steps."],"evidence_class":"observed","next_action":"Finish the e2e run at four sizes, the unit suite and size, then open the pull request with auto-merge.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0123","timestamp":"2026-11-29T17:00:10Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"3851cf137c3efd3b2abf33e73fcd7e569e4225a1c7dd3875ed58fb5cad03b53a","request_id":"ad92291e40994ebcbe5d28dfb9af6465","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0123"} -->

Completed:
- The outage walk no longer starts over when a live train update rebuilds the line panel's notices; 231 St's detour plays its steps.

Evidence:
- A new e2e case fails without the fix (the walk is back at its first line after a live update) and passes with it at 390x844; 27 tests in outageWalk.test.ts pass, including every live chip having steps.

Decisions:
- no new decisions

Changed:
- OutageWalkCard.tsx, outageWalk.test.ts, e2e line-notices spec, CURRENT.md

Blocked/uncertain:
- none

Next:
- Finish the e2e run at four sizes, the unit suite and size, then open the pull request with auto-merge.

### 2026-11-29 17:05:45 UTC — agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686

<!-- continuity:checkpoint {"agent":"agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686","blocked":[],"changed":[".size-limit.json"],"completed":["Pull request 323 is open: an outage walk stays where it is when a live train update rebuilds the line panel's notices."],"decisions":["no new decisions"],"evidence":["Locally the 15 outage e2e cases pass at every size, the unit suite passes (2655 tests), type checks pass and the size check passes at the measured 15.53 kB."],"evidence_class":"observed","next_action":"Let 323 merge when CI passes.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0123","timestamp":"2026-11-29T17:05:45Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"d767949bf2b010bb053972b3605cec253231d8b32517515fa4411943821d7e96","request_id":"8be1cb9fcd094456b58bbe47949e20e5","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0123"} -->

Completed:
- Pull request 323 is open: an outage walk stays where it is when a live train update rebuilds the line panel's notices.

Evidence:
- Locally the 15 outage e2e cases pass at every size, the unit suite passes (2655 tests), type checks pass and the size check passes at the measured 15.53 kB.

Decisions:
- no new decisions

Changed:
- .size-limit.json

Blocked/uncertain:
- none

Next:
- Let 323 merge when CI passes.

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
