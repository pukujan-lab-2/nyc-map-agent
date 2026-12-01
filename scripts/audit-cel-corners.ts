/**
 * Corner audit for the cartoon city (#341): street view at about 30 fixed spots in its areas, two
 * headings each, at phone and desktop size, from the production build, and one labelled contact sheet
 * per area and size. Every cartoon-city pull request looks at every tile before it is called done.
 *
 *   pnpm build:e2e                                        (the production build, with test hooks)
 *   API_PROXY_TARGET=<live origin> pnpm exec vite preview --outDir .e2e-build --port 5393 --strictPort
 *   npx tsx scripts/audit-cel-corners.ts [http://127.0.0.1:5393] [out dir] [extra flags, e.g. -celCity]
 *
 * Chromium runs with the GPU on, muted, the date shifted to 2 pm. Writes <out>/<area>-<phone|desktop>.jpg
 * and the single frames beside them in <out>/tiles/. A spot outside the cartoon city's areas is
 * labelled so on its tile.
 */
import { chromium, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const BASE = process.argv[2] ?? "http://127.0.0.1:5393";
const OUT = resolve(process.argv[3] ?? "docs/design/cel-city/audit");
const FLAGS = process.argv[4] ?? "+celCity";

interface Spot { area: string; name: string; lon: number; lat: number; headings: number[] }
/** Standing on the sidewalk 15 m short of each corner; the first heading looks along the avenue, the second across it. */
export const SPOTS: Spot[] = [
  {area: "joju", name: "Broadway & 45th Avenue / Elmhurst Avenue", lon: -73.88125, lat: 40.741906, headings: [135, 45]},
  {area: "joju", name: "Broadway & Whitney Avenue", lon: -73.880484, lat: 40.741337, headings: [135, 45]},
  {area: "joju", name: "Broadway & Pettit Avenue", lon: -73.884125, lat: 40.74343, headings: [123, 33]},
  {area: "joju", name: "Broadway & Dongan Avenue", lon: -73.879532, lat: 40.740638, headings: [134, 44]},
  {area: "joju", name: "Broadway & Justice Avenue", lon: -73.877269, lat: 40.737841, headings: [195, 105]},
  {area: "joju", name: "Broadway & Cornish Avenue", lon: -73.880181, lat: 40.74111, headings: [135, 45]},
  {area: "joju", name: "Broadway & Corona Avenue", lon: -73.878127, lat: 40.739462, headings: [141, 51]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Johnson Avenue", lon: -73.931901, lat: 40.707714, headings: [325, 235]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Hart Street", lon: -73.92294, lat: 40.701499, headings: [307, 217]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Willoughby Avenue", lon: -73.924444, lat: 40.702357, headings: [307, 217]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Myrtle Avenue", lon: -73.918099, lat: 40.698797, headings: [303, 213]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Ingraham Street", lon: -73.93131, lat: 40.707077, headings: [325, 235]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Suydam Street", lon: -73.923686, lat: 40.701927, headings: [307, 217]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Grove Street", lon: -73.916178, lat: 40.697652, headings: [307, 217]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Melrose Street", lon: -73.927454, lat: 40.70406, headings: [307, 217]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Troutman Street", lon: -73.925946, lat: 40.703207, headings: [307, 217]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Jefferson Street", lon: -73.926701, lat: 40.703634, headings: [307, 217]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Stanhope Street", lon: -73.920687, lat: 40.700215, headings: [307, 217]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Starr Street", lon: -73.925199, lat: 40.702785, headings: [307, 217]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Himrod Street", lon: -73.919936, lat: 40.699789, headings: [307, 217]},
  {area: "knickerbocker", name: "Knickerbocker Avenue & Harman Street", lon: -73.919187, lat: 40.699363, headings: [307, 217]},
  {area: "joju", name: "Joju, from across Broadway", lon: -73.879476, lat: 40.740578, headings: [44, 314]},
  {area: "joju", name: "Broadway mid-block by Joju (wide street)", lon: -73.879312, lat: 40.740708, headings: [314, 134]},
  // The owner's screenshot (2026-11-30, 22:14Z): floating windows, a tall blank wall, the camera boxed in.
  {area: "joju", name: "Grand Av & Simonson St", lon: -73.881109, lat: 40.735572, headings: [90, 270]},
  // On the lawn by its two courts, facing them. The basemap has no playground shape here, only these.
  {area: "joju", name: "Moore Homestead Playground", lon: -73.88175, lat: 40.74196, headings: [265, 85]},
  {area: "knickerbocker", name: "Maria Hernandez Park", lon: -73.9242, lat: 40.70345, headings: [37, 217]},
  {area: "knickerbocker", name: "Starr Street row houses (dense row)", lon: -73.924942, lat: 40.703177, headings: [37, 217]},
];
// Extra spots for the citywide build: AUDIT_MIDTOWN=1.
if (process.env.AUDIT_MIDTOWN) {
  SPOTS.push(
    { area: "midtown", name: "Times Square, 7 Av & W 45 St", lon: -73.98563, lat: 40.758, headings: [200, 110] },
    { area: "midtown", name: "Midtown block, W 44 St between 6 & 7 Av", lon: -73.9840, lat: 40.7568, headings: [299, 119] },
    { area: "midtown", name: "Bryant Park lawn", lon: -73.98370, lat: 40.75362, headings: [90, 270] },
    { area: "midtown", name: "Herald Square, Broadway & W 34 St", lon: -73.98785, lat: 40.75040, headings: [200, 20] },
    { area: "midtown", name: "Grand Central front, E 42 St at Park Av", lon: -73.97720, lat: 40.75160, headings: [10, 280] },
    { area: "midtown", name: "5th Avenue at W 47 St (wide avenue)", lon: -73.978387, lat: 40.756897, headings: [29, 209] },
    { area: "midtown", name: "W 46 St between 5 & 6 Av (narrow street)", lon: -73.98060, lat: 40.75740, headings: [299, 119] },
  );
}

const ALL_SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } } as const;
// AUDIT_ONLY=elmhurst,whitney keeps only the spots whose names contain one of the words (before/after pairs).
if (process.env.AUDIT_ONLY) {
  const keep = process.env.AUDIT_ONLY.toLowerCase().split(",");
  for (let i = SPOTS.length - 1; i >= 0; i--) if (!keep.some((k) => SPOTS[i].name.toLowerCase().includes(k))) SPOTS.splice(i, 1);
}
// AUDIT_SIZES=phone runs one size only (a quick pass); both by default.
const SIZES = Object.fromEntries(Object.entries(ALL_SIZES).filter(([k]) => !process.env.AUDIT_SIZES || process.env.AUDIT_SIZES.split(",").includes(k)));

