# TASK-NMA-0080 — Restroom Pick

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"Tapping Restroom picks the closest open restroom, public or business, by walking time, with its hours, a free public option within five minutes, the full list, Walk me there, Preview in Street view, and an anonymous arrival question.","id":"NMA-0080","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/249","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Restroom asked the agent, which named a public restroom and could not say whether it was open; the owner decided on 2026-11-27 that the app shows where the nearest open restrooms are and when they are open, and lets the rider choose."} -->

- Status: active
- Owner: agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845
- Priority: P1
- Depends on: none

## Goal

Tapping Restroom picks the closest open restroom, public or business, by walking time, with its hours, a free public option within five minutes, the full list, Walk me there, Preview in Street view, and an anonymous arrival question.

## Why

Restroom asked the agent, which named a public restroom and could not say whether it was open; the owner decided on 2026-11-27 that the app shows where the nearest open restrooms are and when they are open, and lets the rider choose.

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

### 2026-11-28 07:54:11 UTC — agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845

<!-- continuity:checkpoint {"agent":"agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845","blocked":[],"changed":["server/lib/openingHours.ts, server/features/place-toilets, server/features/restrooms, src/features/restrooms, src/features/place-toilets, src/lib/geo/sharedLocation.ts"],"completed":["Restroom opens the closest open restroom with hours, a free option within five minutes, the full list, Walk me there, Preview in Street view and the arrival question; open now is read in New York time on the server"],"decisions":["no new decisions"],"evidence":["unit suite 2,389 passed after the rebase; 12 new browser layout cases pass at four sizes; 155 related browser tests pass"],"evidence_class":"observed","next_action":"let pull request 294 merge, then walk to a caf\u00e9 restroom with a phone and answer the question","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0080","timestamp":"2026-11-28T07:54:11Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"a97e5808eba1d0307e2246c6653cacf5ea945c83d30ab4ff6509924a86d4eeac","request_id":"6c753f1a5df14d6dbf9603c78e3aa52a","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0080"} -->

Completed:
- Restroom opens the closest open restroom with hours, a free option within five minutes, the full list, Walk me there, Preview in Street view and the arrival question; open now is read in New York time on the server

Evidence:
- unit suite 2,389 passed after the rebase; 12 new browser layout cases pass at four sizes; 155 related browser tests pass

Decisions:
- no new decisions

Changed:
- server/lib/openingHours.ts, server/features/place-toilets, server/features/restrooms, src/features/restrooms, src/features/place-toilets, src/lib/geo/sharedLocation.ts

Blocked/uncertain:
- none

Next:
- let pull request 294 merge, then walk to a café restroom with a phone and answer the question

### 2026-11-28 12:42:55 UTC — agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845

<!-- continuity:checkpoint {"agent":"agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845","blocked":[],"changed":["src/lib/store/restroomPick.ts, src/features/agent/AgentOverlay.tsx, .size-limit.json"],"completed":["Rebased onto main after the fast browser test set landed; resolved the checkpoint and size-limit conflicts; a Restroom tap before the pick's lazy code loads now waits for it instead of asking the agent"],"decisions":["no new decisions"],"evidence":["the restroom pick passes alone at desktop after the rebase; restroomPick unit tests pass; size budgets fit"],"evidence_class":"observed","next_action":"finish the local rerun of the failing browser specs one at a time; re-arm auto-merge on pull request 294 when they pass","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0080","timestamp":"2026-11-28T12:42:55Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"af7817d27e789b29a46de9faf27cfd2c343428369d12b68df4f990b006a79528","request_id":"ab09e4dd4232402eb9afc7a69cdc41c9","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0080"} -->

Completed:
- Rebased onto main after the fast browser test set landed; resolved the checkpoint and size-limit conflicts; a Restroom tap before the pick's lazy code loads now waits for it instead of asking the agent

Evidence:
- the restroom pick passes alone at desktop after the rebase; restroomPick unit tests pass; size budgets fit

Decisions:
- no new decisions

Changed:
- src/lib/store/restroomPick.ts, src/features/agent/AgentOverlay.tsx, .size-limit.json

Blocked/uncertain:
- none

Next:
- finish the local rerun of the failing browser specs one at a time; re-arm auto-merge on pull request 294 when they pass

### 2026-11-28 13:01:59 UTC — agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845

<!-- continuity:checkpoint {"agent":"agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845","blocked":[],"changed":["openapi.json, src/lib/api/schema.d.ts, checkpoints/CURRENT.md"],"completed":["Rebased onto main after pull request 285 added the transit-notices routes, so openapi.json no longer drops them and the API change is additive"],"decisions":["no new decisions"],"evidence":["every path and operation in main's openapi.json is in the branch's; openapi:check passes; 752 server and restroom unit tests pass"],"evidence_class":"observed","next_action":"let CI's api and e2e jobs pass on pull request 294 and auto-merge land it","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0080","timestamp":"2026-11-28T13:01:59Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"dc0df9b836a875992bfcdbb29b840bd9792fcfb3709927d550640de106e9d882","request_id":"965cc45d0db84609852aa82acfc38133","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0080"} -->

Completed:
- Rebased onto main after pull request 285 added the transit-notices routes, so openapi.json no longer drops them and the API change is additive

Evidence:
- every path and operation in main's openapi.json is in the branch's; openapi:check passes; 752 server and restroom unit tests pass

Decisions:
- no new decisions

Changed:
- openapi.json, src/lib/api/schema.d.ts, checkpoints/CURRENT.md

Blocked/uncertain:
- none

Next:
- let CI's api and e2e jobs pass on pull request 294 and auto-merge land it

### 2026-11-28 15:16:06 UTC — agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845

<!-- continuity:checkpoint {"agent":"agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845","blocked":[],"changed":["server/app.ts, src/features/agent/AgentOverlay.tsx, .size-limit.json"],"completed":["Rebased onto main after the map cleanup (#293) and notice walks (#287, #288) merged; kept the restroom hook in AgentOverlay, the new answers route in server/app.ts, and refit the all-JS size budget"],"decisions":["no new decisions"],"evidence":["openapi regenerates unchanged and every path and field on main is still there; 1,451 unit tests pass; size budgets fit"],"evidence_class":"observed","next_action":"finish the local core browser run at four sizes, then re-arm auto-merge on pull request 294","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0080","timestamp":"2026-11-28T15:16:06Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"8ced2244b504450cb842e0602f73066c2796160b5d3aabdce4801c81c774d9ee","request_id":"ca768e3dde754358913497c026348293","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0080"} -->

Completed:
- Rebased onto main after the map cleanup (#293) and notice walks (#287, #288) merged; kept the restroom hook in AgentOverlay, the new answers route in server/app.ts, and refit the all-JS size budget

Evidence:
- openapi regenerates unchanged and every path and field on main is still there; 1,451 unit tests pass; size budgets fit

Decisions:
- no new decisions

Changed:
- server/app.ts, src/features/agent/AgentOverlay.tsx, .size-limit.json

Blocked/uncertain:
- none

Next:
- finish the local core browser run at four sizes, then re-arm auto-merge on pull request 294

### 2026-11-28 17:38:41 UTC — agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845

<!-- continuity:checkpoint {"agent":"agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845","blocked":[],"changed":["src/lib/transit/linesControl.ts, src/features/agent/AgentOverlay.tsx, e2e/slow-chunks.spec.ts"],"completed":["Found why main's notice-walk layout test failed after the restroom pick merged: My train tapped before the transit layer registered asked the agent; it now waits for the lines list"],"decisions":["no new decisions"],"evidence":["e2e/slow-chunks.spec.ts fails on main's build and passes with the fix; linesControl unit tests pass"],"evidence_class":"observed","next_action":"let pull request 307 merge and confirm main's e2e passes and deploys","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0080","timestamp":"2026-11-28T17:38:41Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"196ddaea36556f4933ea07eb333a2e3c9bdb858822c4dc42e68cebb4c79c832d","request_id":"ca825860047c40478e5dea5fed067d74","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0080"} -->

Completed:
- Found why main's notice-walk layout test failed after the restroom pick merged: My train tapped before the transit layer registered asked the agent; it now waits for the lines list

Evidence:
- e2e/slow-chunks.spec.ts fails on main's build and passes with the fix; linesControl unit tests pass

Decisions:
- no new decisions

Changed:
- src/lib/transit/linesControl.ts, src/features/agent/AgentOverlay.tsx, e2e/slow-chunks.spec.ts

Blocked/uncertain:
- none

Next:
- let pull request 307 merge and confirm main's e2e passes and deploys

### 2026-11-29 06:48:48 UTC — agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845

<!-- continuity:checkpoint {"agent":"agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845","blocked":[],"changed":["src/features/restrooms/RestroomPick.tsx, RestroomPlace.tsx, go.ts, pick.ts, docs/DESIGN_RULES.md, e2e/responsive.spec.ts"],"completed":["Each restroom row has a round walk button and opens the restroom's card on tap; the shared buttons and the per-row No hours listed line are gone"],"decisions":["no new decisions"],"evidence":["42 restroom browser cases pass at four sizes; 2,501 unit tests pass; size and check-bloat pass"],"evidence_class":"observed","next_action":"let pull request 320 merge, then delete the scratch clone","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0080","timestamp":"2026-11-29T06:48:48Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"80f029a575cc2e6611c172074e6580285c31110a5df82105632a2dffd65b6b43","request_id":"ecf73245995a4f3da6ae3b380f14094e","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0080"} -->

Completed:
- Each restroom row has a round walk button and opens the restroom's card on tap; the shared buttons and the per-row No hours listed line are gone

Evidence:
- 42 restroom browser cases pass at four sizes; 2,501 unit tests pass; size and check-bloat pass

Decisions:
- no new decisions

Changed:
- src/features/restrooms/RestroomPick.tsx, RestroomPlace.tsx, go.ts, pick.ts, docs/DESIGN_RULES.md, e2e/responsive.spec.ts

Blocked/uncertain:
- none

Next:
- let pull request 320 merge, then delete the scratch clone

### 2026-11-29 20:29:58 UTC — agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845

<!-- continuity:checkpoint {"agent":"agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845","blocked":[],"changed":["src/features/restrooms/RestroomOverlay.tsx, arrival.ts, src/components/RestroomPhoto.tsx, src/lib/geo/mapsLink.ts, server/features/place-toilets/photo.ts"],"completed":["Restroom arrival within 25 m of the restroom itself (phone or Street view camera), Street view faces the building, store photo from Google Places or a facing Mapillary shot, Google Maps links by name and address"],"decisions":["no new decisions"],"evidence":["unit tests for arrival distance, facing, links, photo pick and fetch pass; 41 restroom browser cases pass at four sizes"],"evidence_class":"observed","next_action":"let pull request 328 merge, then try a Street view walk to Joju and a real one","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0080","timestamp":"2026-11-29T20:29:58Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"35318bedbec9c784bef4ab043761627a995980e40278867f785ed41a934fe08d","request_id":"ed2941c3be8f4c3ead282facf7ddcb95","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0080"} -->

Completed:
- Restroom arrival within 25 m of the restroom itself (phone or Street view camera), Street view faces the building, store photo from Google Places or a facing Mapillary shot, Google Maps links by name and address

Evidence:
- unit tests for arrival distance, facing, links, photo pick and fetch pass; 41 restroom browser cases pass at four sizes

Decisions:
- no new decisions

Changed:
- src/features/restrooms/RestroomOverlay.tsx, arrival.ts, src/components/RestroomPhoto.tsx, src/lib/geo/mapsLink.ts, server/features/place-toilets/photo.ts

Blocked/uncertain:
- none

Next:
- let pull request 328 merge, then try a Street view walk to Joju and a real one

### 2026-11-29 20:50:59 UTC — agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845

<!-- continuity:checkpoint {"agent":"agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845","blocked":[],"changed":["src/lib/map/defaultRestroom.ts, src/components/StreetMiniMap.tsx, e2e/minimap.spec.ts"],"completed":["The street-view chip points to the closest open restroom of any kind outside a walk, so at Joju it is Joju; Joju's point checked against its OSM node"],"decisions":["no new decisions"],"evidence":["defaultRestroom unit tests including the Joju case pass; minimap and restroom browser specs pass"],"evidence_class":"observed","next_action":"let pull request 328 merge, then try a Street view walk to Joju and a real one","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0080","timestamp":"2026-11-29T20:50:59Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"c6a0111a24609cf2c755ac5f7155bc9546c01c21496b5fcb19fee77a67def420","request_id":"64c643e4c08f4490a9534a375e011883","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0080"} -->

Completed:
- The street-view chip points to the closest open restroom of any kind outside a walk, so at Joju it is Joju; Joju's point checked against its OSM node

Evidence:
- defaultRestroom unit tests including the Joju case pass; minimap and restroom browser specs pass

Decisions:
- no new decisions

Changed:
- src/lib/map/defaultRestroom.ts, src/components/StreetMiniMap.tsx, e2e/minimap.spec.ts

Blocked/uncertain:
- none

Next:
- let pull request 328 merge, then try a Street view walk to Joju and a real one

### 2026-11-30 01:54:05 UTC — agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845

<!-- continuity:checkpoint {"agent":"agent:claude-code/94ef3e28-8d0f-4048-93f6-0adc43bf4845","blocked":[],"changed":["src/features/restrooms/RestroomPick.tsx, ArrivalQuestion.tsx, RestroomPlace.tsx, arrival.ts, src/lib/geo/mapsLink.ts, src/lib/api/geosearch.ts, src/components/StorefrontCard.tsx"],"completed":["Restroom rows have Preview and Walk buttons; the card drops Website and Call and is trimmed after the question; the Google Maps link lands on the right Joju; Street view arrival frames the storefront from 22 m"],"decisions":["no new decisions"],"evidence":["link builder, address format and framing unit tests pass; 20 restroom browser cases pass at four sizes; Joju's link opened in a browser lands on 83-25 Broadway, Elmhurst"],"evidence_class":"observed","next_action":"let pull request 339 merge, then replay the Joju walk","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0080","timestamp":"2026-11-30T01:54:05Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"76b66fe1ed86eab045e5128e9087ae1fb6539bd1f62764c4c3a63b5e5130c7ee","request_id":"6301c5b674254b288119c8475094f6fa","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0080"} -->

Completed:
- Restroom rows have Preview and Walk buttons; the card drops Website and Call and is trimmed after the question; the Google Maps link lands on the right Joju; Street view arrival frames the storefront from 22 m

Evidence:
- link builder, address format and framing unit tests pass; 20 restroom browser cases pass at four sizes; Joju's link opened in a browser lands on 83-25 Broadway, Elmhurst

Decisions:
- no new decisions

Changed:
- src/features/restrooms/RestroomPick.tsx, ArrivalQuestion.tsx, RestroomPlace.tsx, arrival.ts, src/lib/geo/mapsLink.ts, src/lib/api/geosearch.ts, src/components/StorefrontCard.tsx

Blocked/uncertain:
- none

Next:
- let pull request 339 merge, then replay the Joju walk

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
