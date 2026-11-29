# Current repository checkpoint

<!-- continuity:current {"active_task": "NMA-0005", "active_task_file": "tasks/TASK-NMA-0005-line-status-eval.md", "protocol_version": "0.1.0-draft", "schema": "project-continuity.current.v1"} -->

Older state: [`history/2026-11.md`](history/2026-11.md) and earlier months in `history/`.

## Current projection

*Updated 2026-11-29. Read this first; it says where the work stands so a new agent does not have to rebuild that from branches and pull requests.*

## In flight

**Street view drew every road at half its width, so a 50 ft Broadway in Elmhurst looked one lane wide with concrete out to the buildings (owner, 2026-11-29; #331, branch `fix/331-street-widths`).** `src/lib/map/basemap.ts` turned metres into pixels with the 256 px tile figure; MapLibre's world is 512 px wide at zoom 0. With the 512 px figure, and widths now picked by road class and one-way flag from the city's kerb-to-kerb data, Broadway is drawn 15 m (real 15.2 m, was 8 m) and a one-way side street 9 m (real 9.1 m, was 5.5 m). Before and after frames are in `docs/design/street-widths/`. Next: let it merge and look at Broadway and Dongan Avenue on the live site. Per-street widths would need the city's centreline widths in a tile layer; the map tiles carry no lane count.

**Notice walks said "The notice does not say where it stops" and similar lines about the notice itself (owner, 2026-11-29; #208, task NMA-0124, branch `fix/notice-no-meta-lines`).** The owner's rule: no sentence talks about the notice or our data, and what isn't known is left out. Seven sentence patterns lose that clause, so the 1's 125 St skip now reads "Take the M125 bus to 125 Street on the A, B, C and D." The live-feed check found 64 such lines across today's notices and finds none now. A unit test checks every walk in the saved feed. The overview-once fix before this one is on main (#324). Next: let it merge. The outage walks still say "no elevator entrance is listed"; that text belongs to the elevator session.

**In the restroom list a rider had to pick a row and then reach for shared buttons under it, and "Preview in Street view" wrapped to two lines (owner, Queens, 2026-11-29; #249, branch `feat/restroom-row-go`).** Each row now has Google Maps' round walk button that starts walking guidance at once, and tapping the row opens that restroom's card (hours, the warning, the photo, Walk me there, Preview in Street view) with Back to the list. Rows no longer repeat "No hours listed" under the heading that says it. Next: let it merge and check it on a phone in Queens.

**A step-free detour at 231 St jumped back to "Do you need an elevator?" instead of playing (found walking main at 390×844 on 2026-11-29; branch `fix/outage-detour-bounce`, task NMA-0123, refs #208).** The outage walk wording fixes (#321) are on main. The cause: the line panel builds its notices again on every live train update, so the outage walk got a new list of the same outages every few seconds, and the shared ask player started over on the new plan. `OutageWalkCard.tsx` now rebuilds the walk only when what the MTA says about those outages changes. Every chip of every elevator outage in the live feed has steps to play (47 chips at 16 stations: 39 on the map, 8 as a trip). The walk-builder session is fixing the overview replay in `AskWalk.tsx` at the same time.

## Next

- **Hands-free voice takes one turn at a time, and nobody has measured how long a turn takes (owner, 2026-11-28; issue 299, task NMA-0096).** `docs/PLAN-livekit-hands-free.md` plans a live LiveKit call behind a `liveCall` flag, reusing design-bakery's worker and the speech gateway's existing `nyc-map` route, with no routing change and no cloud speech. First move: measure today's hands-free turn end to end. Two questions wait for the owner: where the worker lives, and whose LiveKit server it uses.
- The app has too many buttons and screens that do the same job: `docs/design/screen-inventory/index.html` (2026-11-27) shows 104 screens at phone and desktop size from main, 27 reviewed with numbered defects, and the five changes that would fix the most screens. The owner set it aside for later; start a UI makeover from it.
- **The underground guide plan had no page people outside a chat could open (owner, 2026-11-27; issue #290).** `public/underground/index.html` puts it on the site at `/underground/`: the three-stage goal (camera on, phone in a pocket, a watch), what we tried, the 3D walk's problems, the 86 St barometer and GPS charts, a map of what each technology can do, the four tests, our data and station coverage, contributor tasks by device, and a scanning guide for iPhone Pro and iPad Pro owners. Keep it in step with issue #290 when a test result or decision lands. A separate home page for pages like this and `/partners/` is a question for the UI issues work.
