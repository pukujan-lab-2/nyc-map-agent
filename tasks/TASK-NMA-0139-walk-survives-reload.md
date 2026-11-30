# TASK-NMA-0139 — Walk Survives Reload

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"A walk carries on after the page reloads: same destination, map where it was, the last believed spot until GPS is sure","id":"NMA-0139","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/327","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner at Times Square on 2026-11-29: back from Google Maps the page had reloaded, the walk was gone, the map showed the whole city and the dot came back a block off"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

A walk carries on after the page reloads: same destination, map where it was, the last believed spot until GPS is sure

## Why

Owner at Times Square on 2026-11-29: back from Google Maps the page had reloaded, the walk was gone, the map showed the whole city and the dot came back a block off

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

### 2026-11-30 10:23:45 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["src/lib/store/walkResume.ts","src/features/restrooms/RestroomOverlay.tsx","src/features/liveview/RouteGuide.tsx","src/components/MapView.tsx"],"completed":["A walk survives a reload: same destination, the map's last view, the last believed spot seeds guidance"],"decisions":["no new decisions"],"evidence":["The reload layout test passes at all four sizes: walking to Dey St Caf\u00e9, a reload with a 250 m, 200 m-vague first reading brings the walk tray back, the map above zoom 13, the dot within 55 m; 122 related unit tests pass"],"evidence_class":"observed","next_action":"Merge, then switch apps for a few minutes during a real walk","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0139","timestamp":"2026-11-30T10:23:45Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"e50a6b95bce68f01d29a62f1ba69d58db3be4a0c6c3f217de39ff235c2eda74d","request_id":"6897f79bd9194c65bbe49ae0114d6367","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0139"} -->

Completed:
- A walk survives a reload: same destination, the map's last view, the last believed spot seeds guidance

Evidence:
- The reload layout test passes at all four sizes: walking to Dey St Café, a reload with a 250 m, 200 m-vague first reading brings the walk tray back, the map above zoom 13, the dot within 55 m; 122 related unit tests pass

Decisions:
- no new decisions

Changed:
- src/lib/store/walkResume.ts
- src/features/restrooms/RestroomOverlay.tsx
- src/features/liveview/RouteGuide.tsx
- src/components/MapView.tsx

Blocked/uncertain:
- none

Next:
- Merge, then switch apps for a few minutes during a real walk

### 2026-11-30 10:23:59 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["src/lib/store/walkResume.ts","src/features/restrooms/RestroomOverlay.tsx","src/features/liveview/RouteGuide.tsx","src/components/MapView.tsx"],"completed":["A walk survives a reload: same destination, the map's last view, the last believed spot seeds guidance"],"decisions":["no new decisions"],"evidence":["The reload layout test passes at all four sizes: walking to Dey St Caf\u00e9, a reload with a 250 m, 200 m-vague first reading brings the walk tray back, the map above zoom 13, the dot within 55 m; 122 related unit tests pass"],"evidence_class":"observed","next_action":"Merge, then switch apps for a few minutes during a real walk","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0139","timestamp":"2026-11-30T10:23:59Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"e50a6b95bce68f01d29a62f1ba69d58db3be4a0c6c3f217de39ff235c2eda74d","request_id":"b506dba9e305468f86dfd768db74ae58","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0139"} -->

Completed:
- A walk survives a reload: same destination, the map's last view, the last believed spot seeds guidance

Evidence:
- The reload layout test passes at all four sizes: walking to Dey St Café, a reload with a 250 m, 200 m-vague first reading brings the walk tray back, the map above zoom 13, the dot within 55 m; 122 related unit tests pass

Decisions:
- no new decisions

Changed:
- src/lib/store/walkResume.ts
- src/features/restrooms/RestroomOverlay.tsx
- src/features/liveview/RouteGuide.tsx
- src/components/MapView.tsx

Blocked/uncertain:
- none

Next:
- Merge, then switch apps for a few minutes during a real walk

### 2026-11-30 10:55:19 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into fix/walk-resume"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept"],"evidence_class":"observed","next_action":"Merge","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0139","timestamp":"2026-11-30T10:55:19Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"6066d13c679b2f085ae7393be3dd74964a0caee1576d6e317e7ced6fe96de3f1","request_id":"3446b3a3e3f6478da9cd8c24b8309c17","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0139"} -->

Completed:
- Merged the latest main into fix/walk-resume

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge

### 2026-11-30 10:55:32 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into fix/walk-resume"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept; the responsive spec merged cleanly"],"evidence_class":"observed","next_action":"Merge, then switch apps for a few minutes during a real walk","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0139","timestamp":"2026-11-30T10:55:32Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"79dedcec7b0d577f75e78f19899f8491c6c079ea353a36214f714c344b159cda","request_id":"aea895504f74464c90887c9416401072","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0139"} -->

Completed:
- Merged the latest main into fix/walk-resume

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept; the responsive spec merged cleanly

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then switch apps for a few minutes during a real walk

### 2026-11-30 11:55:25 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into fix/walk-resume"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept"],"evidence_class":"observed","next_action":"Merge, then switch apps during a real walk","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0139","timestamp":"2026-11-30T11:55:25Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"0ab2c9c2a327628505910af1c4d14b0c1c8921f38ed1df8dc9e72da2cf43b2bd","request_id":"321bf59c9a4a46509d38ca4107781616","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0139"} -->

Completed:
- Merged the latest main into fix/walk-resume

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then switch apps during a real walk

### 2026-11-30 12:41:49 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into fix/walk-resume"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept"],"evidence_class":"observed","next_action":"Merge, then switch apps during a real walk","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0139","timestamp":"2026-11-30T12:41:49Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"0ab2c9c2a327628505910af1c4d14b0c1c8921f38ed1df8dc9e72da2cf43b2bd","request_id":"c7cbb8bcc05841fbaba4a05ce0422d7f","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0139"} -->

Completed:
- Merged the latest main into fix/walk-resume

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then switch apps during a real walk

### 2026-11-30 13:31:04 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into fix/walk-resume"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept"],"evidence_class":"observed","next_action":"Merge, then switch apps during a real walk","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0139","timestamp":"2026-11-30T13:31:04Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"0ab2c9c2a327628505910af1c4d14b0c1c8921f38ed1df8dc9e72da2cf43b2bd","request_id":"aa91846f23f0401ea0a71b334561d020","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0139"} -->

Completed:
- Merged the latest main into fix/walk-resume

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then switch apps during a real walk

### 2026-11-30 14:22:52 UTC — claude

<!-- continuity:checkpoint {"agent":"claude","blocked":[],"changed":["checkpoints/CURRENT.md"],"completed":["Merged the latest main into fix/walk-resume"],"decisions":["no new decisions"],"evidence":["Only checkpoints/CURRENT.md conflicted; both sides' entries kept"],"evidence_class":"observed","next_action":"Merge, then switch apps during a real walk","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0139","timestamp":"2026-11-30T14:22:52Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"0ab2c9c2a327628505910af1c4d14b0c1c8921f38ed1df8dc9e72da2cf43b2bd","request_id":"dffa1367c81846c5a3e62ad4cf1f1cdc","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0139"} -->

Completed:
- Merged the latest main into fix/walk-resume

Evidence:
- Only checkpoints/CURRENT.md conflicted; both sides' entries kept

Decisions:
- no new decisions

Changed:
- checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- Merge, then switch apps during a real walk

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
