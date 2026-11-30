# Street view ground, before and after (#355)

Walking Knickerbocker Avenue in Bushwick on the live site (2026-11-30), the owner saw the right-hand sidewalk vanish under the asphalt from one half-second to the next, the sidewalk break into slabs and wedges, the camera walk into a building at Starr Street, and "Knickerbocker Av" painted across the whole roadway, upside down when walking one way. They see it all over the city.

## What caused it

- **Road lines placed metres off at eye level.** The street-level ground was the basemap's road lines, widened to their real width in metres (#331). MapLibre widens a line by a fixed amount at the depth of its centreline. From above that is exact; from 1.7 m over a 9 m road the edges land metres off, and the error moves as the camera passes each vertex. Drawn top-down at one pose on Knickerbocker, the road is 9 m between its sidewalks; at eye level the same line reached the right-hand shopfronts.
- **Several tile levels at once.** At that pose MapLibre had the road features from tile zoom 9, 12, 14 and 16 to 20 loaded together: simplified tiles far off, zoom 14 sliced finer up close. Each spot switches level as you walk, and its streets change shape with it.
- **No wall check.** The walk step moved the eye wherever the keys pointed; walking straight where a street bends took it into a building.
- **Road names too big, one way only.** Each name was 7 m across and 3.5 m along the road, and read toward the crossing from one side, so anyone walking the other way saw it upside down.

## What changed

- `src/lib/map/streetGround.ts`: at street level the ground is flat polygons, sidewalk, curb, road and footway, cut from each road's segments at its real width. They are made only from full-detail tiles (zoom 14 and MapLibre's slices of it), once per tile, and kept: a neighbouring tile arriving adds its own ground and changes nobody else's. Fill layers draw them in one fixed order, sidewalk, curb, road, footway, so a road always crosses the sidewalks of the street it meets, whatever loaded first. The road line layers are hidden at street level and come back when you leave. Far off, where only simplified tiles are loaded, the ground stays plain.
- `src/lib/map/walkWalls.ts`: a walk step that would end inside a building footprint, or within 0.6 m of a wall, slides along the wall or stops. Someone already inside a footprint can walk out.
- `src/lib/map/three/streetSigns.ts`: road names are 3.2 m across (one lane) and 2.4 m along the road, and each one reads upright from where the walker stands.

## Frames

Each strip is one walk: street view entered exactly at the start with the app's own entry, Walk forward held, a frame every half second (every second frame on Knickerbocker), noon light, once with main's code and once with this branch. In the before strip on 37th Avenue the 3D buildings had not loaded yet; the ground is what to compare.

| Files | Walk |
|---|---|
| `knickerbocker-av-melrose-to-starr--before.jpg`, `--after.jpg` | Knickerbocker Av from Melrose St (40.70410, -73.92765) facing 127°, 16 s, past Jefferson, Troutman and Starr St |
| `8th-ave-north-from-w-23-st--before.jpg`, `--after.jpg` | 8th Ave from W 23 St (40.74488, -73.99879) facing 30°, 10 s |
| `37th-ave-east-from-81-st--before.jpg`, `--after.jpg` | 37th Ave from 81 St, Jackson Heights (40.74955, -73.88620) facing 82°, 10 s |

In every after frame both sidewalks run along the block and the names read upright. The cartoon city around Joju in Elmhurst has its own ground and is not part of this change.
