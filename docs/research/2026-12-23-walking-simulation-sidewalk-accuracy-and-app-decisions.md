# Walking simulation, NYC sidewalk accuracy, and phone-app decisions

Notes from our December 23, 2026 review of walking simulation, sidewalk positioning, street-level imagery, the phone app shell, `freebathroom.nyc`, and three Street View bugs filed the same day.

See [`docs/APP_RELEASE.md`](../APP_RELEASE.md) for the phone-app build checklist, [`docs/PLAN-underground-guidance.md`](../PLAN-underground-guidance.md) for station-walk tests, and [`docs/PRIVACY.md`](../PRIVACY.md) for the phone-first privacy boundary.

## 1. How major maps and open-source tools simulate walking

Every mature mapping app simulates walking by keeping the location source separate from the navigation screen. Normally, the screen listens to real phone sensors. During a simulation, the app unplugs those sensors and plugs in a replayer that feeds steady coordinates, walking speed, and heading into the exact same live navigation engine.

Apple does this with GPX route playback through CoreLocation. Mapbox does it with its replay location provider (`ReplayLocationProvider` / `MapboxReplayer`), which turns a planned route or saved trip log into timed updates with pause, speed controls, synthetic drift, and off-route detours. Google uses Android's mock location provider alongside recorded street walks replayed back at a desk.

Four open-source projects cover the parts we need:

- **Ferrostar** (Stadia Maps): open-source turn-by-turn navigation designed for MapLibre, with a clean simulated location provider and off-route detection.
- OsmAnd: open-source phone map app with built-in navigation simulation, a speed slider, and saved-track replay.
- Valhalla: already running on our server (`nyc-valhalla.timer`); includes Meili map matching to snap jittery GPS walks onto real NYC streets and sidewalks.
- Organic Maps / CoMaps: lightweight offline walking guidance reference.

Much of the plumbing already exists in this repository. `src/lib/geo/devGeo.ts` (`appGeo()`) and `src/lib/geo/sharedLocation.ts` already route the whole app through one swappable location source, and `src/lib/geo/simWalk.ts` replays a preset Union Square route (`?sim=walk` and `?sim=wrongway`). `src/features/agent/TripPreview.tsx` and `usePlayer.ts` run route previews, while `src/features/liveview/RouteGuide.tsx` and `LiveViewBeta.tsx` drive outdoor walking and camera arrows. Under `src/features/recorder/clean/` and `src/features/underground/motion.ts`, we already have step-and-compass dead reckoning, checkpoint pinning, and barometer level detection.

We also have real NYC recordings to replay. Locally, `public/replay/union-sq-walk.json` holds a 13-minute iPhone 11 walk with 392 GPS fixes (7.7 m best, 17.4 m median, 1,120.8 m worst underground spike, 182 fixes within 15 m), 780 barometer readings spanning 7.0 m, 1,553 heading samples, and 235 steps. Six real phone sensor-and-video recordings are stored in Octo: `Jamaica–Sutphin Blvd` (Dec 6), `86 St` (Nov 26), `67 Av` (Nov 18), `Cortlandt St→R/W` (Nov 14), `Union Sq→NYU` (Nov 14, an outdoor street walk), and `Union Sq evening` (Nov 14).

*(proposal)* A full walk simulator would add three pieces on top of what we have: simulating any planned walking route with play, pause, and speed controls across the live map, turn banners, 3D Street View, and camera arrows; optional NYC stress-test toggles for Midtown GPS bounce, compass wobble, signal freezes, and wrong-turn reroutes; and replaying our real NYC recordings while comparing raw traces against Valhalla sidewalk-snapped paths.

## 2. Why maps get NYC sidewalks wrong — and why Google Maps leads

A typical NYC street is 10 to 20 m wide from curb to curb, while urban-canyon GPS signals bouncing off glass and concrete routinely drift 10 to 30 m. Subway grates, buried utilities, steel building frames, and passing buses also pull phone magnetic compasses off by 15 to 40 degrees. On older maps stored as a single line down the middle of the road, telling the east sidewalk from the west sidewalk from GPS alone is often a coin flip.

