# TASK-NMA-0131 — Walk Follow

<!-- continuity:task {"acceptance":["after Walk me there the route shows for about 2 s, then the camera follows the rider at about z18, tilted and turned their way","a drag, pinch or + and - pauses following and shows Re-center where Locate sits; Re-center resumes; End returns to the flat, north-up map","the dot's cone takes the compass, then the GPS course, then the route direction; street view faces the same way","unit tests for the follow states and heading choice; expectLayout for walking with Re-center at the four layout sizes"],"depends_on":[],"goal":"Walk me there navigates like Apple and Google Maps on foot: route overview, then follow the rider close, tilted and turned their way, with a pause on a hand and Re-center, and a compass cone on the dot.","id":"NMA-0131","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/327","next_action":"let the pull request merge once CI passes, then walk with it on a real phone","owner":"agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner on the live site, 2026-11-28: the walk stayed zoomed out and north up with a plain blue dot."} -->

- Status: active
- Owner: agent:claude-code/ab72443d-36a4-416d-83f5-519c594e9127
- Priority: P1
- Depends on: none

## Goal

Walk me there navigates like Apple and Google Maps on foot: route overview, then follow the rider close, tilted and turned their way, with a pause on a hand and Re-center, and a compass cone on the dot.

## Why

Owner on the live site, 2026-11-28: the walk stayed zoomed out and north up with a plain blue dot.

## Allowed files

- `src/lib/map/walkFollow.ts`, `src/lib/geo/riderHeading.ts` and their tests
- `src/features/liveview/RouteGuide.tsx`, `src/components/YouMarker.tsx`, `src/components/MapChrome.tsx`, `src/components/MapViewSwitch.tsx`, `src/lib/compass/useHeading.ts`, `src/lib/store/DataViewContext.tsx`
- `e2e/responsive.spec.ts`, `checkpoints/CURRENT.md`, this task file

## Human outcome

On a walk the map follows you the way Apple and Google Maps do, so you can see where to turn without pinching and turning the map yourself.

## Scope and boundaries

- In scope: the walk camera, the dot's heading, Re-center, the iOS compass prompt on Walk me there.
- Out of scope: `src/lib/map/basemap.ts` and `src/lib/map/three/` (another session), classic Navigate, trip previews.
- Dependencies/uncertainty: not checked on a real phone walking outdoors.

## Acceptance criteria

- [x] Overview, then follow close, tilted and turned.
- [x] A hand pauses, Re-center resumes, End returns to the normal map.
- [x] Compass, then GPS course, then route; street view faces the same way.
- [x] Unit tests and expectLayout at the four sizes.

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
