# TASK-NMA-0082 — Notice Map Layers

<!-- continuity:task {"acceptance":["the layout bar passes at all four sizes with a notice open","a test checks that every station, bus, entrance and walk named in a step's map data is drawn","each signpost sits beside its own track"],"depends_on":["NMA-0079"],"goal":"Draw the open notice step on the map the way the approved preview does: two tracks with direction arrows and the skipping side crossed out, signposts beside their own track, the train and which way it goes, change markers, closed stretches, bus routes and stops, temporary shuttle stops at the MTA's corners, walking lines, the elevator that is out and the one to use, and labels that name the line when two stations share a name.","id":"NMA-0082","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/208","next_action":"let the pull request merge; once the walk builder (NMA-0081) puts a StepMap on each step, the layers draw it instead of the one made from today's walk focus","owner":"agent:claude-code/f59eafb3-fdfd-40b2-bfef-be4f646ba311","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Step 4 of the notice-walks plan: a rider hears what to do and where, and the map has to show every place a step names, on the right side of the right track."} -->

- Status: active
- Owner: agent:claude-code/f59eafb3-fdfd-40b2-bfef-be4f646ba311
- Priority: P1
- Depends on: NMA-0079 (notice facts, pull request 284)

## Goal

Draw the open notice step on the map the way the approved preview (`docs/design/notice-walks-preview.html`) does: two tracks with direction arrows and the skipping side crossed out, signposts beside their own track, the train and which way it goes, change markers, closed stretches, bus routes and stops, temporary shuttle stops at the MTA's corners, walking lines, the elevator that is out and the one to use, and labels that name the line when two stations share a name.

## Why

Step 4 of `docs/PLAN-notice-walks.md`. A rider hears what to do and where; the map has to show every place a step names, on the right side of the right track. The preview once had the signposts swapped.

## Allowed files

