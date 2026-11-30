# TASK-NMA-0127 — Street Widths

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Street view draws roads at their real width, with sidewalks","id":"NMA-0127","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/331","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude-code","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"The owner saw one-lane roads and oversized concrete on Broadway in Elmhurst (2026-11-29)"} -->

- Status: active
- Owner: claude-code
- Priority: P1
- Depends on: none

## Goal

Street view draws roads at their real width, with sidewalks

## Why

The owner saw one-lane roads and oversized concrete on Broadway in Elmhurst (2026-11-29)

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

### 2026-11-30 00:32:09 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["src/lib/map/basemap.ts, src/components/MapView.tsx, e2e/street-roads.spec.ts, .size-limit.json"],"completed":["Street view draws roads in ground metres with MapLibre's 512 px scale, widths by road class and one-way flag from the city's kerb-to-kerb data, and sidewalk casings shown at street level; Broadway in Elmhurst 15 m (was 8 m, real 15.2 m)"],"decisions":["no new decisions"],"evidence":["Unit tests 2,667 passed; street-roads, street-xray, street-shops e2e 6 of 6 locally; before and after frames in docs/design/street-widths/"],"next_action":"Let pull request 334 merge, then look at Broadway and Dongan Avenue on the live site","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0127","timestamp":"2026-11-30T00:32:09Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"4e79626a3d6bc17d8c4bd1e1606bdc93a9bb1513e82bd1a35f5a1499d1f05a6f","request_id":"3bb458dc0590486ca6d321ad3741ad33","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0127"} -->

Completed:
- Street view draws roads in ground metres with MapLibre's 512 px scale, widths by road class and one-way flag from the city's kerb-to-kerb data, and sidewalk casings shown at street level; Broadway in Elmhurst 15 m (was 8 m, real 15.2 m)

Evidence:
- Unit tests 2,667 passed; street-roads, street-xray, street-shops e2e 6 of 6 locally; before and after frames in docs/design/street-widths/

Decisions:
- no new decisions

Changed:
- src/lib/map/basemap.ts, src/components/MapView.tsx, e2e/street-roads.spec.ts, .size-limit.json

Blocked/uncertain:
- none

Next:
- Let pull request 334 merge, then look at Broadway and Dongan Avenue on the live site

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
