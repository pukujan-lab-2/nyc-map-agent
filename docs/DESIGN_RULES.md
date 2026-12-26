# Design rules

*The owner's standing preferences for how the app looks and behaves, agreed 2026-10-23 and 2026-10-24 and reshaped on 2026-11-27 around Apple Maps' layout. Read this before changing anything people see. `PROJECT.md` says what the app is for; this file says how it should feel. The agreed screens are on the design canvas (private to the owner). The chat agent's own rules live in `server/features/agent/prompt.ts`.*

## Copy Apple Maps and Google Maps
- When Apple Maps or Google Maps has already solved a screen, copy its layout and gestures closely (owner, 2026-11-27: "copying ui ux is not a crime"). Keep our own icons, colours and words, never their logos or icon sets. Apple Maps is the base layout; Google's pieces are used where they are better (the transit line card, Street View, route preview).
- The agreed mockup is `docs/design/apple-layout/map-shell.html`. Open it at phone width and desktop width; the buttons along its top start each flow.

## The map is for getting around
- The main page is only for getting around New York: trains, buses, trips, walking, stations, exits, restrooms, and weather that affects the trip.
- Everything else lives on its own page: 311, noise and crash analytics at `/city-data`; the presenter, the station-walk recorder, tracker health and "what's coming" on theirs; and a hub at `/info/` that links them all. They are reached from the person button, never from buttons on the map.
- My day is removed for now (owner, 2026-11-27). It may come back later.

