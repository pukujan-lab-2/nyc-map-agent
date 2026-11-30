# TASK-NMA-0142 — Stable Street Ground

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Street view ground stays put as you walk, and walls stop the walker","id":"NMA-0142","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/355","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude-code","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"The owner saw the sidewalk vanish, wedges, and the camera walk into a building on Knickerbocker Av (2026-11-30)"} -->

- Status: active
- Owner: claude-code
- Priority: P1
- Depends on: none

## Goal

Street view ground stays put as you walk, and walls stop the walker

## Why

The owner saw the sidewalk vanish, wedges, and the camera walk into a building on Knickerbocker Av (2026-11-30)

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

### 2026-11-30 11:34:15 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Street-level ground is flat polygons made once per full-detail tile and kept, in a fixed order; walk steps stop or slide at building walls; road names lane-sized and upright"],"decisions":["no new decisions"],"evidence":["streetGround and walkWalls unit tests (9) pass; street-roads, street-shops, street-xray e2e 6 of 6; frame strips on Knickerbocker Av, 8th Ave and 37th Ave in docs/design/street-ground/"],"next_action":"Let the pull request merge and walk Knickerbocker Av on the live site","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0142","timestamp":"2026-11-30T11:34:15Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"8ca32897e4fb8cc48d1ed139a331c5c947be0f0a650f082fdb749be1557bb3eb","request_id":"164f546a685642e5969aa8d6e00b400b","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0142"} -->

Completed:
- Street-level ground is flat polygons made once per full-detail tile and kept, in a fixed order; walk steps stop or slide at building walls; road names lane-sized and upright

Evidence:
- streetGround and walkWalls unit tests (9) pass; street-roads, street-shops, street-xray e2e 6 of 6; frame strips on Knickerbocker Av, 8th Ave and 37th Ave in docs/design/street-ground/

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let the pull request merge and walk Knickerbocker Av on the live site

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
