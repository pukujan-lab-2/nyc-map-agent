# TASK-NMA-0134 — Capacitor App Shell

<!-- continuity:task {"acceptance":["replace this with observable, task-specific acceptance checks"],"depends_on":[],"goal":"The web app runs as an iPhone and Android app through Capacitor, with native location that keeps a walk going with the screen locked, a native compass and the barometer, each falling back to the web","id":"NMA-0134","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/342","next_action":"define scope and observable acceptance checks, then begin bounded work","owner":"claude","priority":"P1","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Owner, 2026-11-30: release the app on the App Store and Play Store, because the website cannot read the barometer, keep guiding a locked phone, or use the compass without a permission tap"} -->

- Status: active
- Owner: claude
- Priority: P1
- Depends on: none

## Goal

The web app runs as an iPhone and Android app through Capacitor, with native location that keeps a walk going with the screen locked, a native compass and the barometer, each falling back to the web

## Why

Owner, 2026-11-30: release the app on the App Store and Play Store, because the website cannot read the barometer, keep guiding a locked phone, or use the compass without a permission tap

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

### 2026-11-30 06:28:25 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":["No Xcode on this Mac (17 GB free), so the first simulator and emulator runs happen in CI"],"changed":["ios/, android/, native/sensors, src/lib/native, server/app.ts, docs/APP_RELEASE.md, .github/workflows/app-shell.yml"],"completed":["Capacitor 8 shell for iOS and Android around the existing web build; native location with background updates during a walk, native compass and barometer behind adapters in src/lib/native with web fallbacks; CORS for the app origins; docs/APP_RELEASE.md; CI workflow that builds and screenshots both apps"],"decisions":["no new decisions"],"evidence":["Type check, lint, knip and dependency-cruiser pass locally; new unit tests for the API rewrite, native location mapping and server CORS pass; pull request 343 open with auto-merge armed"],"next_action":"Read the app shell CI screenshots and console logs, record what broke on issue 342, then the owner picks the app id and creates the store accounts","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0134","timestamp":"2026-11-30T06:28:25Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"de8193498a5bbb9398e792a87b68ab147be4610ebe70c33df4ed186d7a438483","request_id":"ab7915ac4f284a49a53357ce508c64de","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0134"} -->

Completed:
- Capacitor 8 shell for iOS and Android around the existing web build; native location with background updates during a walk, native compass and barometer behind adapters in src/lib/native with web fallbacks; CORS for the app origins; docs/APP_RELEASE.md; CI workflow that builds and screenshots both apps

Evidence:
- Type check, lint, knip and dependency-cruiser pass locally; new unit tests for the API rewrite, native location mapping and server CORS pass; pull request 343 open with auto-merge armed

Decisions:
- no new decisions

Changed:
- ios/, android/, native/sensors, src/lib/native, server/app.ts, docs/APP_RELEASE.md, .github/workflows/app-shell.yml

Blocked/uncertain:
- No Xcode on this Mac (17 GB free), so the first simulator and emulator runs happen in CI

Next:
- Read the app shell CI screenshots and console logs, record what broke on issue 342, then the owner picks the app id and creates the store accounts

### 2026-11-30 06:32:05 UTC — claude-code

<!-- continuity:checkpoint {"agent":"claude-code","blocked":[],"changed":["none"],"completed":["Size budget: Capacitor's bridge in its own chunk and budget; the all-JS total raised 3 kB for the native adapters"],"decisions":["no new decisions"],"evidence":["Full unit suite passes locally (2748 tests); pnpm size passes"],"next_action":"Read the app shell CI screenshots and console logs, record what broke on issue 342, then the owner picks the app id and creates the store accounts","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0134","timestamp":"2026-11-30T06:32:05Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"0cd5b268c1e1efb5b8e58c9c32e237f384d4e8ebbaf03a314c759a652757c935","request_id":"e587c924568c455ba20fbb17892522fe","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0134"} -->

Completed:
- Size budget: Capacitor's bridge in its own chunk and budget; the all-JS total raised 3 kB for the native adapters

Evidence:
- Full unit suite passes locally (2748 tests); pnpm size passes

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Read the app shell CI screenshots and console logs, record what broke on issue 342, then the owner picks the app id and creates the store accounts

## Handoff

Read PROJECT → CURRENT → this task → minimum relevant spec. Checkpoint before stopping.
