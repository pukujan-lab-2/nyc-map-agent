# Street widths at eye level, before and after (#331)

Standing on Broadway at Dongan Avenue in Elmhurst, the owner saw a road about one lane wide and concrete running far out to the shopfronts (2026-11-29). The city's own numbers say that stretch of Broadway is 50 ft (15.2 m) kerb to kerb with 15 ft (4.6 m) sidewalks. The app drew the asphalt 8 m wide, and drew no sidewalk at all.

Two things caused it. `src/lib/map/basemap.ts` turned metres into screen pixels with the figure for 256 px tiles, but MapLibre's world is 512 px wide at zoom 0, so every road came out half as wide as intended. And the pale overhead street look hides road casings, which at street level are the sidewalks, so the ground from the asphalt edge to the buildings (and across yards and lots) was all bare concrete.

## Drawn width against real width

Drawn widths are MapLibre's own paint for that road, divided by its own pixels per metre at the eye-level zoom (22.76). Real widths come from NYC Open Data: kerb-to-kerb roadway and lanes from the street centreline (CSCL, dataset `inkn-q76z`), and right-of-way from the Digital City Map (`g6zj-tzgn`). Real sidewalk is right-of-way minus roadway, halved.

| Place | Tile class | Roadway before | Roadway after | Real roadway | Sidewalk before | Sidewalk after | Real sidewalk |
|---|---|---|---|---|---|---|---|
| Broadway at Dongan Ave, Elmhurst | secondary, two-way | 8 m | 15 m | 15.2 m | not drawn | 4.5 m | 4.6 m |
| Broadway near 74 St, Jackson Heights | secondary, two-way | 8 m | 15 m | 15.2 m | not drawn | 4.5 m | 4.6 m |
| E 60 St at Lexington Ave | secondary, one-way | 8 m | 14 m | 10.7 m | not drawn | 2 m | 3.8 m |
| 8th Ave at W 23 St | secondary, one-way | 8 m | 14 m | 20.7 m | not drawn | 2 m | 4.9 m |
| Dongan Ave, Elmhurst | minor, one-way | 5.5 m | 9 m | 9.1 m | not drawn | 3 m | 4.6 m |
| Whitney Ave, Elmhurst | minor, two-way | 5.5 m | 11 m | 12.2 m | not drawn | 3 m | 3 m |

The tiles give only a road's class and whether it is one-way, so one width serves every street of a kind, and some kinds are very mixed. In Manhattan the tiles call E 50 St and E 60 St (35 ft of road in a 60 ft street) one-way secondary, and 8th Avenue (68 ft in 100 ft) too. A one-way secondary road is drawn 14 m with 2 m sidewalks, which keeps the paving inside the crosstown streets' building lines: asphalt laid over a real sidewalk looks worse than an avenue drawn a little narrow. 8th Avenue is the street this leaves furthest off. Where the real sidewalk is wider than the drawn one, plain ground fills the rest up to the building. Drawing every street at its own width would need the city's centreline widths in a tile layer the app loads.

## Frames

Each pair is one page load at noon (the page clock is pinned, since street view lights the scene by the real time of day), the same camera 1.7 m above the road centreline, first with the fixed widths and then with the old widths and hidden casings painted back on. The camera stands 40 m before the spot, looking along the street.

| File | Spot (longitude, latitude, facing) |
|---|---|
| `broadway-at-dongan-ave--before.jpg`, `--after.jpg` | Broadway at Dongan Ave (-73.87973, 40.74090, 134°) |
| `broadway-near-74-st--before.jpg`, `--after.jpg` | Broadway near 74 St (-73.89188, 40.74690, 120°) |
| `e-60-st-at-lexington-ave--before.jpg`, `--after.jpg` | E 60 St just east of Lexington Ave (-73.96690, 40.76252, 300°) |
| `8th-ave-at-w-23-st--before.jpg`, `--after.jpg` | 8th Ave at W 23 St (-73.99879, 40.74488, 30°) |
| `dongan-ave--before.jpg`, `--after.jpg` | Dongan Ave near 88 St (-73.87827, 40.74106, 46°) |
| `whitney-ave--before.jpg`, `--after.jpg` | Whitney Ave near 43 Ave (-73.87876, 40.74185, 34°) |

Open any of them in street view with `/?at=<longitude>,<latitude>,<facing>` and the Street button.
