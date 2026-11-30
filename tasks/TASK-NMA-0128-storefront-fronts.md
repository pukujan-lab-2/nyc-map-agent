# TASK-NMA-0128 — Storefront Fronts

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Street view shop fronts sit in their wall, show their own kind and keep their signs readable, with no flicker","id":"NMA-0128","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/335","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude-code","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"The owner saw an optician drawn as a pharmacy, squeezed signs and a flickering wall at Broadway and Dongan Avenue (2026-11-29)"} -->

- Status: active
- Owner: claude-code
- Priority: P1
- Depends on: none

## Goal

Street view shop fronts sit in their wall, show their own kind and keep their signs readable, with no flicker

## Why

The owner saw an optician drawn as a pharmacy, squeezed signs and a flickering wall at Broadway and Dongan Avenue (2026-11-29)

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

### 2026-11-30 00:32:26 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["src/lib/map/storefrontCategory.ts, src/lib/map/storefrontPick.ts, src/lib/map/three/storefronts.ts, src/components/MapView.tsx, e2e/street-shops.spec.ts, .size-limit.json"],"completed":["Shop fronts get a themed front only for their own kind, signs keep natural proportions across the top of the front, fronts sit in the wall as drawn and never wider than it, and street level no longer draws the grid slabs; flipping pixels at Joju 4,319 to 895"],"decisions":["no new decisions"],"evidence":["Unit tests 2,684 passed; street-shops, street-roads, street-xray e2e 6 of 6 locally; frames and flicker masks in docs/design/storefronts/"],"next_action":"Let pull request 338 merge; coinciding building walls in the city tiles need a tile rebuild","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0128","timestamp":"2026-11-30T00:32:26Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"a2faae2bf622918b8d5f0158e894ebb74f877429d59549883e53543e6065acc9","request_id":"c067c56d65aa409585f508c7a60cb14d","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0128"} -->

Completed:
- Shop fronts get a themed front only for their own kind, signs keep natural proportions across the top of the front, fronts sit in the wall as drawn and never wider than it, and street level no longer draws the grid slabs; flipping pixels at Joju 4,319 to 895

Evidence:
- Unit tests 2,684 passed; street-shops, street-roads, street-xray e2e 6 of 6 locally; frames and flicker masks in docs/design/storefronts/

Decisions:
- no new decisions

Changed:
- src/lib/map/storefrontCategory.ts, src/lib/map/storefrontPick.ts, src/lib/map/three/storefronts.ts, src/components/MapView.tsx, e2e/street-shops.spec.ts, .size-limit.json

Blocked/uncertain:
- none

Next:
- Let pull request 338 merge; coinciding building walls in the city tiles need a tile rebuild

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
