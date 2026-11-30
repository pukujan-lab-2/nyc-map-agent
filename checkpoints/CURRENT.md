# Current repository checkpoint

<!-- continuity:current {"active_task": "NMA-0005", "active_task_file": "tasks/TASK-NMA-0005-line-status-eval.md", "protocol_version": "0.1.0-draft", "schema": "project-continuity.current.v1"} -->

Older state: [`history/2026-11.md`](history/2026-11.md) and earlier months in `history/`.

## Current projection

*Updated 2026-11-30. Read this first; it says where the work stands so a new agent does not have to rebuild that from branches and pull requests.*

## In flight

**In the cartoon street view on Broadway at Elmhurst Av a pale, streaky, see-through band ran across the shop fronts where the walls meet the sidewalk (owner, 2026-11-30; task NMA-0145, branch `fix/cel-sidewalk-band`).** The basemap's flat 2D building footprints (layer `building`) draw after the cartoon city and painted over its wall bases. The cartoon city now hides that layer while it shows, as it already hid the old 3D walls and signs, and puts it back when it switches off. Next: let it merge, then look at Broadway at Elmhurst Av in street view.

**In a light theme the bottom sheet's grey lines ("Public · free", "Open now…", the heading's subtitle) were unreadable: the sheet is dark glass in every theme, but the text on it took the light theme's dark greys, and over a pale map the 55% glass turned mid-grey (owner, 2026-11-30; task NMA-0144, branch `fix/restroom-sheet-light-text`).** `.task-panel` now gives its contents the dark-glass text colours in every theme, and in the light themes (ivory, dusk, MTA) the glass is 90% solid with dark surfaces and a light button colour. The restroom pick's layout test checks every line reads at 4.5:1 or better over a white map. Next: let it merge.

**In Elmhurst on 2026-11-30 the restroom list headed "Open now, nearest first" put a 16-minute station above a 1-minute playground, and playgrounds that had opened read "Hours may have changed" (task NMA-0143, branch `fix/restroom-order-spec`).** The order is now specified in `docs/PDD.md` ("Restroom list order"): open, unknown, reported, closed, each nearest first, kind and riders' confirmations only breaking ties of the same whole minute, at most 8 guesses among 20. The phone fetches the public, business and shared lists again every 5 minutes. The chat ranks the same way. Checked by metamorphic tests (8 relations over 300 generated lists) and a hidden holdout of 25 cases written from the owner's evidence by an agent that never saw the code. Next: let it merge, then open the list in Elmhurst.

**Street view stood the camera 0.7 m above the pavement, not 1.7 m, whenever it opened at an exact spot (a restroom's or a place's Street view): MapLibre dropped the look target's 1 m height while the map was still clamped to the ground, and nothing re-placed the camera until the first step (found in the #341 corner audit, 2026-11-30; branch `fix/street-eye-height`).** The map is unclamped before the camera moves, and the walk loop re-places the eye whenever the map's centre height no longer matches it. `e2e/street-entry.spec.ts` checks 1.7 m. Next: let it merge, then re-run the cartoon city's corner audit.

## Next

- **Hands-free voice takes one turn at a time, and nobody has measured how long a turn takes (owner, 2026-11-28; issue 299, task NMA-0096).** `docs/PLAN-livekit-hands-free.md` plans a live LiveKit call behind a `liveCall` flag, reusing design-bakery's worker and the speech gateway's existing `nyc-map` route, with no routing change and no cloud speech. First move: measure today's hands-free turn end to end. Two questions wait for the owner: where the worker lives, and whose LiveKit server it uses.
- The app has too many buttons and screens that do the same job: `docs/design/screen-inventory/index.html` (2026-11-27) shows 104 screens at phone and desktop size from main, 27 reviewed with numbered defects, and the five changes that would fix the most screens. The owner set it aside for later; start a UI makeover from it.
- **The underground guide plan had no page people outside a chat could open (owner, 2026-11-27; issue #290).** `public/underground/index.html` puts it on the site at `/underground/`: the three-stage goal (camera on, phone in a pocket, a watch), what we tried, the 3D walk's problems, the 86 St barometer and GPS charts, a map of what each technology can do, the four tests, our data and station coverage, contributor tasks by device, and a scanning guide for iPhone Pro and iPad Pro owners. Keep it in step with issue #290 when a test result or decision lands. A separate home page for pages like this and `/partners/` is a question for the UI issues work.
