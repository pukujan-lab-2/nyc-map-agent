/**
 * Validates docs/qa/epistemic-graph/graph.json and renders human-readable
 * VISION_PROMPTS.md and COVERAGE_REPORT.md docs from it.
 *
 * Run: npx tsx scripts/qa/render-epistemic-docs.ts
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export type EpistemicStatus = "verified_all" | "verified_sample" | "partially_verified" | "unverified";
export type GraphNode = {
  id: string;
  kind: "expectation" | "failure_mode" | "prompt" | "check";
  area: string;
  title: string;
  summary: string;
  epistemicStatus: EpistemicStatus;
  sourceRef: string;
  evidence?: string;
  modality?: "vision" | "simulation" | "agent";
  promptText?: string;
  passCriteria?: string[];
  failSignals?: string[];
  captureMoments?: string[];
};
export type GraphEdge = {
  from: string;
  to: string;
  relation: "evidenced_by" | "checked_by" | "catches" | "depends_on";
};
export type EpistemicGraph = {
  version: string;
  updatedAt: string;
  areas: string[];
  nodes: GraphNode[];
  edges: GraphEdge[];
};

export type StressSummary = {
  generatedAt: string;
  seed: number;
  totalTrips: number;
  passed: number;
  failed: number;
  passRatePct: number;
  stationsCovered: number;
  categories: Record<string, { total: number; passed: number; failed: number; avgDistM: number; maxDistM: number; sampleFailures: string[] }>;
  notes?: string[];
};

export function validateGraph(graph: EpistemicGraph): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const areas = new Set(graph.areas);
  for (const n of graph.nodes) {
    if (ids.has(n.id)) errors.push(`duplicate node id: ${n.id}`);
    ids.add(n.id);
    if (!areas.has(n.area)) errors.push(`unknown area on ${n.id}: ${n.area}`);
    if (n.sourceRef.includes("/Users/") || n.sourceRef.includes("/home/")) {
      errors.push(`private absolute path in sourceRef of ${n.id}`);
    }
    if (n.kind === "prompt") {
      if (!n.modality || !n.promptText) errors.push(`prompt ${n.id} missing modality or promptText`);
      if (!n.passCriteria?.length) errors.push(`prompt ${n.id} missing passCriteria`);
      if (!n.failSignals?.length) errors.push(`prompt ${n.id} missing failSignals`);
    }
  }
  for (const e of graph.edges) {
    if (!ids.has(e.from)) errors.push(`edge from unknown node: ${e.from}`);
    if (!ids.has(e.to)) errors.push(`edge to unknown node: ${e.to}`);
  }
  return errors;
}

const STATUS_LABEL: Record<EpistemicStatus, string> = {
  verified_all: "Verified (all)",
  verified_sample: "Verified (sample)",
  partially_verified: "Partially verified",
  unverified: "Unverified",
};

export function renderVisionPrompts(graph: EpistemicGraph): string {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const lines: string[] = [
    "# Saved Vision, Simulation, and Agent QA Prompts",
    "",
    "*Generated from `docs/qa/epistemic-graph/graph.json` by `scripts/qa/render-epistemic-docs.ts`. Do not edit by hand.*",
    "",
    "Every prompt below was mined from real owner reviews, past bug fixes, and automated verification gaps across NYC Map Agent.",
    "",
  ];
  for (const area of graph.areas) {
    const prompts = graph.nodes.filter((n) => n.kind === "prompt" && n.area === area);
    if (!prompts.length) continue;
    lines.push(`## ${area}`, "");
    for (const p of prompts) {
      const catches = graph.edges
        .filter((e) => e.from === p.id && e.relation === "catches")
        .map((e) => nodeById.get(e.to)?.title)
        .filter(Boolean);
      lines.push(`### ${p.title}`);
      lines.push(`- **ID:** \`${p.id}\` | **Modality:** ${p.modality} | **Status:** ${STATUS_LABEL[p.epistemicStatus]}`);
      if (p.captureMoments?.length) lines.push(`- **Capture moments:** ${p.captureMoments.join(", ")}`);
      if (catches.length) lines.push(`- **Catches:** ${catches.join("; ")}`);
      lines.push(`- **Source:** ${p.sourceRef}`);
      lines.push("", "> " + (p.promptText ?? ""), "");
      lines.push("Pass criteria:");
      for (const c of p.passCriteria ?? []) lines.push(`- ${c}`);
      lines.push("", "Fail signals:");
      for (const f of p.failSignals ?? []) lines.push(`- ${f}`);
      lines.push("");
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function renderCoverageReport(graph: EpistemicGraph, stress?: StressSummary | null): string {
  const counts: Record<EpistemicStatus, number> = {
    verified_all: 0,
    verified_sample: 0,
    partially_verified: 0,
    unverified: 0,
  };
  for (const n of graph.nodes) counts[n.epistemicStatus]++;

  const expectations = graph.nodes.filter((n) => n.kind === "expectation");
  const blindSpots = graph.nodes.filter(
    (n) => (n.kind === "expectation" || n.kind === "failure_mode") && (n.epistemicStatus === "unverified" || n.epistemicStatus === "partially_verified"),
  );

  const lines: string[] = [
    "# Epistemic QA Coverage Report",
    "",
    `*Updated ${graph.updatedAt} from \`docs/qa/epistemic-graph/graph.json\` (${graph.nodes.length} nodes, ${graph.edges.length} links).*`,
    "",
    "## Confidence Summary",
    "",
    "| Confidence level | Nodes |",
    "| --- | ---: |",
    `| Verified (all) | ${counts.verified_all} |`,
    `| Verified (sample) | ${counts.verified_sample} |`,
    `| Partially verified | ${counts.partially_verified} |`,
    `| Unverified | ${counts.unverified} |`,
    "",
  ];

  if (stress) {
    lines.push(
      "## Latest 1,200-Trip Stress Simulation",
      "",
      `Run \`${stress.generatedAt}\` (seed \`${stress.seed}\`): **${stress.passed}/${stress.totalTrips} passed (${stress.passRatePct}%)** across **${stress.stationsCovered}** station hubs.`,
      "",
      "| Category | Passed | Total | Avg distance | Max distance |",
      "| --- | ---: | ---: | ---: | ---: |",
    );
    for (const [cat, stats] of Object.entries(stress.categories)) {
      lines.push(`| ${cat} | ${stats.passed} | ${stats.total} | ${stats.avgDistM} m | ${stats.maxDistM} m |`);
    }
    const failures = Object.entries(stress.categories).filter(([, s]) => s.sampleFailures.length > 0);
    if (failures.length) {
      lines.push("", "Sample failures:");
      for (const [cat, s] of failures) {
        for (const msg of s.sampleFailures) lines.push(`- \`${cat}\`: ${msg}`);
      }
    }
    lines.push("");
  }

  lines.push("## Expectations by Area", "", "| Area | Expectation | Confidence | Evidence |", "| --- | --- | --- | --- |");
  for (const e of expectations) {
    lines.push(`| ${e.area} | ${e.title} | ${STATUS_LABEL[e.epistemicStatus]} | ${e.evidence ?? e.sourceRef} |`);
  }

  lines.push("", "## Open Blind Spots (Partially Verified or Unverified)", "");
  if (!blindSpots.length) {
    lines.push("None.");
  } else {
    for (const b of blindSpots) {
      lines.push(`- **${b.area}** — ${b.title} (${STATUS_LABEL[b.epistemicStatus]}): ${b.summary}`);
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = resolve("docs/qa/epistemic-graph");
  const graph = JSON.parse(readFileSync(resolve(dir, "graph.json"), "utf8")) as EpistemicGraph;
  const errors = validateGraph(graph);
  if (errors.length) {
    console.error("Epistemic graph validation failed:\n" + errors.map((e) => `  - ${e}`).join("\n"));
    process.exit(1);
  }
  const stressPath = resolve(dir, "last-stress-summary.json");
  const stress = existsSync(stressPath) ? (JSON.parse(readFileSync(stressPath, "utf8")) as StressSummary) : null;
  writeFileSync(resolve(dir, "VISION_PROMPTS.md"), renderVisionPrompts(graph));
  writeFileSync(resolve(dir, "COVERAGE_REPORT.md"), renderCoverageReport(graph, stress));
  console.log(`Rendered VISION_PROMPTS.md and COVERAGE_REPORT.md (${graph.nodes.length} nodes, ${graph.edges.length} edges).`);
}
