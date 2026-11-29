// The 125 St skip and the 42 St elevator, played as a rider would, silently, against local server code and the
// MTA's live feeds. Usage: node verify4.mjs <outDir> [port]
import { chromium } from "@playwright/test";
import fs from "node:fs";
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const port = process.argv[3] ?? "5199";
const browser = await chromium.launch({ executablePath: process.env.EXE, args: ["--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
await page.addInitScript(() => {
  // No sound: each spoken line "lasts" 1.2 s and is recorded; media never plays.
  window.__said = [];
  const synth = { speaking: false, pending: false, paused: false, getVoices: () => [], cancel() {}, pause() {}, resume() {},
    speak(u) { window.__said.push(u.text); setTimeout(() => { u.onstart?.(new Event("start")); setTimeout(() => u.onend?.(new Event("end")), 1200); }, 50); },
    addEventListener() {}, removeEventListener() {}, onvoiceschanged: null };
  try { Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true }); } catch { /* muted */ }
  HTMLMediaElement.prototype.play = function () { this.muted = true; setTimeout(() => this.dispatchEvent(new Event("ended")), 1200); return Promise.resolve(); };
});
await page.route("**/api/tts**", (r) => r.fulfill({ status: 204, body: "" }));
await page.route("**/api/v1/tts**", (r) => r.fulfill({ status: 204, body: "" }));
let n = 20, last = "";
const sheetText = async () => (await page.locator("body").innerText().catch(() => "")).replace(/\n+/g, " | ").replace(/^.*?(?=Downtown|Elevator|Escalator)/, "");
const shot = async (name) => { const f = `${out}/${String(++n).padStart(2, "0")}-${name}.png`; await page.screenshot({ path: f, timeout: 150000 }); console.log("SHOT", f.split("/").pop(), "||", (await sheetText()).slice(0, 360)); };
async function watch(tag, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const t = await sheetText(); if (t !== last) { last = t; await shot(tag); } await page.waitForTimeout(700); }
}
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded" });
await page.locator("canvas.maplibregl-canvas").first().waitFor({ timeout: 120000 });
async function line(name) {
  await page.getByRole("button", { name: "My train" }).click({ timeout: 60000 });
  await page.getByRole("button", { name }).first().click({ timeout: 60000 });
  const panel = page.getByTestId("line-panel"); await panel.waitFor({ timeout: 60000 });
  return panel;
}
const back = async () => { await page.getByRole("button", { name: /^Back|Back to/ }).first().click().catch(() => {}); await page.waitForTimeout(1500); last = ""; };

let panel;
// 2. The 42 St elevator on the A: street words, then step-free.
panel = await line(/^8 Avenue Express/);
const lift = panel.getByRole("button", { name: /Elevator out at 42/ }).first();
if (await lift.count()) {
  await lift.click();
  await watch("lift-q", 12000);
  await page.getByRole("button", { name: "I need step-free", exact: true }).first().click().catch(() => console.log("NO step-free"));
  await page.waitForTimeout(2500);
  await shot("lift-after-tap");
  console.log("TRIP PREVIEW", await page.getByRole("region", { name: "Trip preview" }).count());
  await watch("lift-sf", 30000);
} else console.log("MISSING 42 St lift");
console.log("SAID", JSON.stringify(await page.evaluate(() => window.__said)));
await browser.close();
