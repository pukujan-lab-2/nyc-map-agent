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
