# Underground subway localization, LiDAR capture apps, and open-source SLAM plan

Written 2026-12-25. Records our comparison of Sensor Logger, MiSensorKit, and RTAB-Map, how Washington, Singapore, Tokyo, London, and Seoul handle underground stations, and the open-source mapping and localization stack we will pilot once we have an iPhone with LiDAR. Any backend pipeline or new converter described below is a *(proposal)* and does not exist yet unless noted as built.

Companion to [`docs/PLAN-underground-guidance.md`](../PLAN-underground-guidance.md) and [`docs/research/2026-12-23-walking-simulation-sidewalk-accuracy-and-app-decisions.md`](2026-12-23-walking-simulation-sidewalk-accuracy-and-app-decisions.md).

## Opening decision

On our 2026-11-13 Union Square walk, step counting drifted about 63 metres past the second elevator until we measured stride length on the platform first (cutting drift to about 23 metres). Compass readings drifted between +54 and −147 degrees from the real corridor. That leaves us with two distinct jobs: mapping stations in true metres once, and guiding riders offline with a lightweight reset when they want one.

- For **mapping stations** (an owner or volunteer walking off-peak with a LiDAR iPhone), MiSensorKit replaces Sensor Logger as the main capture app because it records synced video, LiDAR depth, Apple ARKit camera poses, accelerometer, gyroscope, magnetometer, barometer, and GPS in one free download. RTAB-Map is the companion live check for verifying long hallways stay straight before leaving the station.
- For **rider-side tests, watches, and live desk prototyping**, Sensor Logger stays useful for background or pocket runs, WearOS/Apple Watch logging, and live WebRTC Sandbox or MCP sessions.
- For **navigation itself**, stationary objects (overhead signs, pillars, elevator doors, stairwells, turnstiles) stay the backbone. Gaussian splatting is optional for remote 3D previews, not the positioning map for 472 stations.

## What we already built and tested

