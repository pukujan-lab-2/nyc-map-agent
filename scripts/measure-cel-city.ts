/**
 * Measures the cartoon city at Joju against today's street view (#341): frames a second while the view
 * is dragged round and while walking down Broadway, redraws a second when nothing moves, draw calls a
 * frame, and how long Street view takes to open on a first and a repeat visit.
 *
 *   API_PROXY_TARGET=<live origin> pnpm dev --port 5391          (dev build: it exposes window.__map)
 *   npx tsx scripts/measure-cel-city.ts [http://127.0.0.1:5391] [cpuSlowdown=4] [tiers=auto|full,lite,low]
 *
 * Chromium runs with the GPU on (ANGLE), muted, the date shifted to 2 pm, and the CPU slowed by
 * Chrome's own throttling (4x is Lighthouse's mid-range phone). The GPU is this machine's and is not
 * slowed, so frame rates are the CPU side of a mid-range phone only. Prints a Markdown table.
 */
import { chromium, type Page } from "@playwright/test";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const BASE = process.argv[2] ?? "http://127.0.0.1:5391";
const SLOW = Number(process.argv[3] ?? 4);
/** Cartoon city tiers to measure, each pinned (the governor off); "auto" lets the governor choose. */
const TIERS_TO_RUN = (process.argv[4] ?? "auto").split(",");
// Across Broadway from Joju, facing it; and the start of a walk north-west up Broadway's sidewalk.
// MEASURE_AT=knickerbocker measures on Knickerbocker Avenue at Starr Street instead, walking south-east.
const SPOTS = {
  joju: { view: { lon: -73.879476, lat: 40.740578, heading: 44 }, walk: { lon: -73.879312, lat: 40.740708, heading: 314, metres: 40, speed: 1.4 } },
  midtown: { view: { lon: -73.98563, lat: 40.75800, heading: 200 }, walk: { lon: -73.98563, lat: 40.75800, heading: 200, metres: 40, speed: 1.4 } },
  knickerbocker: { view: { lon: -73.92560, lat: 40.70294, heading: 127 }, walk: { lon: -73.92560, lat: 40.70294, heading: 127, metres: 40, speed: 1.4 } },
};
const SPOT = SPOTS[(process.env.MEASURE_AT ?? "joju") as keyof typeof SPOTS] ?? SPOTS.joju;
const JOJU_VIEW = SPOT.view;
const WALK = SPOT.walk;

