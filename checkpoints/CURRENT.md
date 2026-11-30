# Current repository checkpoint

<!-- continuity:current {"active_task": "NMA-0005", "active_task_file": "tasks/TASK-NMA-0005-line-status-eval.md", "protocol_version": "0.1.0-draft", "schema": "project-continuity.current.v1"} -->

Older state: [`history/2026-11.md`](history/2026-11.md) and earlier months in `history/`.

## Current projection

*Updated 2026-11-29. Read this first; it says where the work stands so a new agent does not have to rebuild that from branches and pull requests.*

## In flight

**Walking to a restroom in Elmhurst, the guide only said to walk back after the rider passed several streets, and after switching apps the dot jumped around (owner, 2026-11-29; refs #327, task NMA-0133, branch `fix/walk-guide-reroute-heading`).** Off the route by more than 35 m, or still walking away from the next turn, for 5 seconds, the walk now fetches a new route from where the rider is, to the same place, at most once every 15 seconds, and keeps guiding on the old line until the new one comes. GPS readings much vaguer than the last good one, or jumps no walker could make, keep the last good spot for up to 12 seconds, and the dot sits on the route within 20 m of it (`src/lib/geo/walkFix.ts`). The compass direction and the map turning with the rider are pull request #333's (another session), which is green but conflicts with main. Next: let this merge, then walk past a turn on a phone.

**The owner's recorded walk to Joju found four more restroom problems: one walk button per row, Website and Call and old place-card buttons nobody needs at the door, a Google Maps link that routed to a Manhattan JoJu, and a Street view arrival so close the store filled the screen (#249, branch `fix/restroom-go-buttons`).** Rows now have Preview and Walk round buttons; the card drops Website and Call, and after the question keeps only the hours or warning, the store photo and the Google Maps link; shop and restroom cards opened where a walk just arrived drop Directions from here and Save as Home or Work. The link uses Google's place id, else the address from NYC's reverse lookup (checked in a browser: Joju's lands on 83-25 Broadway, Elmhurst), else a search centred on the door. Street view arrives 22 m back, facing the store. Next: let it merge and replay the Joju walk.

## Next

- **Hands-free voice takes one turn at a time, and nobody has measured how long a turn takes (owner, 2026-11-28; issue 299, task NMA-0096).** `docs/PLAN-livekit-hands-free.md` plans a live LiveKit call behind a `liveCall` flag, reusing design-bakery's worker and the speech gateway's existing `nyc-map` route, with no routing change and no cloud speech. First move: measure today's hands-free turn end to end. Two questions wait for the owner: where the worker lives, and whose LiveKit server it uses.
- The app has too many buttons and screens that do the same job: `docs/design/screen-inventory/index.html` (2026-11-27) shows 104 screens at phone and desktop size from main, 27 reviewed with numbered defects, and the five changes that would fix the most screens. The owner set it aside for later; start a UI makeover from it.
- **The underground guide plan had no page people outside a chat could open (owner, 2026-11-27; issue #290).** `public/underground/index.html` puts it on the site at `/underground/`: the three-stage goal (camera on, phone in a pocket, a watch), what we tried, the 3D walk's problems, the 86 St barometer and GPS charts, a map of what each technology can do, the four tests, our data and station coverage, contributor tasks by device, and a scanning guide for iPhone Pro and iPad Pro owners. Keep it in step with issue #290 when a test result or decision lands. A separate home page for pages like this and `/partners/` is a question for the UI issues work.
