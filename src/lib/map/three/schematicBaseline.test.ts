import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { runAudit } from "../../../../scripts/audit-schematics";

describe("3D station schematic baseline (all 457 hubs)", () => {
  it("keeps every station routable, named, and mapped with MTA elevator IDs", () => {
    const report = runAudit(resolve(process.cwd()));
    expect(report.total).toBeGreaterThanOrEqual(457);
    if (report.failed.length) {
      const sample = report.failed
        .slice(0, 10)
        .map((s) => `${s.id}: ${s.errors.slice(0, 2).join(", ")}`)
        .join("\n");
      throw new Error(`${report.failed.length}/${report.total} stations failed baseline:\n${sample}`);
    }
    expect(report.passed).toBe(report.total);
  }, 30_000);
});