function chrome(): string | undefined {
  const root = join(homedir(), "Library/Caches/ms-playwright");
  if (!existsSync(root)) return undefined;
  for (const d of readdirSync(root).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse()) {
    const app = join(root, d, "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
    if (existsSync(app)) return app;
  }
  return undefined;
}

interface Run { look: string; openFirstS: number; openRepeatS: number; dragFps: number; walkFps: number; walkWorstMs: number; walkOver100: number; idlePerS: number; draws: number; tier?: string }

async function openStreet(page: Page, cel: boolean): Promise<number> {
  await page.waitForFunction(() => {
    const m = (window as unknown as { __map?: { isStyleLoaded(): boolean; getLayer(id: string): unknown } }).__map;
    return !!m && m.isStyleLoaded() && !!m.getLayer("road_minor");
  }, null, { timeout: 120_000 });
  return page.evaluate(async ({ v, cel }) => {
    const w = window as unknown as { __map: { isSourceLoaded(id: string): boolean; getZoom(): number }; __celCity?: { stats: { buildings: number; firstFrameAt: number } } };
    const t0 = performance.now();
    const views = (await import("/src/lib/map/viewChange.ts" as string)) as { showView: (...a: unknown[]) => void };
    views.showView("street", { lon: v.lon, lat: v.lat }, v.heading, { exact: true });
    // Open = the street drawn with its buildings: eye level, the city tiles loaded and, for the cartoon
    // city, its first frame with them. Live trains keep the map busy, so "all tiles loaded" is not used.
    const ok = await new Promise<boolean>((done) => {
      const tick = () => {
        if (performance.now() - t0 > 90_000) return done(false);
        const s = w.__celCity?.stats;
        const street = w.__map.getZoom() > 20 && w.__map.isSourceLoaded("city3d");
        if (street && (!cel || (s && s.buildings > 50 && s.firstFrameAt > t0))) return done(true);
        setTimeout(tick, 25);
      };
      tick();
    });
    if (!ok) return Number.NaN;
    return (performance.now() - t0) / 1000;
  }, { v: JOJU_VIEW, cel });
}

/** Frames a second and the worst gap while `step` moves the camera every frame for `ms`. */
async function framesWhile(page: Page, kind: "drag" | "walk", ms: number): Promise<{ fps: number; worst: number; over100: number }> {
  return page.evaluate(async ({ kind, ms, walk }) => {
    const m = (window as unknown as { __map: { on(e: string, f: () => void): void; off(e: string, f: () => void): void; getBearing(): number; getPitch(): number; jumpTo(o: object): void; getCenter(): { lng: number; lat: number } } }).__map;
    const gaps: number[] = [];
    let last = 0;
    const onRender = () => {
      const now = performance.now();
      if (last) gaps.push(now - last);
      last = now;
    };
    m.on("render", onRender);
    const b0 = m.getBearing(), c0 = m.getCenter();
    const kx = 111_320 * Math.cos((c0.lat * Math.PI) / 180);
    const t0 = performance.now();
    await new Promise<void>((done) => {
      const frame = (now: number) => {
        const t = (now - t0) / 1000;
        if (kind === "drag") m.jumpTo({ bearing: b0 + Math.sin(t * 1.3) * 50 });
        else {
          // Follow mode: the camera walks along the heading at walking pace, looking ahead.
          const d = Math.min(walk.metres, t * walk.speed), h = (walk.heading * Math.PI) / 180;
          m.jumpTo({ center: [c0.lng + (Math.sin(h) * d) / kx, c0.lat + (Math.cos(h) * d) / 111_320], bearing: walk.heading });
        }
        if (now - t0 < ms) requestAnimationFrame(frame);
        else done();
      };
      requestAnimationFrame(frame);
    });
    m.off("render", onRender);
    const total = gaps.reduce((a, b) => a + b, 0);
    return { fps: gaps.length / (total / 1000), worst: Math.max(...gaps), over100: gaps.filter((g) => g > 100).length };
  }, { kind, ms, walk: WALK });
}

async function measure(cel: boolean, tier = "auto"): Promise<Run> {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? chrome(),
    headless: true,
    args: ["--mute-audio", "--headless=new", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    // tsx keeps function names with a `__name` helper that the page does not have.
    await context.addInitScript("globalThis.__name = (f) => f;");
    // 2 pm in New York for the sun, with the clock still running. Playwright's page.clock would also
    // freeze performance.now(), and every frame time with it.
    await context.addInitScript(`{
      const Real = Date, shift = ${Date.parse("2026-11-30T14:00:00-05:00")} - Real.now();
      class Shifted extends Real { constructor(...a) { super(...(a.length ? a : [Real.now() + shift])); } static now() { return Real.now() + shift; } }
      globalThis.Date = Shifted;
    }`);
    await context.addInitScript(() => {
      if (window.speechSynthesis) window.speechSynthesis.speak = () => {};
      // Count draw calls: MapLibre and three.js both draw through these four.
      const w = window as unknown as { __draws: number };
      w.__draws = 0;
      const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
      for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
        const orig = proto[name];
        proto[name] = function (this: unknown, ...a: unknown[]) {
          w.__draws++;
          return orig.apply(this, a);
        };
      }
    });
    const url = `${BASE}/?flags=${encodeURIComponent(cel ? "+celCity" : "-celCity")}`;
    const visit = async () => {
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: SLOW });
      await page.goto(url, { waitUntil: "domcontentloaded" });
      const open = await openStreet(page, cel);
      return { page, open };
    };
    const first = await visit();
    await first.page.close();
    // Repeat visit: same browser profile, so the HTTP cache and the kit in Cache Storage are warm.
    const { page, open: openRepeat } = await visit();
    if (cel && tier !== "auto") await page.evaluate((t) => (window as unknown as { __celCity: { pinTier(t: string): void } }).__celCity.pinTier(t), tier);
    await page.waitForTimeout(8000);
    const drag = await framesWhile(page, "drag", 6000);
    await page.waitForTimeout(2000);
    // Redraws while nothing is touched (live trains and weather may still ask for some).
    const idle = await page.evaluate(async () => {
      const m = (window as unknown as { __map: { on(e: string, f: () => void): void; off(e: string, f: () => void): void } }).__map;
      let n = 0;
      const f = () => n++;
      m.on("render", f);
      await new Promise((r) => setTimeout(r, 5000));
      m.off("render", f);
      return n / 5;
    });
    const draws = await page.evaluate(async () => {
      const w = window as unknown as { __draws: number; __map: { triggerRepaint(): void; once(e: string, f: () => void): void } };
      const counts: number[] = [];
      for (let i = 0; i < 5; i++) {
        await new Promise<void>((r) => {
          w.__map.once("render", () => {
            w.__draws = 0;
            w.__map.once("render", () => {
              counts.push(w.__draws);
              r();
            });
            w.__map.triggerRepaint();
          });
          w.__map.triggerRepaint();
        });
      }
      return Math.round(counts.sort((a, b) => a - b)[2]);
    });
    await page.evaluate((v) => import("/src/lib/map/viewChange.ts" as string).then((m: { showView: (...a: unknown[]) => void }) => m.showView("street", { lon: v.lon, lat: v.lat }, v.heading, { exact: true })), WALK);
    await page.waitForTimeout(8000);
    const walk = await framesWhile(page, "walk", Math.round((WALK.metres / WALK.speed) * 1000));
    const tierAtEnd = await page.evaluate(() => {
      const s = (window as unknown as { __celCity?: { stats: { tier: string; baseBuilds: number } } }).__celCity?.stats;
      return s ? `${s.tier}, city planned ${s.baseBuilds}x` : undefined;
    });
    return { look: cel ? `cartoon city (${tier === "auto" ? "tier by governor" : `${tier}, pinned`})` : "today's look", openFirstS: first.open, openRepeatS: openRepeat, dragFps: drag.fps, walkFps: walk.fps, walkWorstMs: walk.worst, walkOver100: walk.over100, idlePerS: idle, draws, tier: tierAtEnd };
  } finally {
    await browser.close();
  }
}

const rows: Run[] = [];
rows.push(await measure(false));
for (const tier of TIERS_TO_RUN) rows.push(await measure(true, tier));
const f = (n: number, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : "n/a");
console.log(`CPU slowed ${SLOW}x, GPU not slowed.\n`);
console.log("| Look | Street view opens, first visit | repeat visit | fps dragging | fps walking | worst walking frame | walking frames over 100 ms | redraws a second, idle | draw calls a frame | tier at end |");
console.log("|---|---|---|---|---|---|---|---|---|---|");
for (const r of rows) console.log(`| ${r.look} | ${f(r.openFirstS)} s | ${f(r.openRepeatS)} s | ${f(r.dragFps, 0)} | ${f(r.walkFps, 0)} | ${f(r.walkWorstMs, 0)} ms | ${r.walkOver100} | ${f(r.idlePerS)} | ${r.draws} | ${r.tier ?? "-"} |`);
