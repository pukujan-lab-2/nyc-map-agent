# Cartoon city at Joju, before and after

The block around Joju (83-25 Broadway at Dongan Avenue, Elmhurst) drawn in the cel-shaded look the owner picked on 2026-11-30 (#341), next to today's street view at the same spots. The new look is behind the `celCity` flag, off by default: open the app with `?flags=+celCity` and go to Street view within 350 m of Joju.

Every pair was taken at 2 pm (the sun is real, so the hour matters), from the dev build in Chromium with the GPU on, at 390 × 844 for the street views and 1280 × 800 from above. Before is `?flags=-celCity`, after is `?flags=+celCity` on the full tier.

| Spot | Before | After |
|---|---|---|
| Joju, from across Broadway | [before](joju-from-across-broadway--before.jpg) | [after](joju-from-across-broadway--after.jpg) |
| Broadway looking north-west from Joju | [before](broadway-looking-north-west-from-joju--before.jpg) | [after](broadway-looking-north-west-from-joju--after.jpg) |
| Broadway looking south-east from Joju | [before](broadway-looking-south-east-from-joju--before.jpg) | [after](broadway-looking-south-east-from-joju--after.jpg) |
| Boon Chu and Discount Liquor & Wine | [before](boon-chu-and-discount-liquor-on-broadway--before.jpg) | [after](boon-chu-and-discount-liquor-on-broadway--after.jpg) |
| By the Dongan Avenue corner | [before](dongan-avenue-corner-at-broadway--before.jpg) | [after](dongan-avenue-corner-at-broadway--after.jpg) |
| The block from above | [before](the-block-from-above--before.jpg) | [after](the-block-from-above--after.jpg) |

## What is in it

- Buildings come from the city tiles' real footprints and heights. Each gets a style from its PLUTO class, age and floors (brownstone with a stoop, row house, walk-up with a fire escape and cornice, modern, tower), a wall colour from that style's palette picked by its own footprint, windows floor by floor on every outside wall, and no windows on walls shared with a neighbour. About a third of the pre-war roofs five floors and up get a water tank.
- Shops get a front set into their wall, as wide as their share of it, dressed by their own OSM kind only: awnings for restaurants, cafés and delis, a green cross for pharmacies, a fruit stand for delis, café tables. Each name is on its sign in its own lettering. Shop buildings with no named shop get plain fronts.
- Streets within 350 m are one surface at the widths from #331, with rounded kerbs at the corners, zebra crosswalks on every leg of a crossing, double yellow lines on two-way main streets, and street lights every 32 m. Trees stand where the tree census puts them.
- The pieces (windows, doors, stoops, fire escapes, tanks, shop fronts, awnings, trees, lamps) are one glTF kit made in this repository, `public/models/cel-kit/cel-kit.glb`, CC0. Its 18 pieces are 48.5 kB, 12 kB gzipped, and it is fetched only once the cartoon city is first needed, then kept in the phone's Cache Storage.
- Trains, buses, bus stops, the walk route, hydrants, corner street signs and everything outside the 350 m circle draw exactly as before.

## Quality tiers

| Tier | What it draws | When |
|---|---|---|
| full | everything, with sun shadows | the default on a phone with more than 4 cores and 3 GB |
| lite | no shadows | smaller phones start here |
| low | no ink, no shadows, no trees, lamps, tanks, stoops, fire escapes or stands | Eco mode, or after the governor steps down twice |

The governor watches frame times while the map is moving: after 30 frames of warm-up, if 45 frames average more than 22 ms it steps down one tier for the rest of the visit.

## Speed

Measured on 2026-11-30 with `scripts/measure-cel-city.ts` (`npx tsx scripts/measure-cel-city.ts http://127.0.0.1:5391 4 full,lite,low,auto`): the dev build in Chromium with the GPU on and the CPU slowed 4×, Lighthouse's mid-range phone. The GPU is this Mac's (an M1) and is not slowed, so these are the CPU side of a mid-range phone only. Dragging swings the view 50° either way at eye level; walking moves the camera 40 m up Broadway at 1.4 m/s.

| Look | Opens, first visit | Repeat visit | fps dragging | fps walking | Worst walking frame | Draw calls a frame |
|---|---|---|---|---|---|---|
| today's look | 12.0 s | 5.3 s | 29 | 32 | 75 ms | 149 |
| cartoon city, full | 4.7 s | 5.3 s | 25 | 32 | 278 ms | 173 |
| cartoon city, lite | 9.6 s | 4.6 s | 29 | 31 | 304 ms | 143 |
| cartoon city, low | 5.6 s | 5.2 s | 29 | 32 | 235 ms | 138 |
| cartoon city, governor's choice | 5.1 s | 4.9 s | 28 | 32 | 238 ms | 168 |

How to read it:

- The cartoon city keeps pace with today's look while dragging and walking. Neither reaches #341's 60 fps dragging on this emulated phone; walking clears 30 fps in both.
- The worst walking frame is the cartoon city's weak spot. The block is planned again when new tiles arrive (6 times a visit after batching, down from 10) and each plan is one long task; moving it into a worker is the next step.
- Opening times swing by seconds between runs (12.0 s against 5.3 s for the same look), because they are mostly the dev server's unbundled modules and tile downloads. They are not a fair reading of #341's 1 s and 3 s targets, which are about the production build.
- At street level the map redraws about 60 times a second even when nothing is touched, in both looks: something else on the map animates. The cartoon city asks for no redraws of its own, so #341's "no redraw when nothing changes" is not met, and not by this layer.
- The kit is 48.5 kB (12 kB gzipped) against a 3 MB budget; the cartoon city's code is 11.9 kB and three.js's meshopt decoder 6.4 kB, brotli, both fetched only with the flag on.

## Known gaps

- Outlines on the far side of the 350 m circle are only roof lines; inside it, buildings made of many small parts still show a tangle of corner lines from above.
- A few odd footprints render oddly: a building with a sloped grey roof plane north of Broadway, seen from above.
- Shadows are a 2048 px map over 280 m around the walker, so they are soft-edged and step a little on walls.
- The landmarks of #341 (criterion 7) and the rollout beyond this block (criterion 8) are later steps.

## Planning off the main thread (2026-11-30)

Walking through the block stuttered: every time new tiles arrived, the main thread re-read every loaded building, planned the block and built its meshes, a 240 to 400 ms frame on an emulated mid-range phone. Now a Web Worker (`src/lib/map/celWorker.ts`) does all of it. The main thread copies over the tiles MapLibre has already loaded (no second download), the worker fetches only the ones still missing, cuts each tile's buildings and streets to the tile's own square, plans, and sends back typed arrays (`src/lib/map/celBuffers.ts`). Turning those into meshes takes the main thread about 12 to 19 ms.

Cutting features to their tile also removed buildings drawn twice where two tiles' buffers overlapped: the sloped grey slab north of Broadway was one of them.

The frames in [`worker/`](worker/) are the cartoon city on main (before) and with the worker (after), at the same spots.

Measured the same afternoon with `scripts/measure-cel-city.ts`, CPU slowed 4x, GPU not. The Mac was busy with other apps (load average about 16), so every row is slower than the quiet run above; compare rows within this table only.

| Build | Look | fps dragging | fps walking | Worst walking frame | Walking frames over 100 ms | City planned per visit |
|---|---|---|---|---|---|---|
| main | today's look | 12 | 16 | 171 ms | 26 | - |
| main | cartoon city, full | 16 | 15 | 391 ms | 22 | 6 |
| main | cartoon city, governor's choice | 15 | 16 | 349 ms | 24 | 6 |
| worker | today's look | 18 | 20 | 117 ms | 11 | - |
| worker | cartoon city, full | 20 | 19 | 125 ms | 16 | 1 |
| worker | cartoon city, governor's choice | 14 | 17 | 139 ms | 22 | 2 |

The cartoon city's worst walking frame is now within a few milliseconds of today's look's own. Neither gets every frame under 100 ms on this loaded machine; what is left is the map itself (MapLibre, live trains), not the cartoon city.

## Thicker ink, windows on short fronts, no painted street names (2026-11-30)

Three things the owner and a review of the frames pointed out, fixed together. The frames in [`ink-names/`](ink-names/) are the cartoon city on main (before) and on this branch (after).

- The outlines are thicker: 3.4 px close up instead of 2.2, thinning to 40% far away.
- At Joju a flat yellow wall filled half the view. The tiles had broken that building's 4.2 m front into two 2.1 m pieces, each too short for a window, so it had none. In-line wall pieces are now merged before windows go on, and a wall too short for a full bay still gets one window in the middle.
- Street names were painted huge on the asphalt before every crossing, and read mirrored from the far side. They come from the corner street-sign layer. While the cartoon city is on screen they are now left off; the blades on the corner poles keep the names.

## Following the camera, and Knickerbocker Avenue (2026-11-30)

The cartoon city used to be one fixed 350 m circle round Joju. It is now planned round a point on a 200 m grid near the camera, and planned again round a new point once the walker is 160 m from the last one, so the street surface (400 m round that point) and the buildings (700 m) always reach well past where you stand. While it rolls out it draws in two areas only: round Joju, and along Knickerbocker Avenue in Bushwick from Melrose to Hart Street, the corners of the owner's walk.

Walking Knickerbocker found three more things, fixed here:

- Parks were paved over by the sidewalk colour. Parks, lawns, woods and cemeteries from the basemap are now drawn as lawn on the cartoon ground (Maria Hernandez Park).
- Some crossings had no crosswalks: in these tiles the two streets do not share a point where they cross. Streets are now cut where they actually cross, and a side street that stops up to 2 m short of an avenue is stretched onto it.
- Outlines behind a wall showed through it, so far buildings looked like wireframes. Each outline is now lifted a small real distance toward the eye (5 cm and 0.3% of the distance) instead of a fixed amount of depth.

The frames in [`knickerbocker/`](knickerbocker/) are today's street view (before) and the cartoon city (after) at Melrose, Troutman, Starr, Willoughby, Suydam and Hart, looking south-east down the avenue, and the block from above.

Measured on Knickerbocker at Starr Street with `MEASURE_AT=knickerbocker npx tsx scripts/measure-cel-city.ts http://127.0.0.1:5391 4 auto`, CPU slowed 4x, GPU not, on the dev build:

| Look | Opens, first visit | Repeat visit | fps dragging | fps walking | Worst walking frame | Walking frames over 100 ms | Redraws a second, idle | Draw calls a frame |
|---|---|---|---|---|---|---|---|---|
| today's look | 5.0 s | 4.0 s | 18 | 20 | 168 ms | 13 | 30 | 275 |
| cartoon city | 4.9 s | 5.6 s | 18 | 19 | 157 ms | 15 | 30 | 225 |

Against #341's targets: the kit is 12 kB gzipped (under 3 MB). Neither look reaches 60 fps dragging or 30 walking on this emulated phone, and both redraw about 30 times a second when nothing is touched, which is the rest of the map, not the cartoon city. Opening times on the dev server (4 to 6 s for both looks) say nothing about the production build's 1 s and 3 s.

## Ground that holds its shape, one layer per thing, and the corner audit (2026-11-30)

The owner saw today's street view change shape while walking: sidewalks there one moment and gone the next, slabs and wedges, the camera walking into a building at Starr Street. The cartoon city could do the same, so:

- One street plan per area. The worker plans an area once, when all its tiles are in, and never again for that area. Street segments are taken whole rather than cut at the circle's edge, so a piece of street depends only on the map data, not on where the circle sits.
- No two walls in one place. Where footprints overlap in plan and in height, the shorter one is cut back with a polygon difference; walls a neighbour as tall stands against are not put up. A test checks the real footprints round Joju and Knickerbocker Avenue: no overlaps left, no two walls in one plane.
- The camera stays out of buildings. A step that would end inside a building, a tree trunk or within 0.6 m of a wall is cut back (the walker slides along the wall); a route through a building's corner is pushed out of it; Street view opens on the sidewalk, not in the road.
- One street view per place. Inside the cartoon city these layers of today's look are switched off (not made see-through): the textured walls, roofs, shop floors, shop signs and props, the basemap's flat building footprints, and the basemap's street lines wholly inside the circle. The see-through walls had kept writing depth, which made the green and blue checker blotches; the flat footprints drew a pale band across the street.

The frame strips in [`ground/`](ground/) are a walk on a first visit, a frame every half second: main (before) and this change (after), on Broadway from Joju and on Knickerbocker Avenue from Troutman Street. In the "after" strips the sidewalk is in every frame from the moment the cartoon city arrives (about 4 to 6 s on a first visit) and never changes shape.

The corner audit (`scripts/audit-cel-corners.ts`) shows 27 spots, two headings each, at phone and desktop size, on the production build: [`audit/`](audit/).

## Poles on the kerb, traffic lights, parks with something in them (2026-11-30)

The owner's live screenshots showed a street-name pole and a bus stop sign standing in the asphalt of Broadway, an empty playground at Broadway and 45th Avenue, and no traffic lights.

- Poles, signs, bus stops, restroom kiosks and hydrants stand on the cartoon kerb. Today's layers placed them against today's road lines, narrower than the cartoon roads; now each is moved, if it lands on the cartoon road, to 0.6 m behind the cartoon kerb on its own side, and out of any building (`toKerb` in `src/lib/map/celWalls.ts`, used by the corner signs, bus stop and kiosk, and hydrant layers). A test fails if any of them is left on the road. The bus stop sign keeps its look; only its place changes.
- Traffic lights stand on every other corner of each crossing with an avenue (primary, secondary or tertiary street), behind the rounded kerb, facing the crossing. The basemap tiles carry no signal points, so this follows NYC's usual rule rather than the city's signal list.
- Parks and playgrounds: paths through them, a fence round the edge with gaps where paths go in, trees scattered over the lawn (clear of paths, play areas, courts and buildings), benches (the city's own and one every 25 m beside park paths), play equipment in playgrounds (a climbing frame, a slide, swings), coloured surfacing for playgrounds and courts, and court lines. A park mapped only as lawns counts too: Maria Hernandez Park comes as seven grass shapes between its paths, so any lawn over 1,200 m² gets trees, and the fence runs only along the park's outer edge, not between its lawns or round a court inside it. New kit pieces: traffic light, fence, bench, slide, swing, climbing frame (24 pieces, 69 kB raw).
- Street view opens on the sidewalk again after a jump to somewhere new, not only the first time, and again when the plan for the new spot arrives, until you take a step. Where the sidewalk has room it opens 1.5 m clear of walls, tree trunks and benches. Benches are obstacles now, and the city's data, which draws one bench as two shapes, gives one bench per 2.5 m.
- The street-view camera stands 0.70 m above the ground, not at the 1.7 m eye height the walk code means (measured with MapLibre's camera altitude at Broadway and Whitney Avenue, the same on main with or without the cartoon city). Benches, kerbs and hydrants near the camera look about twice their size because of it. It is left for its own change.

Before and after at Broadway and Elmhurst Avenue and at Whitney Avenue, and Maria Hernandez Park after, are in [`props/`](props/).

The audit sheets in [`audit/`](audit/) are this change, with the full tier pinned so every run shows the same look.

## Everywhere (2026-11-30)

The area list is gone: the cartoon city draws wherever Street view is opened in a box round the five boroughs, which the city tiles cover. `?flags=-celCity` still turns it off.

Before switching it on I measured the densest place in the city. A first look from above at Times Square found two things, fixed here:

- The subway lines painted along Broadway and 7th Avenue were hidden. The cartoon city's place in the layer order matched the basemap's road shields, a label layer near the top, so it drew over every transit line and the walk route. It now goes after the basemap's last street line or area; the fix is in #356, so it reaches Joju first.
- Towers had no windows. A tower standing on its own podium had every wall marked as shared, because the podium's footprint lies just outside them. A wall now counts as shared only when the neighbour is as tall; above a lower neighbour it gets its windows.

The frames in [`everywhere/`](everywhere/) are today's look (before) and the cartoon city (after) at Times Square.

Measured at Times Square (7th Avenue at 45th Street, walking down Broadway) with `MEASURE_AT=midtown npx tsx scripts/measure-cel-city.ts http://127.0.0.1:5391 4 full,auto`, CPU slowed 4x, GPU not, dev build:

| Look | Opens, first visit | Repeat visit | fps dragging | fps walking | Worst walking frame | Walking frames over 100 ms | Draw calls a frame |
|---|---|---|---|---|---|---|---|
| today's look | 6.4 s | 5.1 s | 13 | 15 | 151 ms | 32 | 270 |
| cartoon city, full | 10.5 s | 7.1 s | 14 | 15 | 159 ms | 25 | 258 |
| cartoon city, governor's choice | 9.9 s | 6.1 s | 12 | 15 | 142 ms | 28 | 256 |

It runs at today's pace in Midtown too. It opens slower on a first visit there (the worker fetches and plans 700 m of towers), which is worth checking on the production build.

Known gaps: towers more than 160 m away have plain walls (windows are only placed near the walker); the cartoon ground ends 400 m round its anchor, so a long avenue shows today's road past that; landmarks (#341 criterion 7) are still to come.

The corner audit on this build, with Times Square and a block of West 44th Street added (`AUDIT_MIDTOWN=1`), is in [`audit/`](audit/) (`midtown-phone.jpg`, `midtown-desktop.jpg`). Times Square draws whole. On West 44th Street between 6th and 7th Avenue, facing 119°, a building's walls are missing and a window and its sill hang in the air ([`everywhere/west-44th-street-see-through-walls.jpg`](everywhere/west-44th-street-see-through-walls.jpg)); facing 299° the camera stands a few metres from a wall.

## Walls that are always there, and no opening inside a building (2026-11-30)

The citywide audit showed a building with its walls missing and a window hanging in the air on West 44th Street, and a black line from the top of the view to the bottom at Times Square. Both views were from inside a building, and the walls of a building face outward, so from inside they are not drawn.

- How the cameras got there: the audit turned to its second heading by turning the map, which swings the camera round the point it looks at, 10 m ahead, by up to 14 m. The audit now opens Street view again for each heading, and the app places the walker afresh every time Street view opens.
- Getting out of a building: the walk code only tried the nearest wall, and in a dense block that wall backs onto the next building, so it gave up and left the camera inside. It now tries every wall nearby, nearest first, and prefers one that leads onto a street's sidewalk.
- Walls a neighbour hid wrongly: a building part that starts 45 m up (a tower's upper floors over a setback) counted as a neighbour standing against the tower's wall, so the wall was left out from the ground to 45 m. Only a neighbour that reaches down to a wall's foot hides it now. A neighbour up to 1 m lower also hid a whole wall, leaving the strip above its roof open; the wall now goes up from the neighbour's roof.
- Two walls in one plane: where two buildings' walls lie in the same plane facing the same way, the taller one stays and the other keeps only the heights the taller one leaves open, so they no longer flicker.
- Corner lines: a building's corner line is no longer drawn where the corner is tucked against a neighbour.

Tests on real footprints round West 44th Street, Joju and Knickerbocker Avenue (`celOverlap.test.ts`) check that every wall faces outward and that no outside wall is missing where nothing stands against it.

The Midtown audit has seven spots: Times Square, West 44th Street, Bryant Park, Herald Square, Grand Central's front, 5th Avenue at 47th Street and West 46th Street.

