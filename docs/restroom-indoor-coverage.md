# Which NYC malls have indoor floor plans

*Measured 2026-11-28 from OpenStreetMap through Overpass, for the restroom floor map (#249). The nightly ingest prints the same count each run (`indoor:` and `indoor plan:` lines).*

A rider at Queens Center who taps Restroom wants to know which floor the toilets are on and how to get there. The app can draw a floor plan only where OpenStreetMap has one, and **in New York that is one mall building**. Everywhere else the floor map stays off, and the app draws no made-up plan.

## What counts as a usable plan

A building gets a floor map when OpenStreetMap maps at least 20 rooms, corridors or open areas (`indoor=room`, `corridor` or `area`) inside it, each on one whole `level`. Fewer than that is a sketch, not something a rider can find their way with. The buildings are the `shop=mall` and `shop=department_store` outlines in the city; a feature belongs to the smallest one around its middle.

## What we found

| Building | OpenStreetMap | Floors with rooms | Rooms, corridors, areas | Restrooms on the plan | Usable |
| --- | --- | --- | --- | --- | --- |
| Staten Island Mall, main building (no name in OpenStreetMap) | way 246241924 | Level 1 (90), Level 2 (104) | 194, 148 of them named | 3, all on Level 2 | Yes |
| Staten Island Mall, south building (no name) | way 246241940 | Level 1 (3), Level 2 (2) | 5 | 0 | No |
| Every other mall and department store (53) | | | under 5 each on one level | | No |

There are 55 malls and department stores in New York's OpenStreetMap, 45 food courts, and 654 indoor features in all (rooms, corridors, areas and floor outlines); 527 rooms, corridors and areas sit on one whole level. Most of the rest are in airports and stations, which are not malls.

Malls a rider might expect, and what they have:

- **Queens Center**: no indoor features at all; the mall outline and two features tagged `level=0`.
- **Westfield World Trade Center**: 131 features tagged with a level (shops and restrooms), but almost no rooms or corridors, so no plan.
- **Atlantic Terminal, Manhattan Mall**: 13 and 35 indoor features, but only 3 and 1 of them rooms on one level, not enough for a plan.
- **Hudson Yards, City Point, Throggs Neck Shopping Center**: levels on shops (44, 16 and 52), no rooms.
- **Kings Plaza, Bay Plaza, Queens Place, East River Plaza**: a handful of level tags, no indoor features.

## Floors without a plan

A restroom's floor does not need a plan. Rows say "Level 2, near the food court" wherever the restroom itself is tagged. 80 of 796 public toilets and 129 businesses with toilets carry a `level`. Where both numbers are tagged, OpenStreetMap's `level=1` is the mall's "Level 2" (`level:ref=2` at the Shops at Columbus Circle, `2F` at Staten Island Mall), so floors are named that way.

## What would change this

Mapping Queens Center's corridors, shops and restrooms floor by floor in OpenStreetMap would give it a plan on the next nightly run, with no code change. The same holds for any other mall.
