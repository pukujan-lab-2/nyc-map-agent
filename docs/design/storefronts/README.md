# Shop fronts at eye level, before and after (#335)

On Broadway at Dongan Avenue in Elmhurst the owner saw the wall beside Joju flicker as the camera moved, and Eyeglass Factory on Broadway, an optician, drawn with a pharmacy's green cross and shelves, a squeezed sign floating above, on a panel standing out on the sidewalk (2026-11-29).

## What caused it

- **The wrong kind of shop.** `src/lib/map/storefrontCategory.ts` put opticians, clinics and dentists in the pharmacy group, beauty, jewelry, gift and shoe shops in the clothing group, and fell back to a themed front from the coarse category alone (any "health" place became a pharmacy). Now only a shop of that very kind gets a themed front; everything else gets the plain one.
- **Squeezed signs.** Each sign is painted into a 512 × 32 px slot, 16:1, then stretched over its plate. Joju's plate was 1.9 m × 0.8 m, so its letters came out 6.7 times too narrow. The lettering is now drawn at the plate's own shape and shrinks to fit instead.
- **Signs apart from the front.** A ground-floor sign was a separate plate, 15 cm off the wall and overlapping the top of the front. It now runs the width of the front and sits on top of it, 2.9 to 3.7 m up.
- **Fronts off their wall.** The city tiles snap each shop to a precise footprint, but the walls are drawn from footprints simplified for the tiles, so a front could stand in front of its wall or hide behind it (QQ Nails & Spa's front was invisible). Every front was also at least 3 m wide, wider than Joju's 2.3 m wall, so it hung past the corner. And Eyeglass Factory was snapped to a 1.9 m corner chamfer facing 160°. Fronts are now set into the wall as drawn and never wider than it; a shop on a wall shorter than 2.5 m moves to the nearest real wall of its building.
- **Flicker.** At street level `MapView.tsx` kept the noise and crash grid squares as translucent slabs 0.5 m tall over the foot of every wall, and the fronts sat 6 cm off the wall with no depth bias, overhanging onto the next building's wall. The slabs are now off at street level, and fronts and signs win the depth test by polygon offset.

## Flicker, counted

The camera moves back and forth 7 mm at four spots 2.3 cm apart. A pixel counts when it is steady at each spot but changes between them; two surfaces fighting over one plane flip whole patches that way, while a 7 mm move shifts texture by under a pixel. Edges and distant window textures still add some count, so compare the masks, where flipping pixels are magenta.

| Spot | Before | After |
|---|---|---|
| Joju, Broadway at Dongan Ave | 4,319 px | 895 px |
| Eyeglass Factory on Broadway | 923 px | 833 px |
| QQ Nails & Spa, 8th Ave at W 23 St | 14,589 px | 9,960 px |

At Joju the patches of window and red band beside the shop are gone (`joju-at-broadway-and-dongan-ave--before--flicker.jpg`, `--after--flicker.jpg`). On 8th Avenue what is left is edge shimmer on the sign's letters, the tree and the window frames.

One cause stays. With Joju's front hidden, the wall where its building meets the next still flips, because two building walls from the city tiles coincide there. Joju's front now covers it; removing such walls needs the tiles rebuilt.

## Frames

Each pair is shot under the same conditions: noon (the page clock is pinned), the camera 1.7 m up and 14 m out from the shop, facing it, entered through the app's own exact street-view entry.

| File | Spot |
|---|---|
| `joju-at-broadway-and-dongan-ave--before.jpg`, `--after.jpg` | Joju (fast food), Broadway at Dongan Ave, Elmhurst, facing 43° |
| `eyeglass-factory-on-broadway--before.jpg`, `--after.jpg` | Eyeglass Factory on Broadway (optician), next to it, facing 43° |
| `qq-nails-on-8th-ave--before.jpg`, `--after.jpg` | QQ Nails & Spa (beauty), 8th Ave at W 23 St, facing 298° |
| `joju-at-broadway-and-dongan-ave--before--flicker.jpg`, `--after--flicker.jpg` | Joju's frame with flipping pixels in magenta |

Eyeglass Factory now faces the side street rather than Broadway: its map point sits at the building's corner, and the nearest wall long enough for a front there is the 16.5 m side wall. The tiles carry no address to say which street it is on.
