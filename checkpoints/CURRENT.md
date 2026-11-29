# Current repository checkpoint

<!-- continuity:current {"active_task": "NMA-0005", "active_task_file": "tasks/TASK-NMA-0005-line-status-eval.md", "protocol_version": "0.1.0-draft", "schema": "project-continuity.current.v1"} -->

Older state: [`history/2026-11.md`](history/2026-11.md) and earlier months in `history/`.

## Current projection

*Updated 2026-11-28. Read this first; it says where the work stands so a new agent does not have to rebuild that from branches and pull requests.*

## In flight

**A walk that asks started over from its overview about half a minute after a chip, and the owner wanted no questions on a notice's stops (owner, 2026-11-29; #208, task NMA-0118, branch `fix/ask-overview-once`).** The line panel rebuilds its notices on every 30-second live refresh, and the shared ask player took the rebuilt walk for a new one; it now keeps the walk already open when its words have not changed. A notice's "To 125 St" chips ask nothing: left alone they play in turn on the notice's map and the walk ends after the last, and a tap plays only that stop. Elevators keep "Do you need an elevator?", and the step-free detours after it play the same way. Next: let it merge, then walk the 125 St escalator and a skip notice on a phone past a refresh.

**In the restroom list a rider had to pick a row and then reach for shared buttons under it, and "Preview in Street view" wrapped to two lines (owner, Queens, 2026-11-29; #249, branch `feat/restroom-row-go`).** Each row now has Google Maps' round walk button that starts walking guidance at once, and tapping the row opens that restroom's card (hours, the warning, the photo, Walk me there, Preview in Street view) with Back to the list. Rows no longer repeat "No hours listed" under the heading that says it. Next: let it merge and check it on a phone in Queens.

## Next

- **Hands-free voice takes one turn at a time, and nobody has measured how long a turn takes (owner, 2026-11-28; issue 299, task NMA-0096).** `docs/PLAN-livekit-hands-free.md` plans a live LiveKit call behind a `liveCall` flag, reusing design-bakery's worker and the speech gateway's existing `nyc-map` route, with no routing change and no cloud speech. First move: measure today's hands-free turn end to end. Two questions wait for the owner: where the worker lives, and whose LiveKit server it uses.
- The app has too many buttons and screens that do the same job: `docs/design/screen-inventory/index.html` (2026-11-27) shows 104 screens at phone and desktop size from main, 27 reviewed with numbered defects, and the five changes that would fix the most screens. The owner set it aside for later; start a UI makeover from it.
- **The underground guide plan had no page people outside a chat could open (owner, 2026-11-27; issue #290).** `public/underground/index.html` puts it on the site at `/underground/`: the three-stage goal (camera on, phone in a pocket, a watch), what we tried, the 3D walk's problems, the 86 St barometer and GPS charts, a map of what each technology can do, the four tests, our data and station coverage, contributor tasks by device, and a scanning guide for iPhone Pro and iPad Pro owners. Keep it in step with issue #290 when a test result or decision lands. A separate home page for pages like this and `/partners/` is a question for the UI issues work.
