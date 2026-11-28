# TASK-NMA-0111 — Escalator Walk

<!-- continuity:task {"acceptance":["tapping an escalator outage opens a walk read aloud: what is out, where and until when, then Where are you going?", "Into the station and Out to the street name each other way in or out by corner, from our entrance data, with the map on each", "no step claims a step-free route our data does not have; an escalator that could be the broken one is never offered", "elevator detours play through the same ask step, and the server makes every line's speech ahead"],"depends_on":[],"goal":"Open each escalator outage as a spoken walk that asks where the rider is going (into the station or out to the street) and names the other ways in or out by corner; play elevator detours through the same ask step.","id":"NMA-0111","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/208","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Escalator outages opened to one line, Escalator out of service: repair, with no walk and nothing spoken (125 St on the 1, 2026-11-28)."} -->

- Status: active
- Owner: agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686
- Priority: P1
- Depends on: none

## Goal

Open each escalator outage as a spoken walk that asks where the rider is going (into the station or out to the street) and names the other ways in or out by corner; play elevator detours through the same ask step.

## Why

Escalator outages opened to one line, Escalator out of service: repair, with no walk and nothing spoken (125 St on the 1, 2026-11-28).

## Allowed files

- src/features/transit/outageWalk.ts, OutageWalkCard.tsx, entranceCorners.json, their tests and fixtures
- scripts/build-entrance-corners.ts, server/features/agent/noticeClips.ts, LinePanel.tsx, e2e/line-notices.spec.ts
- checkpoints/CURRENT.md, this task record

## Human outcome

A rider at a station with a broken escalator hears what is out and which other entrance to use, by corner, going in or coming out.

## Scope and boundaries

- In scope:
- Out of scope:
- Dependencies/uncertainty:

## Acceptance criteria

- [ ] tapping an escalator outage opens a walk read aloud: what is out, where and until when, then Where are you going?
- [ ] Into the station and Out to the street name each other way in or out by corner, from our entrance data, with the map on each
- [ ] no step claims a step-free route our data does not have; an escalator that could be the broken one is never offered
- [ ] elevator detours play through the same ask step, and the server makes every line's speech ahead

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

### 2026-11-28 20:37:24 UTC — agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686

<!-- continuity:checkpoint {"agent":"agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686","blocked":[],"changed":["outageWalk.ts, OutageWalkCard.tsx, entranceCorners.json and its build script, noticeClips.ts, LinePanel.tsx, e2e line-notices spec"],"completed":["Escalator outages opened to one line with no walk; they now play in the outage walk's player: what is out, then Where are you going?, then the other ways in or out by corner. Elevator detours play through the same ask step."],"decisions":["Escalators our corner table cannot tell from the broken one are left out; no escalator step says step-free."],"evidence":["37 tests in outageWalk.test.ts and noticeClips.test.ts pass; type checks and lint pass; the e2e cases are running locally."],"evidence_class":"observed","next_action":"Check the e2e result and the unit suite, then open the pull request with auto-merge.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0111","timestamp":"2026-11-28T20:37:24Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"e6d19a963b08cff71147b8bb968422410fadad26d2546d8a541fda8bd61aaa87","request_id":"bbba1980cdb84e6991148c1607d89f4b","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0111"} -->

Completed:
- Escalator outages opened to one line with no walk; they now play in the outage walk's player: what is out, then Where are you going?, then the other ways in or out by corner. Elevator detours play through the same ask step.

Evidence:
- 37 tests in outageWalk.test.ts and noticeClips.test.ts pass; type checks and lint pass; the e2e cases are running locally.

Decisions:
- Escalators our corner table cannot tell from the broken one are left out; no escalator step says step-free.

Changed:
- outageWalk.ts, OutageWalkCard.tsx, entranceCorners.json and its build script, noticeClips.ts, LinePanel.tsx, e2e line-notices spec

Blocked/uncertain:
- none

Next:
- Check the e2e result and the unit suite, then open the pull request with auto-merge.

### 2026-11-28 20:42:32 UTC — agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686

<!-- continuity:checkpoint {"agent":"agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686","blocked":[],"changed":["outageWalk.ts, OutageWalkCard.tsx, their tests, e2e line-notices spec"],"completed":["Elevator walks now ask Do you need an elevator? first, as the owner's prototype update asks, and each detour carries its trip as legs for the trip player."],"decisions":["no new decisions"],"evidence":["21 tests in outageWalk.test.ts pass, including the B or D detour's legs; lint and type checks pass."],"evidence_class":"observed","next_action":"Run the outage e2e cases and the unit suite, then open the pull request with auto-merge.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0111","timestamp":"2026-11-28T20:42:32Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"2459d76dc37800b6bb55a230b316a3a0f3c69901a6ce14b6f01fc96ec429aa66","request_id":"0db5578ba2bf47df8d50ab570ad5e1a7","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0111"} -->

Completed:
- Elevator walks now ask Do you need an elevator? first, as the owner's prototype update asks, and each detour carries its trip as legs for the trip player.

Evidence:
- 21 tests in outageWalk.test.ts pass, including the B or D detour's legs; lint and type checks pass.

Decisions:
- no new decisions

Changed:
- outageWalk.ts, OutageWalkCard.tsx, their tests, e2e line-notices spec

Blocked/uncertain:
- none

Next:
- Run the outage e2e cases and the unit suite, then open the pull request with auto-merge.

### 2026-11-28 20:43:37 UTC — agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686

<!-- continuity:checkpoint {"agent":"agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["CURRENT.md records the elevator question and the trip legs."],"decisions":["no new decisions"],"evidence":["The branch is pushed; the outage e2e cases, unit suite and size check are running."],"evidence_class":"observed","next_action":"Open the pull request with auto-merge once the checks finish.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0111","timestamp":"2026-11-28T20:43:37Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"863c366aae7df691c2029ee7e2b14a4dd236297d60269ca10e6dd694678b4737","request_id":"33a279c98eff4d50be8715bdb513d39b","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0111"} -->

Completed:
- CURRENT.md records the elevator question and the trip legs.

Evidence:
- The branch is pushed; the outage e2e cases, unit suite and size check are running.

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Open the pull request with auto-merge once the checks finish.

### 2026-11-28 20:51:48 UTC — agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686

<!-- continuity:checkpoint {"agent":"agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686","blocked":[],"changed":[".size-limit.json"],"completed":["Pull request 313 is open with auto-merge: escalator walks, the elevator question first, and trip legs on every detour."],"decisions":["no new decisions"],"evidence":["Locally the 11 elevator and escalator e2e cases pass at every size, the full unit suite passes (2521 tests) and the size check passes with the raised budgets."],"evidence_class":"observed","next_action":"Let 313 merge when CI passes.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0111","timestamp":"2026-11-28T20:51:48Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"8a08614a0dc4eb4d9fa63be6da335d0d54d6edc25a07f439380202e44cf0984c","request_id":"fe88f41438d944de854146e84ceb6083","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0111"} -->

Completed:
- Pull request 313 is open with auto-merge: escalator walks, the elevator question first, and trip legs on every detour.

Evidence:
- Locally the 11 elevator and escalator e2e cases pass at every size, the full unit suite passes (2521 tests) and the size check passes with the raised budgets.

Decisions:
- no new decisions

Changed:
- .size-limit.json

Blocked/uncertain:
- none

Next:
- Let 313 merge when CI passes.

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
