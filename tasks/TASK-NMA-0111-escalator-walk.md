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

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
