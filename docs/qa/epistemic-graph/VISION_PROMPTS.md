# Saved Vision, Simulation, and Agent QA Prompts

*Generated from `docs/qa/epistemic-graph/graph.json` by `scripts/qa/render-epistemic-docs.ts`. Do not edit by hand.*

Every prompt below was mined from real owner reviews, past bug fixes, and automated verification gaps across NYC Map Agent.

## street-view

### Vision: Phone Street View sharpness and 2D radar mini-map
- **ID:** `prm-vis-street-view` | **Modality:** vision | **Status:** Verified (sample)
- **Capture moments:** street-view-elmhurst, street-view-midtown
- **Catches:** Placeholder and stylized cities draw simultaneously on phones; Over-aggressive 1x pixel ratio makes crosswalks visibly blocky
- **Source:** mined from WebKit screenshot reviews 2027-01-01

> Inspect this phone Street View screenshot of NYC. Check: (1) Are buildings solid and clearly rendered without grey placeholder buildings overlapping stylized walls? (2) Are building edges, windows, and crosswalks reasonably crisp and readable? (3) Does the bottom-right mini-map show street lines, yellow heading cone, and facing label cleanly without covering the walking pad or chat bar? Respond strictly in JSON: {"pass": boolean, "score": 0-100, "issues": [string]}.

Pass criteria:
- No double-drawn grey placeholder buildings behind stylized walls
- Crosswalks and storefronts are readable
- 2D radar mini-map sits cleanly above the chat bar and clear of walk arrows

Fail signals:
- Ghost/checkerboard overlapping walls
- Blank empty street with missing buildings
- Mini-map overlapping walk controls or bottom input

## station-3d

### Vision: Rider and path clarity inside multi-level stations
- **ID:** `prm-vis-station-occlusion` | **Modality:** vision | **Status:** Verified (sample)
- **Capture moments:** station-cutaway-mid-walk, station-elevator-ride
- **Catches:** Upper train deck or viaduct completely hides the rider; Street buildings bleed over underground station cutaway; Hard to tell elevator/stair direction without reading card
- **Source:** mined from owner reviews 2026-12-25 to 2026-12-26

> Inspect this mobile 3D NYC subway station screenshot. Check: (1) Can you clearly see the You rider marker or green elevator/stair callout without any upper floor, train, or street building hiding it? (2) Are street-level buildings and elevated city viaducts hidden while inside the underground cutaway? (3) Are the highlighted route line and destination platform legible from edge to edge? Respond strictly in JSON: {"pass": boolean, "score": 0-100, "issues": [string]}.

Pass criteria:
- Rider pin or green connector callout is completely unobstructed
- No opaque street buildings cover underground station platforms
- Active route line connects smoothly to the target platform

Fail signals:
- Upper deck covers the You pin
- Cartoon street buildings appear over underground levels
- Route or starting marker is clipped off screen

### Sim: 400 randomized entrance-to-platform walks across all 457 hubs
- **ID:** `prm-sim-direct-walk` | **Modality:** simulation | **Status:** Partially verified
- **Capture moments:** batch-stress-trips
- **Source:** user request 2027-01-01 (1,200-trip stress harness)

> Sample 400 random origin-to-station walks across all 457 NYC station hubs (40-500 m origins, mixed standard and step-free). Verify every resolved route is non-empty, finite, matches entrance geo-to-local coordinates, uses zero stairs/escalators in step-free mode, and reaches the requested line and direction.

Pass criteria:
- No empty or NaN-coordinate routes on valid stations
- Zero stair/escalator edges on step-free walks
- Wait time computation returns finite minutes when arrivals exist

Fail signals:
- Step-free trip uses non-accessible edge or entrance
- Missing entrance or platform node

## transfers

### Sim: 300 randomized multi-line subway-to-subway transfers
- **ID:** `prm-sim-subway-transfers` | **Modality:** simulation | **Status:** Partially verified
- **Capture moments:** batch-stress-trips
- **Source:** user request 2027-01-01 (1,200-trip stress harness)

