# TASK-NMA-0106 — Notice Ask Walk

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"A notice opens in a smaller sheet, reads its overview once, asks where the rider is going, and plays only the stop or detour they pick; elevator outages use the same ask step","id":"NMA-0106","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/208","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"The owner approved docs/design/notice-ask-preview.html on 2026-11-28: a walk that read every case at once was long, and the line sheet hid the map"} -->

- Status: active
- Owner: agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f
- Priority: P1
- Depends on: none

## Goal

A notice opens in a smaller sheet, reads its overview once, asks where the rider is going, and plays only the stop or detour they pick; elevator outages use the same ask step

## Why

The owner approved docs/design/notice-ask-preview.html on 2026-11-28: a walk that read every case at once was long, and the line sheet hid the map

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

### 2026-11-28 20:52:50 UTC — agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f

<!-- continuity:checkpoint {"agent":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","blocked":[],"changed":["src/features/transit/ask, NoticeDiagram.tsx, OutageWalkCard.tsx, LinePanel.tsx, noticeWalk.ts, outageWalk.ts, askDraft.ts, AgentOverlay.tsx, noticeClips.ts, e2e specs"],"completed":["A notice opens in its own smaller sheet, reads its overview once, asks where the rider is going and plays only the picked stop; an elevator outage first asks 'Do you need an elevator?'; the shared player is src/features/transit/ask/AskWalk.tsx"],"decisions":["The station list and the trip picker leave the walk, as in the approved prototype; the map still draws the stretch"],"evidence":["Type check and lint pass; the transit unit tests and the speech-ahead tests pass (292), including the new step-sequence tests"],"next_action":"Run the notice e2e specs at four sizes, then open the pull request with auto-merge","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0106","timestamp":"2026-11-28T20:52:50Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"a55b9b350f6196095ab75b9767665723cf492ee3a437e986d70ac9621f6c9942","request_id":"cf34fde07b624cf881a21ef07f91ba2d","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0106"} -->

Completed:
- A notice opens in its own smaller sheet, reads its overview once, asks where the rider is going and plays only the picked stop; an elevator outage first asks 'Do you need an elevator?'; the shared player is src/features/transit/ask/AskWalk.tsx

Evidence:
- Type check and lint pass; the transit unit tests and the speech-ahead tests pass (292), including the new step-sequence tests

Decisions:
- The station list and the trip picker leave the walk, as in the approved prototype; the map still draws the stretch

Changed:
- src/features/transit/ask, NoticeDiagram.tsx, OutageWalkCard.tsx, LinePanel.tsx, noticeWalk.ts, outageWalk.ts, askDraft.ts, AgentOverlay.tsx, noticeClips.ts, e2e specs

Blocked/uncertain:
- none

Next:
- Run the notice e2e specs at four sizes, then open the pull request with auto-merge

### 2026-11-28 21:05:27 UTC — agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f

