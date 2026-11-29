# Current repository checkpoint

<!-- continuity:current {"active_task": "NMA-0005", "active_task_file": "tasks/TASK-NMA-0005-line-status-eval.md", "protocol_version": "0.1.0-draft", "schema": "project-continuity.current.v1"} -->

Older state: [`history/2026-11.md`](history/2026-11.md) and earlier months in `history/`.

## Current projection

*Updated 2026-11-28. Read this first; it says where the work stands so a new agent does not have to rebuild that from branches and pull requests.*

## In flight

**A restroom inside a mall gave no floor, and GPS cannot tell one (owner, 2026-11-28; #249, branch `feat/249-restroom-floor`).** Rows and cards now say "Level 2, near the food court" or "Inside Macy's, Level 3" from OpenStreetMap's `level`, `level:ref`, the mall or department store around the point and a food court on the same floor; Google's "located in" fills the building where OpenStreetMap has none. The arrival sheet leads with "Go up one level to Level 2". "Which floor are you on?" is asked only when the phone is already inside a multi-floor building. Coverage is thin: 80 of 796 public toilets and 129 business restrooms carry a level, and Queens Center has none. The hours fix before it merged as pull request 317; the Google step there still waits for a `GOOGLE_PLACES_KEY` repository secret. Next: indoor floor maps where OpenStreetMap has rooms (only Staten Island Mall among NYC malls).

**Main stopped deploying after the restroom pick merged: on CI's two CPUs, My train was tapped before the transit layer had registered the lines list, so it asked the agent and the notice-walk layout test waited 30 s for a line that never came (#249, branch `fix/restroom-notice-walk-320`).** My train now waits for the lines list when the transit feature is on, as Restroom already waits for its pick; `e2e/slow-chunks.spec.ts` holds each chunk back six seconds and checks both taps still open what they should. Next: let it merge and confirm main deploys.

**A trip that changed from a train to a bus came up whichever stairs were nearest the destination, walked to the bus as a transfer inside the station, and showed both rides as a flat map (owner approved the hybrid walk prototype on 2026-11-28; branch `feat/208-hybrid-trip-walk`, task NMA-0106, refs #208).** The planner (`server/features/agent/otp.ts`) now picks the exit nearest the next bus stop, or a working elevator with Elevators only, and walks from it on the street. The walk says whether to cross for the stop and which side it is on (`crossing.ts`), using where Bus Time puts the stop against the bus's route line. Off a bus, the walk ends at the station's nearest way in. A trip now plays in the new Auto view by default: 3D on the rides and in stations we have no inside for, Street on the walks, the station walk where we have one (Fulton St), and the whole trip at the end. Map, 3D and Street each keep one view. The trip sheet plays by itself with back and next arrows; Play and Pause are gone from it. Next: let the pull request merge, then check a Bedford Park Blvd to Woodlawn trip on the live site.

## Next

- **Hands-free voice takes one turn at a time, and nobody has measured how long a turn takes (owner, 2026-11-28; issue 299, task NMA-0096).** `docs/PLAN-livekit-hands-free.md` plans a live LiveKit call behind a `liveCall` flag, reusing design-bakery's worker and the speech gateway's existing `nyc-map` route, with no routing change and no cloud speech. First move: measure today's hands-free turn end to end. Two questions wait for the owner: where the worker lives, and whose LiveKit server it uses.
- The app has too many buttons and screens that do the same job: `docs/design/screen-inventory/index.html` (2026-11-27) shows 104 screens at phone and desktop size from main, 27 reviewed with numbered defects, and the five changes that would fix the most screens. The owner set it aside for later; start a UI makeover from it.
- **The underground guide plan had no page people outside a chat could open (owner, 2026-11-27; issue #290).** `public/underground/index.html` puts it on the site at `/underground/`: the three-stage goal (camera on, phone in a pocket, a watch), what we tried, the 3D walk's problems, the 86 St barometer and GPS charts, a map of what each technology can do, the four tests, our data and station coverage, contributor tasks by device, and a scanning guide for iPhone Pro and iPad Pro owners. Keep it in step with issue #290 when a test result or decision lands. A separate home page for pages like this and `/partners/` is a question for the UI issues work.