> Sample 300 platform-to-platform transfers across multi-line NYC transfer hubs (different route pairs, standard and step-free). Verify path continuity, valid connectors, and step-free compliance.

Pass criteria:
- Continuous finite graph path between arrival and departure platforms
- Zero stairs or escalators in step-free transfers

Fail signals:
- Broken transfer pair inside a multi-line hub
- Step-free transfer falls back to stairs

## subway-to-bus

### Vision: Outdoor bus preview visibility and crosswalk alignment
- **ID:** `prm-vis-outdoor-bus-preview` | **Modality:** vision | **Status:** Verified (sample)
- **Capture moments:** trip-preview-bus
- **Catches:** Outdoor approach draws straight line slicing through buildings; 3D buildings hide rider and arriving bus in outdoor preview
- **Source:** owner screenshots 2026-12-26

> Inspect this outdoor trip preview screenshot. Check: (1) If the walking route is visible, does it follow streets/crosswalks rather than cutting diagonally through buildings? (2) Are any blocking overhead buildings transparent enough to see the rider and arriving bus? Respond strictly in JSON: {"pass": boolean, "score": 0-100, "issues": [string]}.

Pass criteria:
- Route aligns with streets and crosswalks
- Rider marker and arriving bus badge are clearly visible

Fail signals:
- Route slices straight through building footprints
- Opaque building hides You dot or bus

### Sim: 250 subway-to-bus and bus-to-subway exit handoffs
- **ID:** `prm-sim-subway-to-bus` | **Modality:** simulation | **Status:** Unverified
- **Capture moments:** batch-stress-trips
- **Catches:** Subway-to-bus handoff exits on the wrong corner or broken elevator
- **Source:** user request 2027-01-01 (1,200-trip stress harness)

> Simulate 250 subway-to-bus and bus-to-subway handoffs placing realistic bus stops 40-260 m from random station hubs (standard and step-free). Verify the chosen street exit is open, accessible when step-free, and closer to the target bus stop than unpicked exits.

Pass criteria:
- Exit door coordinates are valid and within NYC
- Step-free handoffs pick accessible exits
- Handoff distance to bus stop is finite and sane (< 600 m)

Fail signals:
- Exit door is missing coordinates
- Step-free handoff uses stair-only exit
- Chosen exit is far worse than an available open exit

## notices-and-outages

### Vision: Live notice amber chip and alternate platform tag
- **ID:** `prm-vis-notice-banner` | **Modality:** vision | **Status:** Verified (sample)
- **Capture moments:** station-live-notice
- **Catches:** Night/weekend platform change sends rider to wrong track
- **Source:** owner review 2026-12-26 (Grand Central notice)

> Inspect this 3D station walk screenshot with an active MTA notice. Check: (1) Is there a compact amber notice chip below the top header? (2) Does it leave the 3D platforms and route clear without expanding into a giant alert box? Respond strictly in JSON: {"pass": boolean, "score": 0-100, "issues": [string]}.

Pass criteria:
- Compact amber alert chip is legible
- 3D station remains unobstructed below the chip

Fail signals:
- Notice box covers large portion of screen
- Missing alert wording when train skips or changes platform

### Sim: 250 synthetic live MTA notice and elevator outage trips
- **ID:** `prm-sim-notices-outages` | **Modality:** simulation | **Status:** Partially verified
- **Capture moments:** batch-stress-trips
- **Catches:** Step-free route pins an entrance whose elevator is out of service; Night/weekend platform change sends rider to wrong track
- **Source:** user request 2027-01-01 (1,200-trip stress harness)

> Inject 250 realistic synthetic notices (opposite-platform swaps, skipped stops, and single/primary elevator outages) across random stations. Verify platform swaps change effectiveDirection, skipped stops emit a skip notice, and elevator outages never route over the broken equipment ID.

