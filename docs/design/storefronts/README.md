# Shop fronts and street view artifacts, before and after (#335)

On Broadway at Dongan Avenue in Elmhurst the owner saw the wall beside Joju flicker as the camera moved, and Eyeglass Factory on Broadway, an optician, drawn with a pharmacy's green cross and shelves, a squeezed sign floating above, on a panel standing out on the sidewalk (2026-11-29). Walking to Joju again on 2026-11-30 they also saw dark-blue towers as a blocky checkerboard, walls still flickering along Broadway, Joju's front tiny with its name squeezed, a green "Deli & Grocery" sign running sideways, a wide dotted band down the sidewalk, and the map left nearly black after leaving street view.

## What caused it

- **The wrong kind of shop.** `src/lib/map/storefrontCategory.ts` put opticians, clinics and dentists in the pharmacy group, beauty, jewelry, gift and shoe shops in the clothing group, and fell back to a themed front from the coarse category alone. Now only a shop of that very kind gets a themed front; everything else gets the plain one.
- **Squeezed and sideways signs.** Each sign is painted into a 512 × 32 px slot (16:1) and stretched over its plate. Joju's plate was 1.9 m × 0.8 m, so its letters came out 6.7 times too narrow, tall strokes that read as rotated. The lettering is now drawn at the plate's own shape, shrinks to fit, and the sign runs across the top of its front, 2.9 to 3.7 m up.
- **Tiny fronts, fronts off their wall.** The city tiles snap each shop to a precise footprint, but the walls are drawn from footprints simplified for the tiles, so a front could stand in front of its wall or hide behind it, and its width came from a guess (the sign plus 1.2 m, at most the tiles' edge). Fronts are now set into the wall as MapLibre draws it, and the shops on one wall share it: each front reaches half way to its neighbours (or the wall's end), 2.4 to 9 m. A shop the tiles put on a wall shorter than 2.5 m (Eyeglass Factory was on a 1.9 m corner chamfer) moves to its building's nearest real wall.
- **Flicker: grid slabs and depth.** At street level `MapView.tsx` kept the noise and crash grid squares as translucent slabs 0.5 m tall over the foot of every wall, and the fronts sat 6 cm off the wall with no depth bias. The slabs are off at street level, fronts and signs win the depth test by polygon offset, and the sign texture is mipmapped and anisotropic, so signs down the block stop shimmering.
- **Flicker: buildings drawn twice.** The city tiles are built with tippecanoe's default buffer, 80 of 4,096 units, about 9 m at zoom 16 (the zoom-16 tiles at Joju hold hundreds of vertices outside their own square). MapLibre does not clip extruded buildings to their tile, so every building within 9 m of a tile edge is drawn by both tiles, two walls in one plane with their windows laid out from different starting points. On long Broadway blocks many buildings cross tile edges. `scripts/build-city-tiles.ts` now builds with `--buffer=0`; the live site keeps the old tiles until they are rebuilt and published (`pnpm build:city-tiles && pnpm publish:city-tiles`).
- **Blocky dark-blue towers.** The glass and tower facades are 32 px drawings scaled up 3.5 times with nearest-neighbour, and each had a diagonal reflection band. Scaled up it became a pixel staircase, and tiled across a wall a zigzag that reads as a checkerboard. The band is gone (`glass-facade-texture--before.jpg`, `--after.jpg`). MapLibre samples building patterns without mipmaps, so very distant facades still shimmer some; the app cannot change that.
- **The dotted band.** OSM maps most NYC sidewalks again as footways down their middle. The street palette drew them 3 m wide and kept the map's dash pattern, a dotted band along every sidewalk (blue in the evening light). They are now a slim solid line, 0.8 m.
- **Black map after leaving.** Stopping, pausing or asking during a trip preview at eye level gave back the zoom limit but left the camera at eye level, clamped to zoom 22 and looking at the horizon. It now eases down to the street map (zoom 16.5, flat). Leaving street view itself also finishes its way down if another camera move cut its ease short. Neither is checked in a browser: the test harness pins the page clock, which also stops the map's camera easing.

## Flicker, counted

The camera moves back and forth 7 mm at four spots 2.3 cm apart. A pixel counts when it is steady at each spot but changes between them; two surfaces fighting over one plane flip whole patches that way, while a 7 mm move shifts texture by under a pixel. Edges and distant window textures add some count too, so compare the masks, where flipping pixels are magenta.

| Spot | Before (main) | After |
|---|---|---|
| Joju, Broadway at Dongan Ave, facing it | 4,567 px | 1,919 px |
| Eyeglass Factory on Broadway, facing it | 807 px | 742 px |
| Broadway, looking along the block | 27,620 px | 28,304 px |

Looking along the block the count is mostly window texture seen at a grazing angle, which has no mipmaps either way, so it does not separate the two. The buildings drawn twice at tile edges stay until the tiles are rebuilt.

## Frames

Each pair is shot under the same conditions: noon (the page clock is pinned), the camera 1.7 m up, entered through the app's own exact street-view entry, once with main's code and once with this branch.

| File | Spot |
|---|---|
| `joju-at-broadway-and-dongan-ave--before.jpg`, `--after.jpg` | Joju (fast food), 14 m out, facing 43° |
| `eyeglass-factory-on-broadway--before.jpg`, `--after.jpg` | Eyeglass Factory on Broadway (optician), next to it, facing 43° |
| `broadway-looking-along-the-block--before.jpg`, `--after.jpg` | 9 m out from Joju, looking north-west along Broadway |
| `qq-nails-on-8th-ave--before.jpg`, `--after.jpg` | QQ Nails & Spa (beauty), 8th Ave at W 23 St, facing 298° (first round of fixes) |
| `joju-at-broadway-and-dongan-ave--before--flicker.jpg`, `--after--flicker.jpg` | Joju's frame with flipping pixels in magenta |
| `glass-facade-texture--before.jpg`, `--after.jpg` | The glass facade texture |

Eyeglass Factory faces the side street rather than Broadway: its map point sits at the building's corner, and the nearest wall long enough for a front there is the 16.5 m side wall. The tiles carry no address to say which street it is on.
