import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { renderCoverageReport, renderVisionPrompts, validateGraph, type EpistemicGraph } from "./render-epistemic-docs";
import { runStressTrips } from "./stress-trips";

describe("epistemic QA knowledge graph", () => {
  const dir = resolve("docs/qa/epistemic-graph");
  const graph = JSON.parse(readFileSync(resolve(dir, "graph.json"), "utf8")) as EpistemicGraph;

  it("has valid schema, unique IDs, valid edges, and complete prompt specs", () => {
    expect(validateGraph(graph)).toEqual([]);
    expect(graph.nodes.filter((n) => n.kind === "expectation").length).toBeGreaterThanOrEqual(20);
    expect(graph.nodes.filter((n) => n.kind === "failure_mode").length).toBeGreaterThanOrEqual(20);
    expect(graph.nodes.filter((n) => n.kind === "prompt").length).toBeGreaterThanOrEqual(12);
  });

  it("keeps rendered VISION_PROMPTS.md in sync with graph.json", () => {
    const onDisk = readFileSync(resolve(dir, "VISION_PROMPTS.md"), "utf8");
    expect(onDisk).toBe(renderVisionPrompts(graph));
    const cov = renderCoverageReport(graph, null);
    expect(cov).toContain("Open Blind Spots");
  });

  it("runs a fast deterministic 100-trip smoke slice across real NYC station schematics", () => {
    const summary = runStressTrips({ seed: 42, count: 100 });
    expect(summary.totalTrips).toBe(100);
    expect(summary.stationsCovered).toBeGreaterThan(50);
    expect(summary.passRatePct).toBeGreaterThanOrEqual(85);
  });
});