Google Maps stays ahead by stacking **four extra clues** on top of basic GPS: 3D Mapping Aided GPS on Android (using skyscraper models to identify and subtract bounced satellite signals), crowdsourced Wi-Fi and Bluetooth storefront fingerprints, more than 15 years of Street View imagery backing Live View camera lock-on (down to roughly 0.5 m and a couple of degrees), and separately mapped sidewalks and crosswalks.

A web app cannot read raw Android satellite bounce angles or nearby storefront Wi-Fi signals. For this app, the practical lessons are to anchor firmly when we know the rider's physical spot (for instance, a chosen subway exit or tapped corner), avoid bossy left-or-right sidewalk claims whenever reported GPS accuracy is wide, and tune smoothing against realistic Midtown drift inside the walk simulator.

## 3. Street imagery for visual sidewalk lock-on

Downloading or training on Google Street View photos is not a viable path. Google Maps Platform terms prohibit storing imagery or training competing mapping and positioning models on it, which would threaten a public release. Flat Street View tiles also leave out the 3D depth geometry and camera poses that make visual positioning accurate.

Open NYC options cover the gap without Google's restrictions:

- **Mapillary** (already wired into `src/lib/api/mapillary.ts` and `src/components/RestroomPhoto.tsx` for storefront photos) and KartaView provide millions of openly licensed NYC street photos; Mapillary also publishes computed 3D camera poses and point clouds.
- Owner-recorded phone walk videos cover subway entrances, mezzanines, and transfer corridors where street-view cars cannot drive.
- Off-the-shelf open visual localization pipelines (such as HLoc and feature matchers) recognize corners, awnings, and street signs without training a vision model from scratch.
- Google's paid ARCore Geospatial service remains an optional future path if a native app ever needs Google's exact visual lock-on and budgets per lookup.

Visual sidewalk lock-on requires camera mode to see storefronts. Once locked, it corrects both the camera arrows and the regular map dot; without the camera, guidance relies on GPS, compass, gyroscope, and barometer.

## 4. Web app versus native phone app

The repository already holds a **Capacitor phone-app shell** (`ios/`, `android/`, `capacitor.config.ts`, `native/sensors`, documented in [`docs/APP_RELEASE.md`](../APP_RELEASE.md)) that wraps the same web build. For real NYC walking navigation, the native app beats a browser tab on three points: location keeps running with the screen locked via `@capacitor-community/background-geolocation`, the native compass works without Safari permission prompts, and the phone's barometer (`CMAltimeter` on iOS, pressure sensor on Android) is available — mobile browsers block barometers completely.

The website stays the zero-install entry point sharing the same code. Moving the native app toward TestFlight and Google Play still needs the placeholder app ID (`com.example.nycmapagent`) replaced, [`docs/PRIVACY.md`](../PRIVACY.md) published publicly, Apple Developer Program ($99/year) and Google Play Console ($25 once) accounts set up, locked-screen spoken turns tested on hardware, barometer elevator rides wired into underground guidance, and optionally dropping `public/presenter-media/` (about 43 MB of the ~90 MB app bundle).

## 5. Restroom handoffs, `freebathroom.nyc` audit, and three Street View bugs

Existing map handoffs are still wired on `main`:

- Live walking guidance (`src/features/liveview/RouteGuide.tsx` via `walkingMapsUrl` in `src/lib/geo/openInMaps.ts`) shows **Open in Maps**, opening Apple Maps walking directions on iOS or Google Maps walking directions on Android and desktop.
- Individual restroom cards (`src/components/RestroomPhoto.tsx` via `googleMapsLink` in `src/lib/geo/mapsLink.ts`) link directly to **Open in Google Maps** for that place.
- Transit route sheets (`src/features/agent/TripRoutes.tsx`) still offer transit handoffs to Google Maps and Apple Maps.

