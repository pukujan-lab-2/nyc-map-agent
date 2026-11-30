# Current repository checkpoint

<!-- continuity:current {"active_task": "NMA-0005", "active_task_file": "tasks/TASK-NMA-0005-line-status-eval.md", "protocol_version": "0.1.0-draft", "schema": "project-continuity.current.v1"} -->

Older state: [`history/2026-11.md`](history/2026-11.md) and earlier months in `history/`.

## Current projection

*Updated 2026-11-29. Read this first; it says where the work stands so a new agent does not have to rebuild that from branches and pull requests.*

## In flight

**In street view an optician on Broadway in Elmhurst wore a pharmacy's cross on a panel out on the sidewalk, short shop names were squeezed unreadable, and the wall beside Joju flickered (owner, 2026-11-29; #335, branch `fix/335-storefront-fronts`).** Only a shop of that very kind now gets a themed front, everything else the plain one; signs are drawn at their plate's shape and run across the front just above it; fronts are set into the wall as MapLibre draws it and never wider than it, and a shop the tiles put on a corner sliver moves to its building's nearest real wall. The flicker came from the noise and crash grid kept at street level as 0.5 m translucent slabs over every wall's foot, and from fronts 6 cm off the wall with no depth bias; the slabs are off at street level and fronts win by polygon offset. At Joju the flipping pixels went from 4,319 to 895. Frames and counts are in `docs/design/storefronts/`. Next: let it merge. Where two building walls in the city tiles coincide they still flicker unless a front covers them; that needs the tiles rebuilt.

## Next

- **Hands-free voice takes one turn at a time, and nobody has measured how long a turn takes (owner, 2026-11-28; issue 299, task NMA-0096).** `docs/PLAN-livekit-hands-free.md` plans a live LiveKit call behind a `liveCall` flag, reusing design-bakery's worker and the speech gateway's existing `nyc-map` route, with no routing change and no cloud speech. First move: measure today's hands-free turn end to end. Two questions wait for the owner: where the worker lives, and whose LiveKit server it uses.
- The app has too many buttons and screens that do the same job: `docs/design/screen-inventory/index.html` (2026-11-27) shows 104 screens at phone and desktop size from main, 27 reviewed with numbered defects, and the five changes that would fix the most screens. The owner set it aside for later; start a UI makeover from it.
- **The underground guide plan had no page people outside a chat could open (owner, 2026-11-27; issue #290).** `public/underground/index.html` puts it on the site at `/underground/`: the three-stage goal (camera on, phone in a pocket, a watch), what we tried, the 3D walk's problems, the 86 St barometer and GPS charts, a map of what each technology can do, the four tests, our data and station coverage, contributor tasks by device, and a scanning guide for iPhone Pro and iPad Pro owners. Keep it in step with issue #290 when a test result or decision lands. A separate home page for pages like this and `/partners/` is a question for the UI issues work.
