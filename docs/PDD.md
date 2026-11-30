# Product design document: the agent-first app

*Handoff written 2026-10-24 for whichever coding agent (Codex CLI, Grok CLI, Claude or a person) finishes the work. Read `PROJECT.md` (what the app is for), `docs/DESIGN_RULES.md` (the owner's design rules, binding) and `AGENTS.md` (repository rules) first. This file says what to build next, how to check it and how to ship it.*

## The problem in one paragraph

The app is turning from a data dashboard into an accessible assistant: a clean, fast New York map with a chat and voice agent on top. The owner has agreed every screen on a design canvas. About two thirds of it is now built on one local branch, but the rest is not, nothing has been checked end to end in a browser, and nothing is deployed. The job is to finish the screens below, check them with Playwright at phone and desktop sizes against the design frames, and ship through one pull request to `main`, which deploys automatically.

## Where the work is

- **Branch:** `preview/agreed-ui`, a local branch (not pushed yet) checked out at the worktree `../nyc-map-agent-preview` next to the main checkout. It is `main` plus:
  - the 26 feature branches of the realignment, combined earlier as `integration/agent-first` (open PRs #346–#360 and #378–#393 each hold one piece);
  - the chat-first home and expandable commute alert (`feat/agreed-ui-chat`);
  - the round map buttons, Layers panel, Change view menu and subway line panel (`feat/agreed-ui-map`);
  - the design rules and the agent's standing rules (`docs/agent-design-rules`);
  - the first part of the work below (commits `08ba438`, `2277a0b`, `c5b8b71`).
- **Design frames:** `docs/design/frames/*.dc.html`, one file per screen, with `canvas.json` giving titles and layout. They are reference markup, not runnable pages: they need the design canvas runtime, and `{{name}}` holes are filled by the small script at the bottom of each file. Read the inline styles for exact sizes, colours and spacing. The owner can also show the live canvas.
- **Node modules:** `node_modules` in the preview worktree is a symlink to an installed copy. Run tools as `node_modules/.bin/<tool>` from the worktree, or run `pnpm install` for a real install.

## Screens and how they connect

| Frame file | Title | Status in code |
|---|---|---|
| `HomeDaily.dc.html` | 11 · Home for a daily explorer | Built (chat bar, Right now card, Home/Work pills, four task buttons); menu row added in `08ba438` |
| `Commute.dc.html` | 12 · Commute alert | Built: tappable notice and "Take the C instead" |
| `MyDay.dc.html`, `MyDayClosed.dc.html` | 13 · My day (open), 13b · closed | Menu row built; **dropdown contents to finish** |
| `Memory.dc.html` | 15 · Data (what we remember) | **To build** |
| `Main.dc.html` | 1 · Home, first visit | Built |
| `Listening2.dc.html` | 2 · Hands-free orb | Built |
| `Answer2.dc.html` | 3 · Answer card | Built |
| `Layers.dc.html` | 4 · Layers panel | Built; must move into the menu row |
| `Line.dc.html` | 5 · A subway line, selected | Built |
| `ViewMenu.dc.html` | 6 · Change view | Built; Aerial height changed in `c5b8b71` |
| `Trip.dc.html` | 6 · Plan trip preview | Exists from earlier work; restyle to match |
| `Exit.dc.html` | 7 · Find exit underground | Exists; restyle to match |
| `Walk.dc.html` | 8 · Walk with landmark checkpoints | Partly exists (landmark guide); restyle |
| `Train.dc.html` | 9 · Following your train | Built |
| `Calibrate.dc.html` | 10 · Aim the camera at a landmark | Not built (camera scaffold exists behind a flag) |
| `Bus.dc.html` | 14 · Following your bus | Partly; route drawn north–south, must be crosstown |

`Answer.dc.html` and `Listening.dc.html` are older options; ignore them.

The main flows, as the prototype links them:

<details>
<summary>Flow diagram</summary>

```mermaid
graph TD
  H[Home 11] --> D[My day 13]
  H --> R[Restroom answer 3]
  R --> W[Walk with landmarks 8]
  W --> C[Calibrate 10]
  H --> X[Find exit 7]
  X --> C
  D --> A[Commute alert 12]
  A --> L[Line panel 5]
```

</details>

1. Home → My day → "Tonight" notice → commute alert → "Show me on the map" → line panel → "Follow a train" → following your train.
2. Home → Restroom → answer card → "Walk me there" → walk with landmarks; "I'm lost" → calibrate → back to the walk.
3. Home → Find exit → "I'm out" → calibrate → walk.
4. Home → Plan trip → preview → "Use this route" → following your train.
5. Home → menu row → Layers, Data, City data, Settings, Filters.

## Screen space: who wins and what closes what

Many things want the same small screen: the menu row's dropdowns, the line panel, the answer card, the voice orb, the trip preview, the follow card and the walk guide. These rules say which one wins. They apply to every screen size. **Status** says whether the code does it yet; anything marked *to build* doesn't exist until a commit names it.

### The focus always stays on screen

The **focus** is the one thing the person is tracking right now. The first item in this list that applies is the focus:

1. the train or bus they are following;
2. their own position on a walk or trip that is playing;
3. the place an answer is about (a restroom, an exit, a stretch of line);
4. the stretch of line a picked notice affects;
5. their own blue dot.

**Rule:** at depth 0, 1 and 2 (below), the focus is always inside the part of the map no panel covers. Only depth 3 may cover it.

**How the code does it** (built in #409 and #410, `src/lib/map/mapCover.ts`):
- Every panel that sits over the map is marked as a **cover**: `data-map-cover`, or the `task-top` / `task-bottom` classes.
- The map adds padding on the edge each cover sits against, so its centre (where the focus is kept) moves into the clear part.
- A cover wider than 60% of the map pads the top or bottom. A narrower one pads its side.
- At least a quarter of the map, and never less than 160 px, always stays clear in each direction. When two covers would take more than that, both paddings shrink by the same share.
- Fitting a route or an alert to the screen (`framePadding`) adds its own margins on top of the cover padding.

**When space runs out, the panel gives way, never the focus.** The steps, in order:
1. The panel's list scrolls inside a capped height. An opened notice is capped at 30% of the screen height and the answer at 44%.
2. The older of two panels folds down to its chip or pill.
3. Only then does a panel reach depth 3 and cover the focus.

### Depth levels

Each tap goes one level deeper. A casual user getting around should never need to go past depth 1.

| Depth | What it is | Examples | May cover the focus? |
|---|---|---|---|
| 0 | Map only, with the fixed parts | Chat bar, quick bar, menu row, task buttons | No |
| 1 | One surface opened by a tap: the least information that answers | A menu dropdown with its sections folded; Change view; the line panel (next trains and about one and a half notices); the answer card (one line and one button); the voice orb; the trip preview; the follow card; the walk guide; the exit card | No |
| 2 | One step inside it | An opened notice; **More** on an answer (sources, What's nearby, Other options); an unfolded section of My day; the agent's working steps | No |
| 3 | A deliberate full focus | City data dashboards; street view; a full notice or See all list; the Data policy page | Yes, and it closes back to depth 2 |

<details>
<summary>Depth diagram</summary>

```mermaid
graph TD
  M[Depth 0: map] --> P[Depth 1: one panel]
  P --> I[Depth 2: inside the panel]
  I --> F[Depth 3: full focus]
  F -->|close| I
  I -->|close| P
  P -->|close| M
```

</details>

Closing always steps back one level, so Esc and Back (`dismissTop`, built) close the top level first.

### Who wins

Only one depth-1 surface is open at a time, except for the pairs listed under each screen size. When a new one opens, the higher row in this table wins:

| Rank | Surface | When something higher opens | Status |
|---|---|---|---|
| 1 | An active task: following a train or bus, walking, the trip preview, find exit | Stays. It owns the screen until the person ends it. | Built |
| 2 | The voice orb (hands-free, listening) | Ends when a task starts (`AgentOverlay.tsx`); the spoken answer still finishes | Built |
| 3 | The answer card | Folds to its question chip when a task starts; reopens on tap | Built (#412) |
| 4 | The line panel | A view of the one sheet like every other panel: opened over an answer it hides it, and Back brings the answer again (`src/lib/sheet/sheetMachine.ts`, #180) | Built |
| 5 | A menu dropdown or Change view | Closes. Opening one closes the other (the sheet machine's `menu`). The menu row is hidden while a line, a follow, a walk or street view is active (`MenuRow.tsx`). | Built |

**One place decides** (built, #412; one machine for the whole sheet since #145): `src/lib/sheet/sheetMachine.ts` is an XState state machine. Each surface reports only whether it is open, and the machine decides what shows, what folds and which menu closes. `screenSpace.test.ts` opens every pair of surfaces in both orders at small-phone, phone and wide sizes against a hand-written table. A new surface that competes for space must report to it and get a row in that table.

What closes what, besides the ranking:
- **Sending a question** closes any drawer or details sheet (`closeAll`, built) and any open menu dropdown (built, #412).
- **Starting a task** (Use this route, Follow a train, Walk me there) closes the answer down to its chip (built, #412) and ends hands-free (built).
- **An empty-map tap** closes a details sheet and leaves the Layers drawer open (the sheet machine's slot, built). It never closes an active task.
- **Opening a menu dropdown while an answer is open** folds the answer to its chip (built, #412). The dropdown is the single focus until it closes, and then the answer comes back.

### By screen size

| Size | Where panels dock | Pairs allowed together | Extra limits |
|---|---|---|---|
| **Small phone** (under 375 px wide or under 700 px tall, such as an iPhone SE) | The one bottom sheet, resting on the chat bar. Walking guidance and a followed train also keep a banner at the top. | Only that banner and the sheet | The clear strip is often the 160 px minimum. Depth-2 lists use the caps above. |
| **Phone** (375–639 px) | The same one bottom sheet, and the same banner | Only that banner and the sheet | Same caps |
| **640 px and up** (tablet and desktop alike, #180) | One left card, always there, with the chat bar at its foot; a sheet view shows at its top. The banner heads the left side above it. | Only that banner and the card | The card is at most 400 px and 44% of the width, so the middle of the map stays clear. |

### Checking these rules

*Built in #412* (`e2e/screen-space.spec.ts`, which measures the cover rectangles; reading the map's own padding is still to add): a Playwright test runs at 320×568, 375×667, 390×844, 820×1180, 1280×800 and 1440×900. For each depth-1 and depth-2 surface it:
1. opens the surface;
2. reads the map's padding and the cover rectangles;
3. checks that the focus point (the map centre after padding) is inside the clear area, and that the clear strip is at least 160 px;
4. checks that Esc steps back exactly one level.

## Remaining work

Do these in order, one commit each, with tests where logic is involved. After each, run the checks in "Checking" and look at it in the browser.

1. **Menu row: verify and finish** (`src/features/agent/AgentHome.tsx` and neighbours, commit `08ba438`).
   - Order: My day, Layers, Filters, Data, City data, Settings.
   - The active item is always leftmost: a pill with icon and label, light when its dropdown is open, dark when closed. The rest follow as icons on small dark discs with no outline, sizes 44/40/34/28/24/20 px and opacity 1/0.9/0.7/0.5/0.32/0.18, wrapping round. The row fades out at its right edge.
   - No dots or arrows on the pill.
   - Tapping an icon makes it active and opens its dropdown. Tapping the active pill toggles it. Only one dropdown is open at a time.
   - *Done when:* at 390×800 it matches `MyDay.dc.html` and `MyDayClosed.dc.html`, and a Playwright test taps each item and checks it becomes leftmost.
2. **My day dropdown** (frame 13).
   - **Today:** the user's usual-line notices from what `commute.ts` and the alerts feed already give. Each row opens the commute notice or line panel.
   - **Your rides:** line-bullet chips of the usual trips.
   - **Looked up:** the last 5 trips the user planned, stored on the device only.
   - Sections fold; only one is open.
   - No food, café or shop suggestions, and no "leave later" advice.
3. **Data dropdown** (frame 15, "What we remember").
   - Switches with icon and short label: Daily rides, Home & Work, Chats · 30 days, Trips looked up, Exact location (off by default). Then See all, Data policy and a red Delete everything, with one confirmation.
   - Everything is stored in `localStorage` only. Turning a switch off stops recording that kind and clears it. No banner.
   - *Done when:* unit tests cover recording, switching off and delete-all.
4. **Layers, Filters, City data and Settings dropdowns.**
   - Layers moves the existing small panel (`Layers.dc.html`) into the row.
   - Filters reuses today's map filters.
   - City data opens the existing 311 and crash dashboards. This is the one place a focused full dashboard is allowed.
   - Settings collects the existing settings (language, voice, advanced mode).
5. **Right-side quick bar** (commit `2277a0b`, verify): Change view, a compass that appears only when the map is rotated or tilted, then Center on my location. Nothing else.
6. **Verify the fixes in `c5b8b71`.**
   - The "More layers" drawer never covers the chat bar on a phone.
   - With a line notice open, each station name shows once.
   - Aerial is clearly higher and wider than Closer.
7. **Short memory summary to the agent.**
   - When Daily rides or Home & Work is on, the client sends one line such as "Usually takes the A from 59 St to 14 St around 8:40 on weekdays". Add it as an optional field in `src/features/agent/schema.ts`; the server adds it to the system prompt (`server/features/agent/prompt.ts`) only when present.
   - Never send full history or coordinates.
   - Test both cases.
8. **Restyle the task screens to match their frames:** Trip (6), Exit (7), Walk (8), Train (9), Bus (14, crosstown route). Calibrate (10) can stay behind its flag if the camera work is too large; say so in the PR.
9. **Dead ends.** Every button in the frames does something or is hidden. What's nearby and Other options ask the agent.
10. **Screen space rules: the parts marked *to build*** in "Screen space: who wins and what closes what" above.
    - Fold the answer to its question chip when a task starts or a menu dropdown opens.
    - Fold the line panel to its pill under an answer on a phone.
    - Close menu dropdowns when a question is sent.
    - Dock the line panel right from 640 px.
    - Add the Playwright check for the focus and the clear strip at the six sizes.
    - *Done when:* that check passes at every size.

## Rider walks: the second half of the product (added 2026-11-16)

This file was written for the agent-first app: the map, the chat and its screens. Since the hackathon on 2026-11-14 the product has a second half that the sections above do not cover: riders record their walks through stations, and those walks become the data the guidance is built from. The loop is written out on issue #186; this section says where each part is specified, what is built, and what remains.

**The loop.** A rider records a walk → it is sent to us → the backend cleans it (path, levels, snapped to fixed points) → it becomes checkpoints a rider can follow → each cleaned walk is a versioned dataset the AI's answers are checked against, and open data → walks build the station in 3D → the next rider gets a preview before the trip and guidance in the station.

| Part | Where it is specified | State on 2026-11-16 |
| --- | --- | --- |
| Recorder (`/record`) and the Record button on home | #185; `src/features/recorder/record/`; `docs/RECORDING_FORMAT.md` | Built and live. Saves to the rider's phone; nothing is uploaded |
| Switch camera, first-time screens and consent, Up or Down on marks, Send in one tap | #223; `docs/specs/RECORDER_CONTRIBUTIONS.md` with its contract tests; pictures in `docs/specs/recorder-screens/` | Not built. The collaborator's work; the checks switch on as each piece lands |
| A small app that adds the barometer | #223, piece 5 | Not built. Needs an Apple Developer account |
| Clean-up of a recording into a path with levels | `docs/HACKATHON_GEOAI_2026.md`, "Data and method" | Functions exist with tests; run by hand on one walk |
| Walk guide and replay of the one filmed trip | `src/features/walkguide/`, `src/features/recorder/replay/` (flags `walkGuide`, `stationReplay`) | Built for Cortlandt St to 14 St-Union Sq |
| Datasets and checking the AI | #186 | One dataset uploaded by hand to Phoenix; agent traces are live; no comparison runs yet |
| Publishing walks as open data | #186 | Not built. Needs decisions on faces in video, consent and licence |
| 3D station from walk video | #186 (the mentor's tools) | Not built |
| Preview before the trip, camera guidance in the station | #186; `public/coming-soon.html` shows the intended look | Preview exists for the one trip; camera guidance with arrows is not built |
| Follow a phone without GPS | #196; `public/live/` | Built and live; not walked with on a real phone |
| The underground presenter (`/present`, Design Baker) | NMA-0064; `docs/specs/PRESENTER.md`; `src/features/presenter/`, `server/features/presenter/` | Built on `codex/present-underground`; guided walk, live Q&A, QR end screen; shipping check in the spec's test plan |

**Also built since this file was written, and specified elsewhere:** the tracker health page and prediction scoring (#11), the spoken notice walks, their sorting and their speech cache (#198, #206, #208, #218), and the what-is-coming page.

**Design rules for this half** (`docs/DESIGN_RULES.md` still binds): a rider sees only what they need; the recorder's screens use pictures and a few words; nothing recorded by a rider is published without their agreement, and video is not published until faces are blurred.

**Remaining work, in order:** the four pieces on #223, then storage for uploads once the owner picks it, then automatic clean-up of an arriving walk, then the barometer app.

## Restroom list order (added 2026-11-30)

**Why this section exists.** On 2026-11-30 in Elmhurst the restroom list headed "Open now, nearest first" showed, in this order: a station restroom 16 minutes away, a playground 1 minute away, a café 4 minutes away, a library 8 minutes away, a playground 8 minutes away, a shop 4 minutes away, a restaurant 8 minutes away. Two causes: the phone kept the public list from when the page opened, so places that had opened since read "Hours may have changed"; and a ranking that added and subtracted minutes (free, confirmed, guessed) broke "nearest first". The owner's words: get the sorting right, specify it, and check it with metamorphic tests and a hidden holdout.

**The rule.** The list does what its heading says.

1. **Tiers, in this order:** open now; hours unknown; reported (several riders lately could not use it or found none, and it is not closed); closed. A reported place is never in the first two tiers.
2. **Within a tier, nearest first** by walking minutes. Nothing moves a place above one that is nearer in the same tier: no bonuses, no penalties.
3. **Ties** (the same whole minute): a free public restroom (public list or subway station, no fee), then a business, then a guess ("Likely has a restroom"); then one a rider confirmed in the last 30 days; then by name, A to Z.
4. **Which places are listed:** within 1,600 m (about a 25-minute walk), at most 20, nearest first; guesses take at most 8 of those 20, the nearest 8.
5. **The pick at the top** ("Closest") is the nearest open, unreported place; the free public offer beside a business is the nearest open, unreported free public place at most 5 minutes further.
6. **Fresh hours.** The phone fetches the public list and the business list again when its copy is over 5 minutes old, so a place that opened since never reads "Hours may have changed". That label means only that the source's own record is over 30 days old.

**Contract the tests use.** `listOrder(options, answers)` in `src/features/restrooms/pick.ts` takes options `{ id, name, minutes, open: { status: "open" | "unknown" | "closed" }, business, likely?, fee }` and answers `{ [id]: { confirmedAt: string | null, warn: boolean } }`, and returns the options in list order. `pickRestroom(options, answers)` returns `{ closest, free }`. `chooseShown(options)` returns the up-to-20 listed.

**Metamorphic checks** (`src/features/restrooms/order.metamorphic.test.ts`): relations that must hold for any input, run over generated lists.

- Shuffling the input never changes the output.
- Making one place farther never moves it earlier; making it nearer never moves it later.
- Adding a place never changes the order of the others.
- Closing a place never moves it earlier; reporting a place never moves it earlier.
- Within each tier the minutes never go down.
- The same rider and places, all moved by the same offset, give the same order.

**Hidden holdout** (`src/features/restrooms/holdout/`): cases written from the owner's evidence (the Elmhurst list above, Times Square on 2026-11-29, Bryant Park) by an agent that has not seen the ranking code, each with the expected order. Whoever changes the ranking runs them and does not read or tune to them; a failing case is either a bug in the code or a question for the owner, and the case itself is never edited to pass.

## Checking

Run from the preview worktree. CI requires check, lint, api, e2e, deps, size and gitleaks to pass before `main` accepts a merge. The commands are in `package.json` and `.github/workflows/ci.yml`:

- type check (`tsc --noEmit`), eslint, vitest;
- dependency rules (`depcruise`): the core code must not import feature code;
- knip (unused code);
- size-limit: if a budget fails only because the new UI grew a bundle, raise that budget in `.size-limit.json` modestly and say by how much in the PR. The branch already needs the restrooms chunk at 2.7 kB, the agent overlay at 18.5 kB and all JS at 962 kB;
- the OpenAPI check (`tsx scripts/openapi.ts --check`);
- Playwright e2e.

**Seeing it in a browser:**

- **Dev server:** `API_PROXY_TARGET=https://nyc.design-bakery.com node_modules/.bin/vite --port 5195 --strictPort` runs the app against the production API, with no secrets needed.
- **Location:** in development it is faked to Elmhurst, Queens (`src/lib/geo/devGeo.ts`), so nothing asks for the real one. Never call `navigator.geolocation` directly; use `appGeo()`.
- **Playwright:** check at 390×800 and 1280×800. Take screenshots of each screen and compare them by eye (or with a vision model) against the frame files. Write e2e tests for the menu row, the Data switches and the chat bar staying visible.

## Shipping

1. Commit everything on `preview/agreed-ui`, push it, and open one pull request to `main`.
   - Write it reader-first, as `AGENTS.md` requires: the problem, what changes, how to verify, what stays the same.
   - List the PRs it folds in with `Refs #N`.
   - Mention that it supersedes draft #341, whose top-bar idea became the menu row.
2. Wait for the required checks.
3. Merging to `main` runs `pnpm db:migrate` on production. A Komodo action then deploys main to the VPS within about 5 minutes; `deploy/README.md` has the details.
   - This release carries one migration, `db/migrations/20261024000100_osm_toilets.sql`, which only adds a table and a view column.
   - Watch the deploy job to the end and open the site at phone size afterwards.
4. Afterwards, with the owner's OK, close the folded-in PRs with a comment pointing at the merged one.

## Rules that still apply

- Ask the owner before anything irreversible beyond this plan.
- Don't pull secrets from the production server.
- Updates go inside the app only, no push notifications.
- User data stays on the phone by default.
- Before filing any issue, follow the issue-log rules in `AGENTS.md`.