A live check of `https://freebathroom.nyc` on December 23, 2026 confirmed the Cloudflare domain (`freebathroom.nyc` and `www.freebathroom.nyc`) is active and redirects cleanly to `https://freebathroom.nyc/app?restrooms=1`. Green restroom pins load across all five boroughs next to the bottom-left quick actions (`Restroom`, `My train`, `Plan trip`, `Find exit`), all restroom and transit requests succeed, and the console shows zero errors. Two standalone polish items remain open: without shared location, the opening viewport centers too far west (leaving much of Newark, Jersey City, and Bayonne on the left half of the screen), and the browser tab title still reads `"NYC Map Agent: get around New York by asking"` rather than a restroom-specific title.

Three Street View bugs reported the same day were logged in the issue tracker before changing code:

- **Bus stop pole signs jump and ignore taps** ([#416](https://github.com/pukujan-lab-2/nyc-map-agent/issues/416)): fixed in this branch. `toKerb()` in `src/lib/map/celWalls.ts` ran `outOfWalls()` against registered prop posts from the prior build, making each 15 m rebuild shove a pole off its own post box; `src/lib/map/three/furniture.ts` registered unsnapped coordinates for tap targets instead of the kerb-snapped pole; and `src/features/transit/TransitLayer.tsx` let background 2D station labels block `pickStreet()`.
- Restroom trip preview ends without facing the door or auto-opening a unified card ([#417](https://github.com/pukujan-lab-2/nyc-map-agent/issues/417)): waiting on owner approval. `src/features/restrooms/RestroomCard.tsx` calls `beginRestroomTrip()` without `setWalkTarget()`, so `RestroomOverlay` never turns toward the storefront or opens `ArrivalCard`. *(proposal)* Collapse `RestroomPlace` and `ArrivalCard` into one shared restroom card that auto-opens after a preview with a clear on-screen arrow pointing at the storefront, offers `Walk me there` plus a quiet `Open in Maps` handoff (hiding `Walk me there` once physically at the door), and opens that same card when tapping the destination storefront instead of the generic `StorefrontCard`.
- Public restrooms appear twice in different spots in Street View ([#418](https://github.com/pukujan-lab-2/nyc-map-agent/issues/418)): waiting on owner preference. `RESTROOMS_LAYER` stays visible during Street View even though `furniture.ts` expects 2D icon layers to hide at street level, while `furniture.ts` snaps the 3D kiosk out onto the street curb via `onPavement` + `toKerb` — showing the same park comfort station both on the building and at the curb.

## 6. Open decisions to revisit

| Decision | What it unlocks | Options / next step |
| --- | --- | --- |
| Walk simulator scope | Test outdoor guidance and Midtown drift from a desk | Build all three pieces (any planned route, NYC noise toggles, real recording replay), or start with route playback only |
| Visual sidewalk lock-on pilot | Sidewalk-accurate camera positioning without Google | Pilot Mapillary plus owner recordings on one block (Union Square or 67 Av), or defer until the walk simulator lands |
| Native phone app rollout | Locked-screen GPS, native compass, and real barometer | Prepare TestFlight and Android test builds (replace app ID, publish privacy page, wire barometer rides), or stay web-first |
| `freebathroom.nyc` polish | Better standalone first impression for restroom visitors | Tighter NYC first-load framing and a restroom-focused tab title, or leave shared with the main map defaults |
| Unified restroom preview arrival ([#417](https://github.com/pukujan-lab-2/nyc-map-agent/issues/417)) | One consistent card and clear pointer after a preview | Approve one shared card (`Walk me there` + quiet `Open in Maps` on preview, no walk button on physical arrival) plus storefront arrow |
| Street View park restroom marker ([#418](https://github.com/pukujan-lab-2/nyc-map-agent/issues/418)) | One marker per public restroom at street level | Hide the 2D green pin in Street View and keep the 3D kiosk at the curb, or keep park 3D markers beside the comfort-station building |
