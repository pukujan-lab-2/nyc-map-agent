# TASK-NMA-0124 — Notice No Meta Lines

<!-- continuity:task {"acceptance": ["No pattern in walkPatterns.ts talks about the notice or our data", "Every sentence of every walk in the saved feed passes the same check (unit test)", "The live-feed coverage script finds none on the current feed"], "depends_on": [], "goal": "No sentence of a notice walk talks about the notice itself or our data; what isn't known is left out", "id": "NMA-0124", "issue_url": "https://github.com/pukujan-lab-2/nyc-map-agent/issues/208", "next_action": "open the pull request with auto-merge and let it merge", "owner": "notice-ask session", "priority": "P1", "protocol_version": "0.1.0-draft", "schema": "project-continuity.task.v1", "status": "active", "why": "The owner heard 'The notice does not say where it stops' on the 1's 125 St skip and wants such lines gone"} -->

- Status: active
- Owner: notice-ask session
- Priority: P1
- Depends on: none

## Goal

No sentence of a notice walk talks about the notice itself or our data; what isn't known is left out

## Why

The owner heard 'The notice does not say where it stops' on the 1's 125 St skip and wants such lines gone

## Allowed files

- `src/features/transit/walkPatterns.ts`, `noticeWalk.test.ts`, `scripts/notice-ask-coverage.ts`, `.size-limit.json`.

## Human outcome

A rider hears only what to do: "Take the M125 bus to 125 Street on the A, B, C and D.", never what the notice leaves out.

## Scope and boundaries

- In scope: every notice walk sentence.
- Out of scope: the outage walks' "no elevator entrance is listed" lines, which are the elevator session's text.
- Dependencies/uncertainty: none.

## Acceptance criteria

- [x] No pattern in walkPatterns.ts talks about the notice or our data
- [x] Every sentence of every walk in the saved feed passes the same check (unit test)
- [x] The live-feed coverage script finds none on the current feed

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
