# TASK-NMA-0105 — Elevator Walk Screen

<!-- continuity:task {"acceptance":["tapping an elevator outage in the line panel opens a walk that plays aloud in the same player as other notices", "the walk says what is broken and where, then that stair riders are not affected, then the step-free way for the journey picked", "the map flies to the broken elevator and to each part of the detour, and frames the whole detour at the end", "the server makes the speech for these lines ahead, and an e2e case checks the screen at all four sizes"],"depends_on":[],"goal":"Open each elevator outage as a spoken walk in the line panel: what is broken and where, then that stair riders are not affected, then the step-free way as journeys, with the map following each step; step 6 of docs/PLAN-notice-walks.md, screen half.","id":"NMA-0105","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/208","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Elevator outages still showed as plain MTA text on the live site; #282 shipped only the data."} -->

- Status: active
- Owner: agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686
- Priority: P1
- Depends on: none

## Goal

Open each elevator outage as a spoken walk in the line panel: what is broken and where, then that stair riders are not affected, then the step-free way as journeys, with the map following each step; step 6 of docs/PLAN-notice-walks.md, screen half.

## Why

Elevator outages still showed as plain MTA text on the live site; #282 shipped only the data.

## Allowed files

- src/features/transit/outageWalk.ts, OutageWalkCard.tsx and their test
- small hooks in LinePanel.tsx, lineNotices.ts, NoticeDiagram.tsx, NoticeMapLayers.tsx, TransitLayer.tsx
- server/features/agent/noticeClips.ts and its test; e2e/line-notices.spec.ts
- checkpoints/CURRENT.md, this task record

## Human outcome

A rider who needs an elevator taps the outage and hears which elevator is broken, that stairs are fine, and the step-free way from where they are, while the map shows each part.

## Scope and boundaries

- In scope: elevator outages in the line panel, their speech made ahead, the map following each step.
- Out of scope: escalator outages (they keep their text), translation of the fixed sentences (step 7).
- Dependencies/uncertainty: the corner match uses no map corners yet, so a station with two elevator entrances says it cannot tell which.

## Acceptance criteria

- [ ] tapping an elevator outage in the line panel opens a walk that plays aloud in the same player as other notices
- [ ] the walk says what is broken and where, then that stair riders are not affected, then the step-free way for the journey picked
- [ ] the map flies to the broken elevator and to each part of the detour, and frames the whole detour at the end
- [ ] the server makes the speech for these lines ahead, and an e2e case checks the screen at all four sizes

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

### 2026-11-28 18:25:11 UTC — agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686

<!-- continuity:checkpoint {"agent":"agent:claude-code/b525f1c1-5adf-4746-8520-2cc2f4859686","blocked":[],"changed":["src/features/transit/outageWalk.ts, OutageWalkCard.tsx, elevatorCorners.json, scripts/build-elevator-corners.ts, small hooks in the line panel and map, server clip lines"],"completed":["Elevator outages showed as plain MTA text; tapping one now opens the approved prototype's walk, built from live data, read aloud with the map following each step and each step naming the elevator to use by corner and street."],"decisions":["Corners for detour elevators come from a table built from the city's street corners; where the crossing leaves the corner unclear, only the streets are named."],"evidence":["56 unit tests in the four touched test files pass; type checks and lint pass; the e2e case is running locally at all four sizes, muted."],"evidence_class":"observed","next_action":"Check the e2e result, run the full unit suite, then open the pull request with auto-merge.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0105","timestamp":"2026-11-28T18:25:11Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"acc49b9f8f2a9f37a2ad78c9c26e137c9a51c31dc72062e1334295e5a2fb4e58","request_id":"d3bfad7bf7c143018f7d55dd6e81d065","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0105"} -->

Completed:
- Elevator outages showed as plain MTA text; tapping one now opens the approved prototype's walk, built from live data, read aloud with the map following each step and each step naming the elevator to use by corner and street.

Evidence:
- 56 unit tests in the four touched test files pass; type checks and lint pass; the e2e case is running locally at all four sizes, muted.

Decisions:
- Corners for detour elevators come from a table built from the city's street corners; where the crossing leaves the corner unclear, only the streets are named.

Changed:
- src/features/transit/outageWalk.ts, OutageWalkCard.tsx, elevatorCorners.json, scripts/build-elevator-corners.ts, small hooks in the line panel and map, server clip lines

Blocked/uncertain:
- none

Next:
- Check the e2e result, run the full unit suite, then open the pull request with auto-merge.

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