## The map is always there
- The map stays visible on every screen. No full screens of text, and no full-screen lists.
- **Every panel opens in one place** (owner, 2026-11-27, #180). On a phone that is the one bottom sheet; from 640 px wide it is one card docked on the left, with the chat bar at its foot. Tablet and desktop share that layout.
- Opening something replaces what is in the sheet; Back returns to it and Close empties it. Two panels never stack (`src/lib/sheet/sheetMachine.ts`). Nothing else floats on the map: no top-left cards, no right-docked panels, no bubbles at the tapped point.
- Two exceptions, both copied from Apple's navigation screen: while walking or following a train, a banner at the top shows the next turn or the next stop; the rest of that screen (time left, camera views, End) sits in the sheet. The full-screen station walk and short toasts are the other exception.
- Panels float, translucent with a blur, so the map shows through.
- **Least first, deeper on each tap.** A casual user getting around never has to see sources, agent steps, data or options.
- **The focus stays on screen.** You, the followed train or the answer's place is never hidden under a panel, unless the person has gone three levels deep. On tablet and desktop, panels dock to the sides so the middle stays clear. The full rules, by screen size, are in `docs/PDD.md` under "Screen space".

## Few words
- Minimal text and no tooltips. If a button needs a tooltip, change the icon or the label.
- Show, do not tell: an answer comes with a button that draws it on the map.
- Data sources sit behind **More** on the answer, never in the first view.

## Fixed parts of the screen
- **The chat bar is never hidden.** Left to right: text box, a small grey microphone (dictation), a big blue waveform button (hands-free conversation), and the person button. It sits at the foot of the sheet or the left card.
- **The person button** opens Settings, Language, What we remember, and a More list of the other pages (City data, Meet Design Baker, Record a station walk, Tracker health, What's coming, Share this app, the `/info/` hub).
- **Top right is Apple's stacked pair:** a map button and Center on my location. The map button opens one sheet with Map, 3D and Street, the Live trains, Live buses and Restrooms switches, and More layers. A compass appears under the pair only when the map is rotated or tilted. Phones get no zoom buttons; desktop has + and − at the bottom right.
- **Home's four task buttons** sit in the sheet where Apple puts Home and Work: Restroom, My train, Plan trip, Find exit. Plan trip opens a small form in the sheet, not the chat (owner, 2026-11-29): To (a search box), From (My location, which can be changed) and When, then Get routes shows the route options.
- **Answer card:** one short line and one main action ("Walk me there"). "What's nearby" and the sources wait behind **More**.
- **While the agent works**, one short line with a spinner says what it is doing ("Planning the transit trip…"); the full list of steps waits behind **More** (owner, 2026-11-29).
- **A trip answer** is Google Maps' transit directions (owner, 2026-11-29): Go (the main button) and Preview, then two or three route options in view, each a row with the line bullets in order and arrows between them, leave and arrive times, total and walking minutes and where you change, marked Fastest, Fewer transfers or Step-free when they are. The planner's pick, the fastest unless the rider asked for less walking or a mode, is picked first; tapping another picks it and redraws it on the map. Under the list are the picked route's steps (walk to the station, board which line where and toward where, how many stops, where to change, where to get off, the walk at the end), and each step shows itself on the map when tapped. The preview never starts by itself, only from Preview; on a ride its camera holds still over the line while the train moves. A trip asked with no time plans for leaving now, with no question; above the routes a small Leave now ▾ control offers Leave now, Depart at… and Arrive by… with a date and time picker, and changing it plans the trip again (owner, 2026-11-29). The agent asks about time only when the rider names a day without an hour, such as "tomorrow".

## Trains, buses and lines on the map
- Every train or bus drawn on the map carries its line bullet (for example the round orange F), so nobody has to guess which train it is.
- Every notice is clickable. Tapping it shows, on the map, the station where the problem is, which stations and lines it affects and how (delayed, skipped, rerouted), since when and until when.
- An alternative ("Take the C instead") is clickable too: it shows where to transfer, which platform, and the new arrival time on the map.
- Tapping a line shows which line it is and its station names, and opens the line panel with its notices.
- Trains move smoothly between updates. Their path along the track is worked out in advance from the timetable shapes and arrival predictions, and the live feed is synced every 30 seconds to correct it. A train never jumps backwards (`src/features/transit/model.ts`, `dwell.ts`, `monotonic.ts`).
- Repeated taps on the same spot cycle through what is there (owner, 2026-10-25). One train in a station: the first tap picks the train, the second picks the station. Three trains in a station: taps one, two and three pick each train in turn, the fourth picks the station.
- Tapping the train you are following again, when nothing else is on that spot, lets go of it and eases the camera back, like Stop following (#297).
- A station served by several lines highlights all of them when picked, and its panel offers each line's bullet. Tapping a bullet (say the Q) isolates that line on the map and narrows the station panel to the Q's notices, skips and arrivals; tapping it again brings every line back. Tapping a running train isolates its line too.
- A focused line is drawn solid end to end, underground included, and only that line's station repairs and skips show.
- Trains are drawn as simple boxes; the detailed 3D city is optional and off by default. The Top view is a flat 2D map.

## 3D station walks (required baseline)
Every station schematic (all 457 NYC hubs, covering every line direction and transfer platform) must meet these standards on phone and desktop:
- **Real street first, cutaway inside.** While walking from your location to the subway entrance, follow real sidewalks and crosswalks (from OpenTripPlanner on planned trips or the pedestrian street router on direct station taps — never a straight line across buildings), keeping the real street map, buildings, and sidewalks visible with a single **You** pin and entrance label. Switch to the 3D station cutaway (and hide 3D street buildings and the city's opaque elevated viaducts) once you enter the stairs or elevator. If the street router is offline, skip the outdoor line rather than drawing through blocks.
- **Unified routing seams.** Resolve live MTA notices and outages first, pick the working entrance or backup elevator once so street and indoor paths share the exact same door, and compute wait times from the real sidewalk walking distance for the post-notice boarding direction.
- **Never lose the rider.** Levels strictly above your current floor turn faintly see-through so upper decks never block your view. A pulsing blue dot, direction arrow, and top-priority **You** marker stay visible above all floors, trains, and nearby signs.
- **Animated vertical callouts.** When riding an elevator, stairs, or escalator, replace the **You** pill with a green callout box naming where you're headed (for example *"Taking elevator down to mezzanine"* or *"Taking stairs up to platform"*) with a gently animated up or down arrow. Elevator callouts and elevator badges always show the step-free icon beside the elevator icon.
- **Static 3D depth stack, no cryptic floor rail during walks.** Orient riders with a static stacked-levels depth widget showing **Street** on a dashed ground line, how many levels sit above ground and underground, readable floor names with depths, and a live vertical rider pin. On phones (down to 320 px wide), show it as a slim top-right strip tucked beneath the compass that expands on tap, keeping the route and **You** marker unobstructed. Bare floor codes (`S0`, `B1`, `B2`) appear only in Explore mode.
- **Clean chrome and zero extra prompts.** Anchor the station header to the top edge on phones, keep the **Transfer** label unclipped, keep the default phone bottom bar to the current step, wait time, three compact icon controls (previous, play/pause, next), and a slim progress slider with train chips, camera toggle, step-free toggle, and entrance tucked in the pull-up drawer. Smooth the follow camera with look-ahead heading and steady bearing in vertical shafts, auto-use shared location without **Use my location** / **Switch entrance** links, and keep station-card entrance lists read-only without per-entrance 3D buttons.
- **Live data first.** Show live platform wait times (including when you will miss an arriving train) and honor live MTA elevator outages, skipped-stop warnings, and platform-change notices directly inside the 3D walk as a compact floating amber chip below the top header (tap for full wording) paired with a highlighted platform tag on the 3D track.
- **Enforced in code.** `scripts/audit-schematics.ts` and `src/lib/map/three/schematicBaseline.test.ts` require every station to have named geolocated entrances, plain human level names, working boarding routes for every `(line, direction)`, real MTA `equipment_id` values and working step-free routes on every elevator station, turnstile crossings, 3D vertical connectors, track geometry, and working transfers across multi-platform hubs. `e2e/station-preview.spec.ts` checks the layout at 320×568, 375×667, 390×844, and 1280×800.

## Guidance
- Walking checkpoints use landmarks or big stores, with a photo, never street signs. While walking, the banner says the turn ("Turn left on W 42 St") and, on the last step, "Arrive at" the place; the next landmark within 400 m is a hint in the tray ("St Paul's Chapel on your right, in 80 m"), never the banner, and not a question to answer. Its photo credit is the person's name, without wiki markup. Arrival is detected, not tapped.
- Restrooms use a real restroom icon, never "WC".

## Restrooms
- The app's job is to say where the nearest open restrooms are and when they are open, and let the person choose (owner, 2026-11-27).
- Tapping Restroom picks the closest open restroom, public or business, and draws the route. When that one is a business, the closest public one is offered under it, but only if it is open and at most 5 minutes further.
- "All restrooms nearby" lists the rest. Open ones can be walked to; closed ones show when they open.
- A business restroom carries one plain warning, "may be customers only". On the map and in the list, public restrooms are a green restroom icon and businesses show their own kind (a cup for a café) or their brand logo, with a small restroom badge.
- Every row, the pick's and the full list's, has two round buttons on the right, as Apple and Google Maps show directions: Preview, which plays the walk in Street view, and Walk, which starts walking guidance at once (owner, 2026-11-29). Tapping the row opens that restroom's card in the sheet, with Back to the list: its hours, the warning, the photo, Walk me there and Preview in Street view. No Website or Call on a restroom's card, no shared buttons under the list, and no button label wraps, even at 320 px.
- On arrival Street view steps back across the street so the whole storefront and its sign are in view. The arrival card shows only the floor step, the hours or warning, the store's photo and its Google Maps page, which opens the right place: Google's place id, else the street address, else a search centred on the door.
- A row shows its hours only when there are some; when none nearby have hours, the heading says so once.
- Nothing is asked at the door: nobody knows yet whether they will get to use it (owner, 2026-11-30). A real walk's arrival is remembered on the phone, and once, about ten minutes later or after walking away, a small panel asks "Did you get to use the restroom?" with Used it, Customers only and No restroom. One tap is a whole answer; after Used it, optional chips (Free, Had to buy, Needed a code, Staff let me in). It can be closed at any point and never comes twice. A Street view preview never asks. Answers are anonymous and dated, and recent ones show on the card.
- Hours are worked out in New York time when someone asks. Hours we have not checked recently say "Hours may have changed" instead of "Open now".
- Weather is shown in street view, not only described.

## What the app offers without being asked
- Never suggest food, cafés, shops, events or other things to do unless the person asks. Showing the business that hosts a restroom the person asked for is part of the answer; promoting it is not.
- Unasked help is limited to their own trip: delays, planned work, skipped stops, elevator outages, weather that affects the trip.
- Never tell people how to manage their time ("leave 8 min later"). Show the facts; they plan their own day.
- One exception, decided by the owner on 2026-10-25 to match the demo video: a trip planned for later has a Remind me button. Tapping it puts the trip in the phone's own calendar with an alert 10 minutes before the time they chose. The agent may offer it for those trips; it never sets one by itself or picks a different time.
- Updates appear inside the app only. No push notifications from the app; the reminder above is the phone calendar's.

## Memory and data
- What the app learns (daily rides, Home and Work, past conversations, trips looked up) stays on the phone by default.
- The agent gets only a short summary that a question needs, never full history or exact coordinates unless the person shares their location.
- "What we remember" lets people see, pause or delete each kind of memory, or everything, and links to the data policy (`docs/PRIVACY.md`, draft in #384).
