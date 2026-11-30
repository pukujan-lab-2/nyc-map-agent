# Current repository checkpoint

<!-- continuity:current {"active_task": "NMA-0005", "active_task_file": "tasks/TASK-NMA-0005-line-status-eval.md", "protocol_version": "0.1.0-draft", "schema": "project-continuity.current.v1"} -->

Older state: [`history/2026-11.md`](history/2026-11.md) and earlier months in `history/`.

## Current projection

*Updated 2026-11-30. Read this first; it says where the work stands so a new agent does not have to rebuild that from branches and pull requests.*

## In flight

**The owner called today's street view ugly (stretched window textures on boxes, roads as overlapping strips) and picked a cel-shaded cartoon city from a four-look prototype (owner, 2026-11-30; #341 step 1, branch `feat/341-cel-city`, pull request #346).** Behind the `celCity` flag, off by default (`?flags=+celCity`), Street view within 350 m of Joju on Broadway in Elmhurst draws buildings from a CC0 kit made in this repo (`scripts/build-cel-kit.ts`, 12 kB gzipped, kept in Cache Storage) on their real footprints, styled by age and floors with windows, stoops, fire escapes, cornices, water tanks and shop fronts by OSM kind with readable signs; streets are one surface with rounded kerbs, crosswalks and centre lines; flat toon colours, ink outlines, sun shadows, and full, lite and low tiers stepped down by a frame-rate governor and Eco mode. Trains, buses and bus stops are untouched. Planning lives in `src/lib/map/celCityPlan.ts`, drawing in `src/lib/map/three/celCity.ts`; before and after frames and the tier table are in `docs/design/cel-city/`, the harness is `scripts/measure-cel-city.ts`. With the CPU slowed 4x (the GPU not) it keeps pace with today's look while dragging and walking and uses fewer draw calls, but replanning the block as tiles arrive still costs a 240 to 300 ms frame now and then, against 75 ms today. Next: the owner reviews the block; move planning into a worker before rolling out further.

## Next

- **Hands-free voice takes one turn at a time, and nobody has measured how long a turn takes (owner, 2026-11-28; issue 299, task NMA-0096).** `docs/PLAN-livekit-hands-free.md` plans a live LiveKit call behind a `liveCall` flag, reusing design-bakery's worker and the speech gateway's existing `nyc-map` route, with no routing change and no cloud speech. First move: measure today's hands-free turn end to end. Two questions wait for the owner: where the worker lives, and whose LiveKit server it uses.
- The app has too many buttons and screens that do the same job: `docs/design/screen-inventory/index.html` (2026-11-27) shows 104 screens at phone and desktop size from main, 27 reviewed with numbered defects, and the five changes that would fix the most screens. The owner set it aside for later; start a UI makeover from it.
- **The underground guide plan had no page people outside a chat could open (owner, 2026-11-27; issue #290).** `public/underground/index.html` puts it on the site at `/underground/`: the three-stage goal (camera on, phone in a pocket, a watch), what we tried, the 3D walk's problems, the 86 St barometer and GPS charts, a map of what each technology can do, the four tests, our data and station coverage, contributor tasks by device, and a scanning guide for iPhone Pro and iPad Pro owners. Keep it in step with issue #290 when a test result or decision lands. A separate home page for pages like this and `/partners/` is a question for the UI issues work.
