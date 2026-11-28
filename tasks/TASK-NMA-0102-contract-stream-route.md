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
