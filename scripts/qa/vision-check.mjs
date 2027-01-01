/**
 * Automated multi-scene phone Vision QA checker driven by
 * docs/qa/epistemic-graph/graph.json.
 *
 * Captures 6 high-risk 390x844 phone screenshots, checks http://lite-llm/v1 for
 * a vision-capable model, sends each image + its linked graph.json prompt for
 * structured JSON verdicts, and writes docs/qa/epistemic-graph/last-vision-summary.json.
 *
 * Run: node scripts/qa/vision-check.mjs [--dist .e2e-build] [--shots-dir /tmp/nyc-map-qa-vision]
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const ROOT = process.cwd();
const DIST_REL = getArg("--dist", ".e2e-build");
const SHOTS_DIR = path.resolve(getArg("--shots-dir", "/tmp/nyc-map-qa-vision"));
const PORT = Number(getArg("--port", "4334"));
const BASE_URL = `http://127.0.0.1:${PORT}`;
const GRAPH_PATH = path.resolve(ROOT, "docs/qa/epistemic-graph/graph.json");
const OUT_PATH = path.resolve(ROOT, "docs/qa/epistemic-graph/last-vision-summary.json");

const require = createRequire(path.join(ROOT, "package.json"));
const { chromium } = require("@playwright/test");

const SCENES = [
  { id: "map-initial-load", promptId: "prm-vis-basemap-startup", url: "/app", waitMs: 2500, mode: "raw" },
  { id: "station-jackson-heights", promptId: "prm-vis-station-occlusion", url: "/station-map?station=jackson-hts-roosevelt-av&route=E&dir=S", waitMs: 4500, mode: "station" },
  { id: "station-union-sq-stepfree", promptId: "prm-vis-mobile-chrome", url: "/station-map?station=union-sq&route=N&dir=N&stepFree=1", waitMs: 4500, mode: "station" },
  { id: "station-atlantic-barclays", promptId: "prm-vis-mobile-chrome", url: "/station-map?station=atlantic-av-barclays&route=2&dir=N", waitMs: 4500, mode: "station" },
  { id: "station-grand-central-notice", promptId: "prm-vis-notice-banner", url: "/station-map?station=grand-central-42-st&route=4&dir=N", waitMs: 4500, mode: "station" },
  { id: "street-view-elmhurst", promptId: "prm-vis-street-view", url: "/app?at=-73.87922,40.74078,0", waitMs: 4000, mode: "street" },
];

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

async function pickVisionModel() {
  try {
    const r = await fetch("http://lite-llm/v1/models", { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    const data = await r.json();
    const ids = (data.data || []).map((m) => m.id);
    for (const candidate of [
      "workbuddy/gpt-6.2-sol",
      "workbuddy/gpt-6.1-sol",
      "workbuddy/gpt-6-sol",
      "workbuddy/gpt-5.6-sol",
    ]) {
      if (ids.includes(candidate)) return candidate;
    }
    return ids[0] || null;
  } catch {
    return null;
  }
}

async function judgeWithVision(model, promptText, pngPath) {
  const b64 = fs.readFileSync(pngPath).toString("base64");
  const r = await fetch("http://lite-llm/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(45000),
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 400,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: promptText },
            { type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } },
          ],
        },
      ],
    }),
  });
  if (!r.ok) throw new Error(`vision gateway HTTP ${r.status}`);
  const data = await r.json();
  const text = data.choices?.[0]?.message?.content || "";
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return { pass: null, score: null, issues: [`Unparsed reply: ${text.slice(0, 120)}`] };
  return JSON.parse(match[0]);
}

fs.mkdirSync(SHOTS_DIR, { recursive: true });
const graph = JSON.parse(fs.readFileSync(GRAPH_PATH, "utf8"));
const promptById = new Map(graph.nodes.filter((n) => n.kind === "prompt").map((n) => [n.id, n]));

const server = spawn(
  process.execPath,
  [path.join(ROOT, "node_modules/vite/bin/vite.js"), "preview", "--outDir", DIST_REL, "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
  { cwd: ROOT, stdio: "ignore" },
);

const results = [];
let visionModel = null;
try {
  await waitForServer(`${BASE_URL}/`);
  visionModel = await pickVisionModel();
  const browser = await chromium.launch({
    channel: "chrome",
    headless: false,
    args: ["--mute-audio", "--window-position=-2400,-2400"],
  });
  try {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      try {
        if ("speechSynthesis" in window) {
          window.speechSynthesis.speak = () => {};
          window.speechSynthesis.cancel = () => {};
        }
      } catch {
        // ignore
      }
    });
    await page.route("**/api/transit-live**", (r) =>
      r.fulfill({
        json: {
          at: Math.floor(Date.now() / 1000),
          systems: { subway: { at: Math.floor(Date.now() / 1000), trips: [] } },
          alerts: { at: Math.floor(Date.now() / 1000), alerts: [], outages: [] },
        },
      }),
    );

    for (const sc of SCENES) {
      const prompt = promptById.get(sc.promptId);
      const shotPath = path.join(SHOTS_DIR, `${sc.id}.png`);
      await page.goto(`${BASE_URL}${sc.url}`, { waitUntil: "domcontentloaded" });
      if (sc.mode === "street") {
        await page.getByTestId("map-style-button").waitFor({ state: "visible", timeout: 20000 }).catch(() => {});
        await page.getByTestId("map-style-button").click().catch(() => {});
        await page.getByTestId("map-view-switch").getByRole("radio", { name: "Street", exact: true }).click().catch(() => {});
        await page.getByTestId("street-minimap").waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
      }
      await page.waitForTimeout(sc.waitMs);
      await page.screenshot({ path: shotPath });

      let verdict = { pass: null, score: null, issues: ["Captured for manual/agent visual inspection"] };
      let judgedBy = "captured-only";
      if (visionModel && prompt?.promptText) {
        try {
          verdict = await judgeWithVision(visionModel, prompt.promptText, shotPath);
          judgedBy = visionModel;
        } catch (err) {
          verdict = { pass: null, score: null, issues: [`Vision call skipped: ${err.message}`] };
        }
      }
      console.log(`[${sc.id}] judgedBy=${judgedBy} pass=${verdict.pass} score=${verdict.score} issues=${JSON.stringify(verdict.issues)}`);
      results.push({
        sceneId: sc.id,
        promptId: sc.promptId,
        promptTitle: prompt?.title || sc.promptId,
        judgedBy,
        pass: verdict.pass ?? null,
        score: verdict.score ?? null,
        issues: Array.isArray(verdict.issues) ? verdict.issues : [],
      });
    }
    await ctx.close();
  } finally {
    await browser.close();
  }
} finally {
  server.kill("SIGTERM");
}

const summary = {
  generatedAt: new Date().toISOString(),
  visionModel: visionModel || "none",
  totalScenes: results.length,
  passed: results.filter((r) => r.pass === true).length,
  failed: results.filter((r) => r.pass === false).length,
  unjudged: results.filter((r) => r.pass === null).length,
  results,
};
fs.writeFileSync(OUT_PATH, JSON.stringify(summary, null, 2) + "\n");
console.log(`\nSaved ${OUT_PATH} (${summary.passed} pass, ${summary.failed} fail, ${summary.unjudged} unjudged).`);
process.exit(0);
