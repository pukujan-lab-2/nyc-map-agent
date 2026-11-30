# Current repository checkpoint

<!-- continuity:current {"active_task": "NMA-0005", "active_task_file": "tasks/TASK-NMA-0005-line-status-eval.md", "protocol_version": "0.1.0-draft", "schema": "project-continuity.current.v1"} -->

Older state: [`history/2026-11.md`](history/2026-11.md) and earlier months in `history/`.

## Current projection

*Updated 2026-11-30. Read this first; it says where the work stands so a new agent does not have to rebuild that from branches and pull requests.*

## In flight

**At Times Square on 2026-11-29, coming back from Google Maps, the page had reloaded: the walk was gone, the map showed the whole city and the dot came back a block off (task NMA-0139, branch `fix/walk-resume`).** While a walk to a restroom runs, this tab's session storage keeps its destination, when it started and the last spot walking guidance believed (`src/lib/store/walkResume.ts`); the map's last view is kept there too. After a reload within two hours the walk starts again to the same place, from that spot if it is under ten minutes old, the map opens where it was, and guidance starts believing that spot, so a coarse first reading cannot move the dot. The record is cleared when the walk ends, arrives or another route replaces it. Next: let it merge, then switch apps for a few minutes during a real walk.

**The free restroom inside Times Sq-42 St station was not on our map, and the shared restroom data was read only when someone asked (owner, 2026-11-30; task NMA-0140, branch `feat/restroom-sources`).** Restrooms inside subway stations now come from the MTA's monthly station amenities on data.ny.gov (59 stations, one restroom each, at the station's position), read by the server every 12 hours and served at `/api/v1/restrooms/stations` in the public restrooms' shape. The app adds them to the public list, so they show on the map and in the list, with the MTA's stated hours (7 AM to 7 PM, closed noon to 1 PM). The five the city list already has are not shown twice. The shared scrape is now read when the server starts and checked every minute, reading what changed once its copy is 15 minutes old. Next: let it merge; the owner saw the Times Square one open late at night, so riders' answers should be able to say so.

## Next

- **Hands-free voice takes one turn at a time, and nobody has measured how long a turn takes (owner, 2026-11-28; issue 299, task NMA-0096).** `docs/PLAN-livekit-hands-free.md` plans a live LiveKit call behind a `liveCall` flag, reusing design-bakery's worker and the speech gateway's existing `nyc-map` route, with no routing change and no cloud speech. First move: measure today's hands-free turn end to end. Two questions wait for the owner: where the worker lives, and whose LiveKit server it uses.
- The app has too many buttons and screens that do the same job: `docs/design/screen-inventory/index.html` (2026-11-27) shows 104 screens at phone and desktop size from main, 27 reviewed with numbered defects, and the five changes that would fix the most screens. The owner set it aside for later; start a UI makeover from it.
- **The underground guide plan had no page people outside a chat could open (owner, 2026-11-27; issue #290).** `public/underground/index.html` puts it on the site at `/underground/`: the three-stage goal (camera on, phone in a pocket, a watch), what we tried, the 3D walk's problems, the 86 St barometer and GPS charts, a map of what each technology can do, the four tests, our data and station coverage, contributor tasks by device, and a scanning guide for iPhone Pro and iPad Pro owners. Keep it in step with issue #290 when a test result or decision lands. A separate home page for pages like this and `/partners/` is a question for the UI issues work.
