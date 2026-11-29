# TASK-NMA-0118 — Ask Overview Once

<!-- continuity:task {"acceptance": ["The same walk handed over again by a live refresh never restarts it (askSequence unit test, line-notices e2e at 390x844)", "A notice's chips play in order after the overview and the walk ends after the last, with no question said", "A tap plays only that chip and the walk stops; the trip player opens only on a tap", "Elevators keep 'Do you need an elevator?'; the step-free detours play in turn"], "depends_on": [], "goal": "A walk that asks says its overview once per opening; a notice's stop chips ask nothing and play in turn, and a tap plays only one", "id": "NMA-0118", "issue_url": "https://github.com/pukujan-lab-2/nyc-map-agent/issues/208", "next_action": "open the pull request with auto-merge and let it merge", "owner": "notice-ask session", "priority": "P1", "protocol_version": "0.1.0-draft", "schema": "project-continuity.task.v1", "status": "active", "why": "The owner found the overview replaying after a chip, and changed the design so a notice's stops play by themselves with no question"} -->

- Status: active
- Owner: notice-ask session
- Priority: P1
- Depends on: none

## Goal

A walk that asks says its overview once per opening; a notice's stop chips ask nothing and play in turn, and a tap plays only one.

## Why

The line panel rebuilds its notices on every 30-second live refresh, and the shared ask player restarted on the rebuilt walk, saying the overview again. The owner also changed the design on 2026-11-29: no "Where are you going?" or "Anywhere else?" on a notice.

## Allowed files

- `src/features/transit/ask/` (the shared player and its sequence), `NoticeDiagram.tsx`, one line of `OutageWalkCard.tsx`, `server/features/agent/noticeClips.ts`, `e2e/line-notices.spec.ts`, `e2e/responsive.spec.ts`, `docs/design/notice-ask-preview.html`.

## Human outcome

A rider who opens a notice hears what changed once, then each stop's way there in turn on the map, or only the stop they tap. A walk never starts over by itself.

## Scope and boundaries

- In scope: the shared player's order of play and its restart rule.
- Out of scope: the outage walks' words and detours (the elevator session's), speech routing.
- Dependencies/uncertainty: the elevator session keeps OutageWalkCard's plan steady on its own branch; both changes can land in either order.

## Acceptance criteria

- [x] The same walk handed over again by a live refresh never restarts it (askSequence unit test, line-notices e2e at 390x844)
- [x] A notice's chips play in order after the overview and the walk ends after the last, with no question said
- [x] A tap plays only that chip and the walk stops; the trip player opens only on a tap
- [x] Elevators keep 'Do you need an elevator?'; the step-free detours play in turn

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

### 2026-11-29 17:47:11 UTC — notice-ask-session

<!-- continuity:checkpoint {"agent":"notice-ask-session","blocked":[],"changed":["src/features/transit/ask, NoticeDiagram.tsx, OutageWalkCard.tsx (one line), noticeClips.ts, e2e specs, docs/design/notice-ask-preview.html, .size-limit.json"],"completed":["The shared ask player says the overview once per opening and plays a notice's stop chips in turn with no question; a tap plays only one. Merged with main after #323"],"decisions":["no new decisions"],"evidence":["askSequence unit tests (11), all unit tests (2516), transit unit tests after the merge (302), muted line-notices and notice-map e2e on the merged build, size budgets pass"],"next_action":"Let pull request 324 merge, then walk a skip notice and the 125 St escalator on a phone past a live refresh","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0118","timestamp":"2026-11-29T17:47:11Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"6cff285c45d1368650a1baeb9d8bbd04830a419f36318e74569f57fdfcdf67fb","request_id":"09f9234e1be2499c9fe6f0d0be39ba83","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0118"} -->

Completed:
- The shared ask player says the overview once per opening and plays a notice's stop chips in turn with no question; a tap plays only one. Merged with main after #323

Evidence:
- askSequence unit tests (11), all unit tests (2516), transit unit tests after the merge (302), muted line-notices and notice-map e2e on the merged build, size budgets pass

Decisions:
- no new decisions

Changed:
- src/features/transit/ask, NoticeDiagram.tsx, OutageWalkCard.tsx (one line), noticeClips.ts, e2e specs, docs/design/notice-ask-preview.html, .size-limit.json

Blocked/uncertain:
- none

Next:
- Let pull request 324 merge, then walk a skip notice and the 125 St escalator on a phone past a live refresh

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