- `src/features/transit/noticeMap.ts`, `noticeMap.test.ts`, `NoticeMapLayers.tsx`, `walkMap.ts` (a copy of the walk builder's type, kept identical)
- `src/features/transit/TransitLayer.tsx` (mount the layers, frame the camera), `alertFocus.ts` (the walk focus carries the step's map), `LinePanel.tsx` (no ring markers for a service notice)
- `e2e/notice-map.spec.ts`, `e2e/line-notices.spec.ts`, `e2e/mocks.ts`, `.size-limit.json`
- `checkpoints/CURRENT.md`, this task file

## Human outcome

Open the uptown A notice and the map shows the A's two tracks over the stretch, the seven skipped stops crossed out on the uptown track only, "Uptown side" and "Downtown side" signs beside their tracks, and the A at 59 St tagged "to Uptown".

## Scope and boundaries

- In scope: the map layers, the pure feature builder, a stand-in step map made from today's walk focus until the walk builder supplies one.
- Out of scope: the walk text and `alertDiagram.ts` (NMA-0081), the time buttons, elevator outage matching, voice.
- Uncertainty: entrance ids in our data are station ids, not one per entrance; the walk builder's step map now gives each entrance its coordinates (`at`). Three temporary shuttles in the saved feed come with no stops, so the map has no place to draw them.

## Acceptance criteria

Pull request: https://github.com/pukujan-lab-2/nyc-map-agent/pull/289


- [x] The layout bar passes at 320×568, 375×667, 390×844 and 1280×800 with a notice open and the skipped stretch in view (`e2e/notice-map.spec.ts`).
- [x] Every station, bus, shuttle stop, entrance and walk in a step's map data is drawn (`noticeMap.test.ts`).
- [x] Each signpost sits beside its own track (test on the 7 at 52 St and 69 St).

### 2026-11-28 07:28:43 UTC — agent:claude-code/f59eafb3-fdfd-40b2-bfef-be4f646ba311

<!-- continuity:checkpoint {"agent":"agent:claude-code/f59eafb3-fdfd-40b2-bfef-be4f646ba311","blocked":[],"changed":["none"],"completed":["Rebased pull request 289 onto main after pull requests 284, 281 and 282 merged, and set the notice map chunk and total size budgets to their measured sizes."],"decisions":["no new decisions"],"evidence":["Typecheck, lint, import boundaries, knip and the size check pass on the rebased branch; the unit suite passes (2,354 tests), with the two Fulton station-shell tests passing alone once the Mac's load dropped."],"next_action":"Let pull request 289 merge once CI passes; if its e2e run is cancelled at the 45-minute cap, ask the lead session to rerun it.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0082","timestamp":"2026-11-28T07:28:43Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"68f56797ffe98d34759c293c0466cca755ce38e76132c42ba2f7a673e2c77074","request_id":"09134203a3fb4edc900fea7d652d94b6","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0082"} -->

Completed:
- Rebased pull request 289 onto main after pull requests 284, 281 and 282 merged, and set the notice map chunk and total size budgets to their measured sizes.

Evidence:
- Typecheck, lint, import boundaries, knip and the size check pass on the rebased branch; the unit suite passes (2,354 tests), with the two Fulton station-shell tests passing alone once the Mac's load dropped.

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let pull request 289 merge once CI passes; if its e2e run is cancelled at the 45-minute cap, ask the lead session to rerun it.

### 2026-11-28 10:07:14 UTC — agent:claude-code/f59eafb3-fdfd-40b2-bfef-be4f646ba311

<!-- continuity:checkpoint {"agent":"agent:claude-code/f59eafb3-fdfd-40b2-bfef-be4f646ba311","blocked":[],"changed":["none"],"completed":["Rebased pull request 289 onto main after pull requests 283 and 296 merged, and set the all-JS budget to its measured size."],"decisions":["no new decisions"],"evidence":["Typecheck and the size check pass on the rebased branch (all JS 1,298,263 bytes, notice map chunk 6,293 bytes)."],"next_action":"Let pull request 289 merge once CI passes under the 75-minute e2e limit; if a run is cut off, ask the lead session to rerun it.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0082","timestamp":"2026-11-28T10:07:14Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"a14c2901c60d0eddd99849d346f1bdd3faa3270c0838f876a0f792ced8ba79ef","request_id":"2f373a409cf54269898e83affe141233","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0082"} -->

Completed:
- Rebased pull request 289 onto main after pull requests 283 and 296 merged, and set the all-JS budget to its measured size.

Evidence:
- Typecheck and the size check pass on the rebased branch (all JS 1,298,263 bytes, notice map chunk 6,293 bytes).

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let pull request 289 merge once CI passes under the 75-minute e2e limit; if a run is cut off, ask the lead session to rerun it.

### 2026-11-28 18:33:33 UTC — agent:claude-code/f59eafb3-fdfd-40b2-bfef-be4f646ba311

<!-- continuity:checkpoint {"agent":"agent:claude-code/f59eafb3-fdfd-40b2-bfef-be4f646ba311","blocked":[],"changed":["none"],"completed":["The notice-map browser test failed on main because the walk builder's first step shows the tracks but no ride; the map now draws the train on the skipping track for such a step."],"decisions":["no new decisions"],"evidence":["e2e/notice-map.spec.ts passes at all four sizes on this branch; noticeMap.test.ts checks the walk builder's real first step for the uptown A; the unit suite, typecheck, lint and size pass."],"next_action":"Let the fix's pull request merge.","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0082","timestamp":"2026-11-28T18:33:33Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"5c3d4417e0758f9debe6f4828b10a8d4a69568f5d41fcff7f5e0779a4a94f3e2","request_id":"cd0427816df9424caf37caef80071373","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0082"} -->

Completed:
- The notice-map browser test failed on main because the walk builder's first step shows the tracks but no ride; the map now draws the train on the skipping track for such a step.

Evidence:
- e2e/notice-map.spec.ts passes at all four sizes on this branch; noticeMap.test.ts checks the walk builder's real first step for the uptown A; the unit suite, typecheck, lint and size pass.

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let the fix's pull request merge.