function chrome(): string | undefined {
  const root = join(homedir(), "Library/Caches/ms-playwright");
  if (!existsSync(root)) return undefined;
  for (const d of readdirSync(root).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse()) {
    const app = join(root, d, "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
    if (existsSync(app)) return app;
  }
  return undefined;
}

type W = { __map: { getZoom(): number; jumpTo(o: object): void; areTilesLoaded(): boolean; isStyleLoaded(): boolean; getLayer(id: string): unknown }; __showView?: (...a: unknown[]) => void; __celCity?: { stats: { active: boolean; ready?: boolean; at?: { lng: number; lat: number } | null; buildings: number } } };

/** Goes to a spot and waits for the street and the cartoon city round it. Returns whether the cartoon city is drawing there. */
async function goTo(page: Page, s: Spot): Promise<boolean> {
  await page.evaluate((s) => (window as unknown as W).__showView?.("street", { lon: s.lon, lat: s.lat }, s.headings[0], { exact: true }), s);
  await page.waitForFunction(() => (window as unknown as W).__map.getZoom() > 20, null, { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const cel = FLAGS.includes("+celCity");
  if (cel) {
    // Right after the page loads the layer has not switched on yet: let it, or the wait below ends at once
    // and the first spot is shot in today's look.
    await page.waitForFunction(() => !!(window as unknown as W).__celCity?.stats.active, null, { timeout: 15_000 }).catch(() => {});
    await page.waitForFunction((s) => {
      const st = (window as unknown as W).__celCity?.stats;
      if (!st?.active) return true; // outside the areas: nothing to wait for
      const at = st.at;
      return !!at && st.buildings > 20 && Math.abs(at.lng - s.lon) < 0.004 && Math.abs(at.lat - s.lat) < 0.004;
    }, s, { timeout: 45_000 }).catch(() => {});
  }
  await page.waitForFunction(() => (window as unknown as W).__map.areTilesLoaded(), null, { timeout: 20_000 }).catch(() => {});
  // Review the full look every time: the frame-rate governor may drop a tier while tiles load.
  await page.evaluate(() => (window as unknown as { __celCity?: { pinTier(t: string): void } }).__celCity?.pinTier("full"));
  await page.waitForTimeout(2500);
  return page.evaluate(() => !!(window as unknown as W).__celCity?.stats.active);
}

async function sheet(page: Page, title: string, tiles: Array<{ file: string; label: string }>, cols: number, out: string) {
  const html = `<html><body style="margin:0;background:#111;font:600 14px system-ui;color:#fff">
    <div style="padding:10px 14px;font-size:18px">${title}</div>
    <div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:6px;padding:6px">
    ${tiles.map((t) => `<figure style="margin:0"><img src="data:image/jpeg;base64,${readFileSync(t.file).toString("base64")}" style="width:100%;display:block"><figcaption style="padding:4px 2px 8px">${t.label}</figcaption></figure>`).join("")}
    </div></body></html>`;
  await page.setContent(html, { waitUntil: "load" });
  await page.screenshot({ path: out, type: "jpeg", quality: 78, fullPage: true });
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? chrome(),
  headless: true,
  args: ["--mute-audio", "--headless=new", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
try {
  // AUDIT_SHEETS_ONLY=1: lay out the frames already in <out>/tiles again, without taking new ones.
  if (process.env.AUDIT_SHEETS_ONLY) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const files = readdirSync(join(OUT, "tiles")).filter((f) => f.endsWith(".jpg")).sort();
    for (const area of [...new Set(SPOTS.map((x) => x.area))]) {
      for (const size of Object.keys(SIZES)) {
        const tiles = SPOTS.filter((x) => x.area === area).flatMap((x) => x.headings.map((h) => {
          const slug = x.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
          return { file: join(OUT, "tiles", `${area}-${size}-${slug}-${h}.jpg`), label: `${x.name}, facing ${h}°` };
        })).filter((t) => files.includes(t.file.split("/").pop()!));
        if (tiles.length) await sheet(page, `${area}: ${size} (${FLAGS})`, tiles, size === "phone" ? 6 : 3, join(OUT, `${area}-${size}.jpg`));
      }
    }
    process.exit(0);
  }
  mkdirSync(join(OUT, "tiles"), { recursive: true });
  /** Views that open with something solid under 3 m ahead (fails the run). */
  const tooClose: string[] = [];
  const areas = [...new Set(SPOTS.map((s) => s.area))];
  for (const [size, viewport] of Object.entries(SIZES)) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    await context.addInitScript(`{
      const Real = Date, shift = ${Date.parse("2026-11-30T14:00:00-05:00")} - Real.now();
      class Shifted extends Real { constructor(...a) { super(...(a.length ? a : [Real.now() + shift])); } static now() { return Real.now() + shift; } }
      globalThis.Date = Shifted;
      if (globalThis.speechSynthesis) globalThis.speechSynthesis.speak = () => {};
    }`);
    const page = await context.newPage();
    await page.goto(`${BASE}/?flags=${encodeURIComponent(FLAGS)}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => {
      const m = (window as unknown as W).__map;
      return !!m && m.isStyleLoaded() && !!m.getLayer("road_minor");
    }, null, { timeout: 120_000 });
    const done: Record<string, Array<{ file: string; label: string }>> = {};
    for (const s of SPOTS) {
      const active = await goTo(page, s);
      for (const [k, h] of s.headings.entries()) {
        if (k) {
          // Open Street view again facing the new way: turning the map itself would swing the camera round
          // the point it looks at, 10 m ahead, and could put it inside a building.
          await page.evaluate(([s, h]) => (window as unknown as W).__showView?.("street", { lon: s.lon, lat: s.lat }, h, { exact: true }), [s, h] as const);
          await page.waitForTimeout(3000);
        }
        const file = join(OUT, "tiles", `${s.area}-${size}-${s.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${h}.jpg`);
        await page.screenshot({ path: file, type: "jpeg", quality: 75 });
        // Room ahead of the eye: under ROOM_AHEAD_M the view opens on something at arm's length.
        const { room, trunk } = await page.evaluate(() => {
          type Probe = (p: { lon: number; lat: number }, b: number) => number;
          const w = window as unknown as { __map: { _camera: { transform: { getCameraLngLat(): { lng: number; lat: number } } }; getBearing(): number }; __celRoomAhead?: Probe; __celTrunkAhead?: Probe };
          const c = w.__map._camera.transform.getCameraLngLat(), p = { lon: c.lng, lat: c.lat }, b = w.__map.getBearing();
          return { room: w.__celRoomAhead ? w.__celRoomAhead(p, b) : null, trunk: w.__celTrunkAhead ? w.__celTrunkAhead(p, b) : 0 };
        });
        // Under 3 m fails the run; under the 6 m Street view looks for, the tile says so in amber.
        const close = room !== null && room < 3, near = room !== null && room < 6;
        if (close) tooClose.push(`${size} ${s.name} ${h}°: ${room.toFixed(1)} m ahead`);
        // A trunk or post in the middle of the picture (0 none, 1 dead centre at arm's length; see trunkOnLine).
        const flag = close ? `<span style="color:#ff5a4f">TOO CLOSE, ${room.toFixed(1)} m: </span>` : near ? `<span style="color:#ffb84f">${room.toFixed(1)} m ahead: </span>` : trunk >= 0.3 ? `<span style="color:#ffb84f">trunk ahead: </span>` : "";
        if (trunk >= 0.3) console.log(`  trunk ahead, ${trunk.toFixed(2)}`);
        (done[s.area] ??= []).push({ file, label: `${flag}${s.name}, facing ${h}°${active || !FLAGS.includes("+celCity") ? "" : " (outside the cartoon city)"}` });
        console.log(size, s.area, s.name, h, active ? "" : "(inactive)");
      }
    }
    const sheetPage = await context.newPage();
    for (const area of areas) {
      await sheet(sheetPage, `${area}: ${size} (${FLAGS})`, done[area] ?? [], size === "phone" ? 6 : 3, join(OUT, `${area}-${size}.jpg`));
    }
    await context.close();
  }
  if (tooClose.length) {
    console.log(`\n${tooClose.length} view(s) open with something under 3 m ahead:\n  ${tooClose.join("\n  ")}`);
    process.exitCode = 1;
  } else console.log("\nEvery view opens with at least 3 m of room ahead.");
} finally {
  await browser.close();
}
