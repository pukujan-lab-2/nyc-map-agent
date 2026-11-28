# Current repository checkpoint

<!-- continuity:current {"active_task": "NMA-0005", "active_task_file": "tasks/TASK-NMA-0005-line-status-eval.md", "protocol_version": "0.1.0-draft", "schema": "project-continuity.current.v1"} -->

Older state: [`history/2026-11.md`](history/2026-11.md) and earlier months in `history/`.

## Current projection

*Updated 2026-11-28. Read this first; it says where the work stands so a new agent does not have to rebuild that from branches and pull requests.*

## In flight

**Main stopped deploying after the restroom pick merged: on CI's two CPUs, My train was tapped before the transit layer had registered the lines list, so it asked the agent and the notice-walk layout test waited 30 s for a line that never came (#249, branch `fix/restroom-notice-walk-320`).** My train now waits for the lines list when the transit feature is on, as Restroom already waits for its pick; `e2e/slow-chunks.spec.ts` holds each chunk back six seconds and checks both taps still open what they should. Next: let it merge and confirm main deploys.

**Every tap on a notice waited for its steps to be spoken on the spot, about a second for each new sentence and five on a cold start, and the same sentence was made again for every rider (task NMA-0084, branch `feat/walk-audio-cache`, pull request 288 on main after 287 merged; owner, 2026-11-27).** The server now reads the MTA's notices for the next eight days every 30 seconds. For each new or changed notice it lists every sentence its walks can say, for every line, stop and trip. A queue then asks the speech gateway for the missing ones, one at a time, waiting while a rider's own speech is in flight. Clips are files in `SPEECH_CACHE_DIR` with a row each in `core.speech_clips`, named by a hash of the words, language and voice, so a sentence two notices share is one file. The phone plays the clip from `GET /api/tts/clip/<key>` and falls back to live speech, then its own voice; the offline worker keeps the last 200 clips. A clip no notice uses is deleted after 7 days unplayed. A local run on the live feed made all 946 English sentences (209 MB) for 292 notices. English only until plan step 7 ships the other languages' sentences. Next: once it merges, check the clip folder fills on the server (`clips` in `/api/agent/health`).

**Panels opened in about six places on a laptop (#180, pull request #295, branch `feat/one-sheet`, task NMA-0098).** Every panel is now a view of one sheet (`src/lib/store/pullSheet.ts`): the bottom sheet on a phone, one left card with the chat bar at its foot from 640 px. Walking and following keep a top banner; the top right is a map-style button over Locate. Next: CI on #295; the skip-notice test at 1280 px also fails on #287 without this change.

## Next

- **Hands-free voice takes one turn at a time, and nobody has measured how long a turn takes (owner, 2026-11-28; issue 299, task NMA-0096).** `docs/PLAN-livekit-hands-free.md` plans a live LiveKit call behind a `liveCall` flag, reusing design-bakery's worker and the speech gateway's existing `nyc-map` route, with no routing change and no cloud speech. First move: measure today's hands-free turn end to end. Two questions wait for the owner: where the worker lives, and whose LiveKit server it uses.
- The app has too many buttons and screens that do the same job: `docs/design/screen-inventory/index.html` (2026-11-27) shows 104 screens at phone and desktop size from main, 27 reviewed with numbered defects, and the five changes that would fix the most screens. The owner set it aside for later; start a UI makeover from it.
- **The underground guide plan had no page people outside a chat could open (owner, 2026-11-27; issue #290).** `public/underground/index.html` puts it on the site at `/underground/`: the three-stage goal (camera on, phone in a pocket, a watch), what we tried, the 3D walk's problems, the 86 St barometer and GPS charts, a map of what each technology can do, the four tests, our data and station coverage, contributor tasks by device, and a scanning guide for iPhone Pro and iPad Pro owners. Keep it in step with issue #290 when a test result or decision lands. A separate home page for pages like this and `/partners/` is a question for the UI issues work.
