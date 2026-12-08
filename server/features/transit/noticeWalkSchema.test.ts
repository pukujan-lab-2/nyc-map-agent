import { describe, expect, it } from "vitest";
import type { NoticeSubgraph } from "./noticeSubgraph";
import { extractJsonObject, verifyAiNoticeWalk } from "./noticeWalkSchema";

const GRAPH: NoticeSubgraph = {
  kind: "alert",
  id: "lmm:planned_work:5-4",
  route: "5",
  headline: "No 5 trains between E 180 St and Bowling Green",
  rawText: "No 5 trains...",
  affected: [{ id: "420", name: "Bowling Green", lines: ["4", "5"], otherLines: ["4"], hasElevator: true }],
  nearbyOpen: [{ id: "213", name: "E 180 St", lines: ["2", "5"], otherLines: ["2"], hasElevator: true }],
  nearbyAccessible: [],
  validStationIds: new Set(["420", "213", "419"]),
  validLines: new Set(["2", "4", "5"]),
};

const VALID = {
  version: 1,
  summary: "No 5 trains between East 180 Street and Bowling Green.",
  overview: [{
    text: "No 5 trains run between East 180 Street and Bowling Green. Take the 4 train instead in Manhattan.",
    stations: ["420", "213"],
    lines: ["4", "5"],
  }],
  choices: [{
    key: "420",
    label: "Bowling Green",
    steps: [{
      text: "Going to or from Bowling Green: no 5 trains stop there, so take the 4 train instead.",
      stations: ["420"],
      lines: ["4"],
    }],
  }],
};

describe("noticeWalkSchema", () => {
  it("extracts fenced JSON from OpenRouter-style markdown responses and validates cleanly", () => {
    const fenced = `Here is the structured walkthrough:\n\`\`\`json\n${JSON.stringify(VALID, null, 2)}\n\`\`\`\nDone.`;
    expect(extractJsonObject(fenced)).toBeTruthy();
    const res = verifyAiNoticeWalk(fenced, GRAPH);
    expect(res.ok).toBe(true);
  });

  it("rejects unknown station IDs, raw equipment codes, unexpanded corners, and duplicate steps", () => {
    const bad = {
      ...VALID,
      overview: [
        { text: "Elevator EL786 at the NE corner is out.", stations: ["FAKE999"], lines: ["5"] },
        { text: "Elevator EL786 at the NE corner is out.", stations: ["FAKE999"], lines: ["5"] },
      ],
    };
    const res = verifyAiNoticeWalk(JSON.stringify(bad), GRAPH);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      const msg = res.errors.join("\n");
      expect(msg).toContain("EL123");
      expect(msg).toContain("corner abbreviation");
      expect(msg).toContain("unknown station id");
      expect(msg).toContain("duplicates the previous step");
    }
  });

  it("rejects garbled bus phrasing and broken (Note. parentheticals", () => {
    const bad = {
      ...VALID,
      choices: [{
        key: "bad",
        label: "Bad",
        steps: [{
          text: "Take the Q70 or a bus or Q53 to Jay St (Note.",
          stations: ["420"],
        }],
      }],
    };
    const res = verifyAiNoticeWalk(JSON.stringify(bad), GRAPH);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.join("\n")).toContain("or a bus or");
      expect(res.errors.join("\n")).toContain("unbalanced parentheses");
    }
  });
});