<!-- continuity:checkpoint {"agent":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","blocked":[],"changed":["LinePanel.tsx, e2e/line-notices.spec.ts"],"completed":["A notice picked for an answer stays in the line's list until tapped; the e2e language and walk-chunk waits fixed"],"decisions":["Hybrid playback for alternatives that leave the station waits: there is no notice-to-trip function yet (pull request 314 only plays planned trips)"],"evidence":["First local e2e run: 33 passed, 6 failed (the Lines-list case at four sizes, the language case, one load timeout); each cause fixed, rerun in progress"],"next_action":"Finish the local e2e rerun, then open the pull request with auto-merge once pull request 310 merges","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0106","timestamp":"2026-11-28T21:05:27Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"f77a4f1197e6aedb9ef422afb2ec47aadaf4ba8f1cb934a833616b90ff44840a","request_id":"0b4ae4ddf8324b57b2be4fd722017e88","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0106"} -->

Completed:
- A notice picked for an answer stays in the line's list until tapped; the e2e language and walk-chunk waits fixed

Evidence:
- First local e2e run: 33 passed, 6 failed (the Lines-list case at four sizes, the language case, one load timeout); each cause fixed, rerun in progress

Decisions:
- Hybrid playback for alternatives that leave the station waits: there is no notice-to-trip function yet (pull request 314 only plays planned trips)

Changed:
- LinePanel.tsx, e2e/line-notices.spec.ts

Blocked/uncertain:
- none

Next:
- Finish the local e2e rerun, then open the pull request with auto-merge once pull request 310 merges

### 2026-11-28 21:40:36 UTC — agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f

<!-- continuity:checkpoint {"agent":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","blocked":[],"changed":["OutageWalkCard.tsx, outageWalk.ts (two types exported), e2e/line-notices.spec.ts, .size-limit.json"],"completed":["Rebased onto pull request 310 and main with the escalator walk (#313); outage walks now play main's ask tree (elevator and escalator) through the shared AskWalk player"],"decisions":["Main's outageWalk.ts is the source for outage questions and trip legs; the shared player only adapts it"],"evidence":["Type check, lint and size pass; unit tests 917 passed"],"next_action":"Finish the e2e run at four sizes, then open the pull request with auto-merge once pull request 310 merges","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0106","timestamp":"2026-11-28T21:40:36Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"f7c83371f8d2bd01bec9a43fccb8afa1d38c952399f20fe16f6946446a97fc36","request_id":"09d463fb39bb45a585fec509fb91cbde","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0106"} -->

Completed:
- Rebased onto pull request 310 and main with the escalator walk (#313); outage walks now play main's ask tree (elevator and escalator) through the shared AskWalk player

Evidence:
- Type check, lint and size pass; unit tests 917 passed

Decisions:
- Main's outageWalk.ts is the source for outage questions and trip legs; the shared player only adapts it

Changed:
- OutageWalkCard.tsx, outageWalk.ts (two types exported), e2e/line-notices.spec.ts, .size-limit.json

Blocked/uncertain:
- none

Next:
- Finish the e2e run at four sizes, then open the pull request with auto-merge once pull request 310 merges

### 2026-11-28 22:00:37 UTC — agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f

<!-- continuity:checkpoint {"agent":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","blocked":[],"changed":["none"],"completed":["Pull request 316 is open with auto-merge; it lands after pull request 310"],"decisions":["no new decisions"],"evidence":["Locally, muted with a silent voice: line-notices, notice-map and responsive pass at four sizes (197 passed, 3 skipped, none retried); type check, lint, size and unit tests (917) pass"],"next_action":"Let pull request 316 merge after 310, then play detours that leave the station through playNoticeTrip once pull request 315 is on main","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0106","timestamp":"2026-11-28T22:00:37Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"4dcdeaaf529a66c51a616b723a415b1880ef28b21275c0b8f04e56703029583c","request_id":"8f30fb06da7645e9a4c9b5837cebadc7","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0106"} -->

Completed:
- Pull request 316 is open with auto-merge; it lands after pull request 310

Evidence:
- Locally, muted with a silent voice: line-notices, notice-map and responsive pass at four sizes (197 passed, 3 skipped, none retried); type check, lint, size and unit tests (917) pass

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let pull request 316 merge after 310, then play detours that leave the station through playNoticeTrip once pull request 315 is on main

### 2026-11-28 22:43:18 UTC — agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f

<!-- continuity:checkpoint {"agent":"agent:claude-code/49eafa85-0865-4394-a41e-dc905b4c6d7f","blocked":[],"changed":["none"],"completed":["Pull request 316 rebased onto pull request 310 and main with the live call (#302)"],"decisions":["no new decisions"],"evidence":["Type check and size pass; unit tests 928 passed; the branch merges cleanly with main"],"next_action":"Let pull request 316 merge after 310, then play detours that leave the station through playNoticeTrip once pull request 315 is on main","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0106","timestamp":"2026-11-28T22:43:18Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"002a34f8631530c83116b0216c969d1486e40b9a88cf0a1b6efdb336bfc2d4eb","request_id":"af4505c042c14468ac937a9f0558fecc","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0106"} -->

Completed:
- Pull request 316 rebased onto pull request 310 and main with the live call (#302)

Evidence:
- Type check and size pass; unit tests 928 passed; the branch merges cleanly with main

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let pull request 316 merge after 310, then play detours that leave the station through playNoticeTrip once pull request 315 is on main

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
