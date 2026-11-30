/**
 * A walk filmed as a strip of frames (#341): the owner saw the street change shape while walking, so
 * still pictures do not prove it holds. This opens Street view on a first visit (empty cache, so tiles
 * arrive during the walk), holds "Walk forward", and saves a frame every half second, then lays them
 * out in one labelled JPG.
 *
 *   npx tsx scripts/walk-strip-cel.ts <base url> <out.jpg> [lon,lat,heading] [seconds=20] [flags=+celCity]
 *
 * Against the production build with test hooks (`pnpm build:e2e`, then `vite preview`). Chromium is muted,
 * with the GPU on and the date shifted to 2 pm.
 */
import { chromium } from "@playwright/test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

const BASE = process.argv[2] ?? "http://127.0.0.1:5393";
const OUT = resolve(process.argv[3] ?? "walk-strip.jpg");
const [lon, lat, heading] = (process.argv[4] ?? "-73.879312,40.740708,314").split(",").map(Number);
const SECONDS = Number(process.argv[5] ?? 20);
const FLAGS = process.argv[6] ?? "+celCity";

function chrome(): string | undefined {
  const root = join(homedir(), "Library/Caches/ms-playwright");
  if (!existsSync(root)) return undefined;
  for (const d of readdirSync(root).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse()) {
    const app = join(root, d, "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
    if (existsSync(app)) return app;
  }
  return undefined;
}

const dir = mkdtempSync(join(tmpdir(), "walk-strip-"));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? chrome(), headless: true, args: ["--mute-audio", "--headless=new", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await context.addInitScript(`{
    const Real = Date, shift = ${Date.parse("2026-11-30T14:00:00-05:00")} - Real.now();
    class Shifted extends Real { constructor(...a) { super(...(a.length ? a : [Real.now() + shift])); } static now() { return Real.now() + shift; } }
    globalThis.Date = Shifted;
    if (globalThis.speechSynthesis) globalThis.speechSynthesis.speak = () => {};
  }`);
  const page = await context.newPage();
  await page.goto(`${BASE}/?flags=${encodeURIComponent(FLAGS)}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const m = (window as unknown as { __map?: { isStyleLoaded(): boolean; getLayer(id: string): unknown } }).__map;
    return !!m && m.isStyleLoaded() && !!m.getLayer("road_minor");
  }, null, { timeout: 120_000 });
  await page.evaluate(([lon, lat, h]) => (window as unknown as { __showView: (...a: unknown[]) => void }).__showView("street", { lon, lat }, h, { exact: true }), [lon, lat, heading]);
  await page.waitForFunction(() => (window as unknown as { __map: { getZoom(): number } }).__map.getZoom() > 20, null, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  const walk = page.getByRole("button", { name: "Walk forward" });
  const box = await walk.boundingBox();
  if (!box) throw new Error("no Walk forward button");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const frames: Array<{ file: string; t: number }> = [];
  const t0 = Date.now();
  for (let i = 0; i < SECONDS * 2; i++) {
    const file = join(dir, `f${String(i).padStart(3, "0")}.jpg`);
    await page.screenshot({ path: file, type: "jpeg", quality: 70, clip: { x: 0, y: 0, width: 390, height: 600 } });
    frames.push({ file, t: (Date.now() - t0) / 1000 });
    const wait = (i + 1) * 500 - (Date.now() - t0);
    if (wait > 0) await page.waitForTimeout(wait);
  }
  await page.mouse.up();
  const sheet = await context.newPage();
  await sheet.setViewportSize({ width: 1600, height: 900 });
  await sheet.setContent(`<html><body style="margin:0;background:#111;color:#fff;font:600 13px system-ui">
    <div style="padding:8px 12px;font-size:16px">Walk from ${lon.toFixed(5)}, ${lat.toFixed(5)} facing ${heading}°, a frame every 0.5 s (${FLAGS})</div>
    <div style="display:grid;grid-template-columns:repeat(10,1fr);gap:4px;padding:4px">
    ${frames.map((f) => `<figure style="margin:0"><img src="data:image/jpeg;base64,${readFileSync(f.file).toString("base64")}" style="width:100%;display:block"><figcaption style="padding:2px">${f.t.toFixed(1)} s</figcaption></figure>`).join("")}
    </div></body></html>`, { waitUntil: "load" });
  await sheet.screenshot({ path: OUT, type: "jpeg", quality: 80, fullPage: true });
  console.log(`${OUT}: ${frames.length} frames`);
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
