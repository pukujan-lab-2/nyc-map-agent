# TASK-NMA-0102 — Contract Stream Route

<!-- continuity:task {"acceptance":["the contract job leaves out /api/v1/live/{code}/watch","the same Schemathesis command finishes against the live site well inside 15 minutes"],"depends_on":[],"goal":"Stop the post-deploy contract check from hanging on the live phone demo's server-sent-events route, so main's CI run ends green.","id":"NMA-0102","issue_url":"https://github.com/pukujan-lab-2/nyc-map-agent/issues/50","next_action":"let the pull request merge and confirm the next main run's contract job passes","owner":"agent:claude-code/a0ddded4-f8b2-47ac-8c96-8f125bb721f9","priority":"P2","protocol_version":"0.1.0-draft","schema":"project-continuity.task.v1","status":"active","why":"Every main run on 2026-11-28 showed as cancelled: the deploy passed, then the contract check waited on a stream that never ends until its 15-minute limit."} -->

- Status: active
- Owner: agent:claude-code/a0ddded4-f8b2-47ac-8c96-8f125bb721f9
- Priority: P2
- Depends on: none

## Goal

Stop the post-deploy contract check from hanging on the live phone demo's server-sent-events route, so main's CI run ends green.

## Why

Every main run on 2026-11-28 showed as cancelled. The deploy passed, then the contract check sent a GET to `/api/v1/live/{code}/watch`, a server-sent-events stream that never ends, and waited until its 15-minute limit.

## Allowed files

- `.github/workflows/ci.yml` (the contract job's exclude list and comment)
- `checkpoints/CURRENT.md`, this task file

## Acceptance criteria

- [x] The contract job leaves out `/api/v1/live/{code}/watch`.
- [ ] The same Schemathesis command finishes against the live site well inside 15 minutes.

### 2026-11-28 15:12:40 UTC — agent:claude-code/a0ddded4-f8b2-47ac-8c96-8f125bb721f9

<!-- continuity:checkpoint {"agent":"agent:claude-code/a0ddded4-f8b2-47ac-8c96-8f125bb721f9","blocked":[],"changed":["none"],"completed":["The post-deploy contract check leaves out the live demo's never-ending event stream"],"decisions":["no new decisions"],"evidence":["Every main contract job on 2026-11-28 hung after loading the spec until its 15-minute limit; curl on /api/v1/live/ABCD/watch returns text/event-stream and never ends"],"evidence_class":"observed","next_action":"Let the pull request merge and confirm the next main run's contract job passes","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0102","timestamp":"2026-11-28T15:12:40Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"8f84b84fe6fe3b0858053aed504cc15ca9a21672cc9384431ca18ee5768eafca","request_id":"36f2fe8756c5459d982d145f2b9d9c6a","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0102"} -->

Completed:
- The post-deploy contract check leaves out the live demo's never-ending event stream

Evidence:
- Every main contract job on 2026-11-28 hung after loading the spec until its 15-minute limit; curl on /api/v1/live/ABCD/watch returns text/event-stream and never ends

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let the pull request merge and confirm the next main run's contract job passes

### 2026-11-28 16:59:27 UTC — agent:claude-code/a0ddded4-f8b2-47ac-8c96-8f125bb721f9

<!-- continuity:checkpoint {"agent":"agent:claude-code/a0ddded4-f8b2-47ac-8c96-8f125bb721f9","blocked":[],"changed":["none"],"completed":["Rebased onto main after the restrooms merge"],"decisions":["no new decisions"],"evidence":["The api check read main's new restroom routes as removed because the branch predated them"],"evidence_class":"observed","next_action":"Let the pull request merge and confirm the next main run's contract job passes","protocol_version":"0.1.0-draft","schema":"project-continuity.checkpoint.v1","task_id":"NMA-0102","timestamp":"2026-11-28T16:59:27Z"} -->
<!-- continuity:checkpoint-operation {"payload_sha256":"8e85decdd20e8525f6f222b06fbd2c31348c83d5bd954e31dc577fd6c5248936","request_id":"9bb7b655ceb243e4a7cf9cc8e8be832a","schema":"project-continuity.checkpoint-operation.v1","task_id":"NMA-0102"} -->

Completed:
- Rebased onto main after the restrooms merge

Evidence:
- The api check read main's new restroom routes as removed because the branch predated them

Decisions:
- no new decisions

Changed:
- none

Blocked/uncertain:
- none

Next:
- Let the pull request merge and confirm the next main run's contract job passes