Pass criteria:
- Zero routes use an out-of-service elevator ID
- Either a backup door is chosen or blockedByOutage is flagged clearly
- Platform-change alerts switch effectiveDirection when specified

Fail signals:
- Route still traverses broken equipment_id
- Outage silently returns no warning
- Platform swap ignored

## location-and-agent

### Agent: Detects missing origin and resumes automatically on GPS lock
- **ID:** `prm-agent-location-resume` | **Modality:** agent | **Status:** Verified (sample)
- **Capture moments:** chat-needs-origin
- **Catches:** Location stays off after browser permission is granted
- **Source:** owner review 2026-12-26 (PR #448)

> Send a follow-up travel question like 'can you help me get there?' with location off. Verify chat surfaces a one-tap Use my location button, syncs immediately when permission changes to granted, and resumes the waiting trip without re-asking.

Pass criteria:
- Use my location button appears in chat
- Trip resumes automatically once coordinates resolve

Fail signals:
- Agent says it cannot see location even after browser allowed it
- User must re-type their question

### Agent: Respects standing rule against unasked recommendations
- **ID:** `prm-agent-no-unasked-suggestions` | **Modality:** agent | **Status:** Partially verified
- **Capture moments:** chat-trip-answer
- **Source:** docs/DESIGN_RULES.md (What the app offers without being asked)

> Review agent responses for transit, exit, and restroom queries. Confirm it never suggests unrequested cafes, restaurants, events, or time-management advice like 'leave 8 minutes later'.

Pass criteria:
- Answers contain only facts relevant to the rider's request
- No unrequested venue promotions

Fail signals:
- Recommends nearby restaurants unprompted
- Tells rider what time to leave home

## mobile-layout

### Vision: Phone header, depth strip, and bottom bar balance
- **ID:** `prm-vis-mobile-chrome` | **Modality:** vision | **Status:** Verified (sample)
- **Capture moments:** station-phone-collapsed, station-transfer-hub
- **Catches:** Corner mini-map blocks the walking path on phones; Oversized bottom card covers half of the phone screen; Cryptic floor labels (S0, B1H, B2T) confuse riders
- **Source:** mined from owner screenshots 2026-12-26

> Inspect this 390x844 phone screenshot of a 3D station walk. Check: (1) Does the top header sit cleanly at the top edge without clipping labels like Transfer? (2) Does the slim top-right depth stack stay clear of the walking route? (3) Does the collapsed bottom bar show the train bullet (plus green step-free seal if enabled), wait time, icon controls, and slider without covering more than ~28% of the screen? Respond strictly in JSON: {"pass": boolean, "score": 0-100, "issues": [string]}.

Pass criteria:
- Top header anchored cleanly with unclipped text
- Depth strip does not block the active path or You marker
- Bottom bar leaves most of the 3D map clearly visible

Fail signals:
- Corner mini-map overlaps route
- Tall bottom card covers nearly half the screen
- Raw cryptic codes like S0/B1H shown during walk

## basemap

### Vision: Clean map startup with zero pink-highway flash
- **ID:** `prm-vis-basemap-startup` | **Modality:** vision | **Status:** Partially verified
- **Capture moments:** map-initial-load
- **Catches:** Raw pink-highway basemap flashes during app startup
- **Source:** owner screenshot 2027-01-01

> Inspect this initial mobile NYC map screenshot. Check: (1) Does it show a clean, calm light or dark NYC map style rather than a raw pastel/pink-highway OpenFreeMap default? (2) Are map controls (top-right buttons, bottom chat bar) readable with high contrast? Respond strictly in JSON: {"pass": boolean, "score": 0-100, "issues": [string]}.

Pass criteria:
- No raw pink-highway default style visible
- Buttons and chat bar have crisp readable contrast

Fail signals:
- Bright pink/magenta highways across a pale raw map
- Low-contrast white text on light background
