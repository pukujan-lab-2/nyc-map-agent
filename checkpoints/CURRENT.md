# Current repository checkpoint

<!-- continuity:current {"active_task": "NMA-0005", "active_task_file": "tasks/TASK-NMA-0005-line-status-eval.md", "protocol_version": "0.1.0-draft", "schema": "project-continuity.current.v1"} -->

Older state: [`history/2026-11.md`](history/2026-11.md) and earlier months in `history/`.

## Current projection

*Updated 2026-11-29. Read this first; it says where the work stands so a new agent does not have to rebuild that from branches and pull requests.*

## In flight

**In street view an optician on Broadway in Elmhurst wore a pharmacy's cross on a panel out on the sidewalk, short shop names were squeezed unreadable, walls flickered and glass towers looked like a blocky checkerboard (owner, 2026-11-29 and 2026-11-30; #335, branch `fix/335-storefront-fronts`, pull request #338).** Only a shop of that very kind gets a themed front; signs keep their natural proportions across the top of the front; each front is set into the wall as MapLibre draws it and is as wide as the shop's share of that wall. The noise and crash grid no longer sits at street level as 0.5 m translucent slabs, fronts win the depth test by polygon offset, signs are mipmapped, the glass and tower facades lost their pixel-staircase reflection, sidewalk footways are a slim solid line, and stopping a trip preview at eye level now brings the camera down to the map. Next: let it merge, then rebuild and publish the city tiles (`pnpm build:city-tiles && pnpm publish:city-tiles`, the owner's keys): the build now has no tile buffer, which removes the last flicker, buildings drawn twice by neighbouring tiles.

**The owner's recorded walk to Joju found four more restroom problems: one walk button per row, Website and Call and old place-card buttons nobody needs at the door, a Google Maps link that routed to a Manhattan JoJu, and a Street view arrival so close the store filled the screen (#249, branch `fix/restroom-go-buttons`).** Rows now have Preview and Walk round buttons; the card drops Website and Call, and after the question keeps only the hours or warning, the store photo and the Google Maps link; shop and restroom cards opened where a walk just arrived drop Directions from here and Save as Home or Work. The link uses Google's place id, else the address from NYC's reverse lookup (checked in a browser: Joju's lands on 83-25 Broadway, Elmhurst), else a search centred on the door. Street view arrives 22 m back, facing the store. Next: let it merge and replay the Joju walk.

## Next

- **Hands-free voice takes one turn at a time, and nobody has measured how long a turn takes (owner, 2026-11-28; issue 299, task NMA-0096).** `docs/PLAN-livekit-hands-free.md` plans a live LiveKit call behind a `liveCall` flag, reusing design-bakery's worker and the speech gateway's existing `nyc-map` route, with no routing change and no cloud speech. First move: measure today's hands-free turn end to end. Two questions wait for the owner: where the worker lives, and whose LiveKit server it uses.
- The app has too many buttons and screens that do the same job: `docs/design/screen-inventory/index.html` (2026-11-27) shows 104 screens at phone and desktop size from main, 27 reviewed with numbered defects, and the five changes that would fix the most screens. The owner set it aside for later; start a UI makeover from it.
- **The underground guide plan had no page people outside a chat could open (owner, 2026-11-27; issue #290).** `public/underground/index.html` puts it on the site at `/underground/`: the three-stage goal (camera on, phone in a pocket, a watch), what we tried, the 3D walk's problems, the 86 St barometer and GPS charts, a map of what each technology can do, the four tests, our data and station coverage, contributor tasks by device, and a scanning guide for iPhone Pro and iPad Pro owners. Keep it in step with issue #290 when a test result or decision lands. A separate home page for pages like this and `/partners/` is a question for the UI issues work.
