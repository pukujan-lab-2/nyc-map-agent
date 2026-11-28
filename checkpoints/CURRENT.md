# Current repository checkpoint

<!-- continuity:current {"active_task": "NMA-0005", "active_task_file": "tasks/TASK-NMA-0005-line-status-eval.md", "protocol_version": "0.1.0-draft", "schema": "project-continuity.current.v1"} -->

Older state: [`history/2026-11.md`](history/2026-11.md) and earlier months in `history/`.

## Current projection

*Updated 2026-11-28. Read this first; it says where the work stands so a new agent does not have to rebuild that from branches and pull requests.*

## In flight

**At Queens Center the restroom pick said "Nothing nearby is open now" over four places whose hours were simply unknown (owner, 2026-11-28; #249, branch `feat/249-restroom-hours-google`).** The heading now says "No hours for the nearest ones" unless every nearby restroom is known closed, rows say "Open now · until 9 PM", "Closed · opens 10 AM" or "No hours listed", and business hours OpenStreetMap lacks come from Google Places, kept in `core.place_toilet_google` and hidden once over 7 days old. The ingest workflow now runs the restroom sources nightly. Next: the owner adds a `GOOGLE_PLACES_KEY` repository secret (there is no Google key in the vault yet, and the local vault grant has expired); until then the Google step skips. Floor and landmark, then indoor floor maps, follow as two more pull requests.

**Main stopped deploying after the restroom pick merged: on CI's two CPUs, My train was tapped before the transit layer had registered the lines list, so it asked the agent and the notice-walk layout test waited 30 s for a line that never came (#249, branch `fix/restroom-notice-walk-320`).** My train now waits for the lines list when the transit feature is on, as Restroom already waits for its pick; `e2e/slow-chunks.spec.ts` holds each chunk back six seconds and checks both taps still open what they should. Next: let it merge and confirm main deploys.

## Next

- **Hands-free voice takes one turn at a time, and nobody has measured how long a turn takes (owner, 2026-11-28; issue 299, task NMA-0096).** `docs/PLAN-livekit-hands-free.md` plans a live LiveKit call behind a `liveCall` flag, reusing design-bakery's worker and the speech gateway's existing `nyc-map` route, with no routing change and no cloud speech. First move: measure today's hands-free turn end to end. Two questions wait for the owner: where the worker lives, and whose LiveKit server it uses.
- The app has too many buttons and screens that do the same job: `docs/design/screen-inventory/index.html` (2026-11-27) shows 104 screens at phone and desktop size from main, 27 reviewed with numbered defects, and the five changes that would fix the most screens. The owner set it aside for later; start a UI makeover from it.
- **The underground guide plan had no page people outside a chat could open (owner, 2026-11-27; issue #290).** `public/underground/index.html` puts it on the site at `/underground/`: the three-stage goal (camera on, phone in a pocket, a watch), what we tried, the 3D walk's problems, the 86 St barometer and GPS charts, a map of what each technology can do, the four tests, our data and station coverage, contributor tasks by device, and a scanning guide for iPhone Pro and iPad Pro owners. Keep it in step with issue #290 when a test result or decision lands. A separate home page for pages like this and `/partners/` is a question for the UI issues work.