- COLMAP and Brush built a movable Gaussian splat from the Queensboro Plaza walk (`docs/presenter/qa/evidence.json`, `docs/presenter/qa/stack.json`). Aligning it to the station map and testing localization from new angles remain open.
- Six sensor-and-video walks sit in Octo (`Jamaica–Sutphin Blvd`, `86 St`, `67 Av`, `Cortlandt St → R/W`, `Union Sq → NYU`, and `Union Sq evening`), plus a local 13-minute iPhone 11 replay (`public/replay/union-sq-walk.json`: 392 GPS fixes, 780 barometer samples spanning 7.0 m, 1,553 heading samples, 235 steps) and a filmed transfer at `74 St–Broadway`.
- Vision-model sign reading matched 6 of 8 station frames with 0 wrong. The Queensboro barometer trace showed a clear ~9 m climb, consistent with the [FloorPair study](https://www.mdpi.com/1424-8220/19/16/3622).
- Our native iOS Capacitor plugin (`native/sensors/ios/Sources/NativeSensorsPlugin/NativeSensorsPlugin.swift`) already exposes CoreLocation heading and CMAltimeter barometer readings, and our VPS already runs a dedicated PostGIS database (`nyc-map-postgis`, database `stations`).
- All six existing Sensor Logger walks remain valid for stride-length learning, barometer level detection, and replay testing.

## Sensor Logger vs. MiSensorKit vs. RTAB-Map

Sensor Logger is strong for everyday motion logs and live phone streaming, but it leaves out four things needed to turn a walk into an accurate 3D station map:

1. **Continuous Apple ARKit 6-DoF camera trajectory** (the smooth 3D path of where the phone moved and turned through space).
2. **Frame-synchronized LiDAR depth and per-frame confidence maps** (real distances in metres, not just RGB images or occasional snapshots).
3. **Per-frame camera calibration** (intrinsics and extrinsics) formatted for 3D reconstruction pipelines.
4. **Live on-device loop closure** (RTAB-Map specifically lets you confirm on screen that a long hallway did not warp before leaving the station).

| App | Price | Synced IMU + barometer + GPS | ARKit 6-DoF pose | LiDAR depth + confidence | Live loop closure | Role in our plan |
| --- | --- | --- | --- | --- | --- | --- |
| MiSensorKit (EPFL VILAB) | Free (no ads or account) | Yes (accelerometer, gyroscope, magnetometer, barometer, GPS) | Yes | Yes (estimated depth on non-LiDAR iPhones) | No | Primary station-mapping recorder |
| RTAB-Map iOS ([introlab/rtabmap](https://github.com/introlab/rtabmap)) | Free, open source | Raw ARKit logs (up to 60 Hz) | Yes | Yes | Yes | On-site hallway drift check |
| Stray Scanner (Stray Robots) | Free, open source | Raw IMU text logs | Yes | Yes | No | Simple backup raw RGB-D recorder |
| Spectacular Rec | Commercial SDK / CLI | IMU + VISLAM | Yes | Yes | Yes | Optional shortcut for Gaussian splats |
| Record3D | Free trial + one-time unlock | No full sensor suite | Yes | Yes | No | Optional home Wi-Fi depth streaming |
| Sensor Logger (tszheichoi) | Free / optional extras | Yes (plus watch apps) | No | Snapshot depth only | No | Pocket/background tests, watches, WebRTC Sandbox, MCP |

Sensor Logger's live WebRTC mode (Sandbox) connects a phone to a browser via a QR code and PeerJS data channel without saving data to the phone, which fits desk testing against our walk simulator. Its MCP bridge (`https://mcp.sensorlogger.app/mcp`) uses the same QR-code pairing so an AI assistant can pull live readings, trigger haptics, and generate one-tap recording setups. Neither replaces local recording underground, where mezzanines and transfer tunnels drop cellular signal.

## How other cities handle underground stations

| City / system | How it positions riders | Hardware inside stations | What transfers to New York |
| --- | --- | --- | --- |
| Washington, D.C. (WMATA, 98 stations) via [Waymap](https://www.waymapnav.com/case-studies/wmata-washington-metro) | LiDAR + 360° mapping once; visual fingerprint at the start; offline step counter, gyroscope, compass, barometer, and stride learning underground | None | Closest match to our plan and NYC dead zones |
| Singapore (SBS Transit interchanges) via [Waymap](https://www.waymapnav.com/case-studies/sbs-transit-singapore) | Same Waymap sensor-fusion stack tied to street routes and live arrivals | None | Confirms the approach works in dense multi-line hubs |
| Tokyo (Toei Subway, Tochomae) | [Google Indoor Live View](https://www.kotsu.metro.tokyo.jp/eng/news/2024/20240123_11382.html): camera frames matched against cloud station scans to draw AR arrows | None | Good precedent for camera-arrow lock-on when signal exists |
| London (Underground) | Earlier [Wayfindr](https://tfl.gov.uk/info-for/media/press-releases/2015/december/wayfindr-launches-with-major-london-underground-trial-at-euston) Bluetooth beacon trial at Euston; newer deployments like GoodMaps lean on LiDAR mapping, camera lock-on, and phone sensors | Beacons in the old trial; none in newer ones | Avoid beacons; they cost too much to install and maintain |
| Seoul (Naver Map / Kakao Metro) | Deep underground 5G/Wi-Fi triangulation, detailed 3D station layouts, and exact car/door exit guidance | Dense telecom 5G and public Wi-Fi | Adopt car/door exit tips; skip signal-dependent tracking |

Waymap and NYC Map Agent converge on the same zero-hardware, offline-first design. Our advantage is cost and signage: instead of commercial scanning rigs and agency contracts, an off-the-shelf LiDAR iPhone paired with open tools and New York's hanging overhead signs lets us map pilot stations directly.

## Open-source SLAM, 3D AI models, and stationary landmarks

### 3D foundation models and neural SLAM (backend mapping)

| Project | Source | What it adds | Fit here |
| --- | --- | --- | --- |
| VGGT (CVPR 2025 Best Paper) | [facebookresearch/vggt](https://github.com/facebookresearch/vggt) | Predicts camera poses, depth, point maps, and tracks from video in under a second; exports to COLMAP | Fast pass on our existing non-LiDAR station videos |
| MapAnything | [facebookresearch/map-anything](https://github.com/facebookresearch/map-anything) | Metric 3D reconstruction that fuses RGB frames with optional LiDAR depth, poses, and calibration | Top pick for processing MiSensorKit captures |
| MASt3R-SLAM (CVPR 2025) | [rmurai0610/MASt3R-SLAM](https://github.com/rmurai0610/MASt3R-SLAM) | Real-time dense monocular SLAM (~15 fps) with loop closure and global optimization | Handles dim tiled walls better than classic ORB-SLAM |
| CUT3R (CVPR 2025 Oral) | [CUT3R/CUT3R](https://github.com/CUT3R/CUT3R) | Stateful recurrent transformer for online metric 3D reconstruction on static and dynamic video | Option for busy walk-through clips |
| DPVO | `princeton-vl/DPVO` | Deep patch-based visual odometry for accurate camera trajectories | Lightweight trajectory baseline on smaller GPUs |
| GLOMAP | [colmap/glomap](https://github.com/colmap/glomap) | Global Structure-from-Motion replacing slow incremental COLMAP | Faster classical cross-check |

### Crowd masking and optional Gaussian splat previews

- **WildGS-SLAM** ([GradientSpaces/WildGS-SLAM](https://github.com/GradientSpaces/WildGS-SLAM)) and **WildGaussians** ([jkulhanek/wild-gaussians](https://github.com/jkulhanek/wild-gaussians)) use DINOv2 uncertainty maps to ignore moving pedestrians in both camera tracking and Gaussian splats.
- **SAM 2 and Grounded-SAM** strip moving commuters out of mapping frames before projecting fixed structures into 3D.

### Lightweight visual relocalization and signboard maps

- **Niantic ACE / ACE Zero / GLACE** ([nianticlabs/ace](https://github.com/nianticlabs/ace), [nianticlabs/acezero](https://github.com/nianticlabs/acezero)) compress an entire scene into a ~4 MB neural network in roughly 5 minutes on one GPU. Any rider can lock back on from a single regular RGB photo with no LiDAR on their phone.
- **hloc + LightGlue** ([cvg/Hierarchical-Localization](https://github.com/cvg/Hierarchical-Localization), [cvg/LightGlue](https://github.com/cvg/LightGlue)) plus MegaLoc provide a modular self-hosted backend fallback when a rider has signal (benchmarked on [visuallocalization.net](https://www.visuallocalization.net/)).
- **TextSLAM / TextInPlace (2025)** and OCR-to-3D projection turn hanging subway signs into fixed 3D text landmarks that sit above rush-hour crowds and separate identical-looking pillars and hallways.
- **ConceptGraphs** (`Concept-Graphs/concept-graphs`) builds compact semantic 3D landmark graphs, and **SpatialLM** ([manycore-research/SpatialLM](https://github.com/manycore-research/SpatialLM)) turns raw point clouds into structured walls, doors, and oriented 3D boxes.

Apple's native `ARWorldMap` helps hold short-term tracking inside one session, but saved maps bloat and break when crowds or lighting shift. Apple RoomPlan helps scan small rooms or alcoves, not long subway corridors or global relocalization.

## Offline mapping vs. live rider loop *(proposal)*

```mermaid
graph TD
    M1["Off-peak LiDAR walk (MiSensorKit)"] --> M2["Upload on Wi-Fi"]
    M2 --> M3["GPU: SAM 2 + MapAnything"]
    M3 --> M4["3D signs + 4 MB ACE file"]
    R1["Download station pack at entrance"] --> R2["Offline steps + barometer + route"]
    R2 --> R3["Optional 1-photo ACE or sign check"]
    R3 --> R2
    M4 --> R1
```

| Mode | Dead zones | Data & battery | Crowds | Recommended use |
| --- | --- | --- | --- | --- |
| Live video streaming to backend | Fails in tunnels and mezzanines | Heavy (~50–150 MB/min with depth) | Packet drops break tracking | Desk tests only (USB or Wi-Fi) |
| Offline capture, then Wi-Fi upload | Immune | Zero cellular during walk | Full offline masking (SAM 2, WildGS) | All station mapping |
| On-device core + 1-photo lock-on | Core stays 100% offline | ~4 MB model + small JSON; ~200 KB per optional check | Overhead signs stay above crowds | All live riders |

## Three-step pilot once a LiDAR iPhone is ready *(proposal)*

1. Walk one pilot station (Union Square or Elmhurst Av) off-peak for 10 minutes with MiSensorKit. Hold outside on the sidewalk for 10 seconds to anchor GPS, walk smoothly to the platform, and glance at each hanging sign, elevator, and stairwell. Run a quick RTAB-Map check if a hallway is long.
2. Record a second short walk through that same station on a busier day using a regular non-LiDAR phone.
3. Build a small GPU script to mask passersby with SAM 2, fuse poses with MapAnything, store stationary sign and elevator positions in PostGIS (`stations`), and train a ~4 MB Niantic ACE file. Test whether the busy-day non-LiDAR video locks onto the right spot before scaling to more stations or adding a custom capture screen inside our own iOS app.
