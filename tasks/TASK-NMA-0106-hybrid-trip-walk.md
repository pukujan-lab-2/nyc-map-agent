# TASK-NMA-0106 — Hybrid Trip Walk

<!-- continuity:task {"acceptance":["a train, walk, bus trip comes up the station exit nearest the bus stop, or a working elevator with Elevators only","the walk from the exit to the bus is a street walk that says whether to cross and which side the stop is on","a trip plays in Auto by default: 3D on the rides and around stations without an inside, Street on the walks, and the whole trip at the end","Map, 3D and Street each keep one view the whole way","the trip sheet has back and next arrows and no Play, Pause or voice button, and starts by itself"],"depends_on":[],"goal":"Play a planned trip in the Auto view: 3D in and around stations and on the ride, Street on the walks, and a street walk with the crossing between a train and a bus","id":"NMA-0106","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/208","next_action":"open the pull request with auto-merge and report it to the starting session","owner":"agent:claude-code/hybrid-trip-walk","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"The owner approved the hybrid walk prototype on 2026-11-28; a train, walk, bus trip came up the wrong stairs, walked it as a transfer, and showed the rides flat"} -->

- Status: active
- Owner: agent:claude-code/hybrid-trip-walk
- Priority: P1
- Depends on: none

## Goal

Play a planned trip in the Auto view: 3D in and around stations and on the ride, Street on the walks, and a street walk with the crossing between a train and a bus

## Why

The owner approved the hybrid walk prototype on 2026-11-28; a train, walk, bus trip came up the wrong stairs, walked it as a transfer, and showed the rides flat

## Allowed files

- server/features/agent/otp.ts, crossing.ts, busStops.ts and their tests; server/features/transit/routes.ts (the bus-stop lookup); server/app.ts (wiring)
- src/features/agent/usePlayer.ts, tripCamera.ts, TripPreview.tsx, AgentOverlay.tsx and their tests
- src/lib/transit/follow.ts, src/components/MapChrome.tsx
- e2e/trip-hybrid.spec.ts, and the trip specs that pressed Play (trip-bus, task-screens, responsive)
- checkpoints/CURRENT.md, this file

## Human outcome

A rider who previews a trip that changes from a train to a bus sees the station in 3D, comes up the stairs nearest the bus, is told to cross Jerome Av (or not) for the stop, watches the bus from behind in 3D, and ends on the whole trip, without pressing Play.

## Scope and boundaries

- In scope: the steps of docs/design/hybrid-walk-preview.html marked New, for planned trips.
- Out of scope: the notice sheet (the walk-builder session owns it); the prototype's look; the old non-home playback bar in AgentOverlay.
- Dependencies/uncertainty: the crossing is told from the stop's position against the bus's route line beside it; a stop drawn on the line is taken to be on the bus's right.

## Acceptance criteria

- [x] Train, walk, bus comes up the exit nearest the bus stop; with Elevators only, a working elevator (server/features/agent/otp.test.ts).
- [x] The walk between them is a street walk with the crossing and side-of-street sentence (crossing.test.ts, otp.test.ts).
- [x] Off a bus and on to the subway, the walk ends at the station's nearest way in (otp.test.ts).
- [x] Auto view by default; Map, 3D and Street keep one view (tripCamera.test.ts, e2e/trip-hybrid.spec.ts at four sizes).
- [x] Back and next arrows, no Play or Pause; it starts by itself (e2e/task-screens.spec.ts, e2e/trip-hybrid.spec.ts).

## Evidence and sources

Link repository state at a revision and cite external factual claims directly. Record commands and results for claims that need verification.

## Reproduction details (only when needed)

Starting revision, material inputs/configuration, runtime, exact command or prompt, observed result, and limitations.

## Related records

- Required leaf owning issue, parent ancestry and dependencies (or explicitly none):
- Primary writer / branch / source issue revision / as-of status:
- Related PR/CI evidence and push receipt (request ID / SHA):

## Checkpoint log

- 2026-11-28: notice detours that leave the station play as trips too (`noticeTrip.ts`, `src/lib/store/tripWalk.ts`, `tripFromWalk.ts`), on branch feat/208-notice-trip-walk; the crossing sentence moved to `src/lib/transit/crossing.ts` so the phone uses it too.
- 2026-11-28: built and checked locally (typecheck, lint, unit tests, the trip e2e specs at four sizes). Pull request next.

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
