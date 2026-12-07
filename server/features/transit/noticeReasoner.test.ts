import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { forgetReasonerCooldowns, reasonNoticeWalk } from "./noticeReasoner";
import type { NoticeSubgraph } from "./noticeSubgraph";
import { NoticeWalkStore } from "./noticeWalkStore";

const GRAPH: NoticeSubgraph = {
  kind: "alert",
  id: "lmm:planned_work:5-4",
  route: "5",
  headline: "No 5 trains between E 180 St and Bowling Green",
  rawText: "No 5 trains between E 180 St and Bowling Green.",
  affected: [{ id: "420", name: "Bowling Green", lines: ["4", "5"], otherLines: ["4"], hasElevator: true }],
  nearbyOpen: [{ id: "213", name: "E 180 St", lines: ["2", "5"], otherLines: ["2"], hasElevator: true }],
  nearbyAccessible: [],
  validStationIds: new Set(["420", "213"]),
  validLines: new Set(["2", "4", "5"]),
};

const VALID_JSON = JSON.stringify({
  version: 1,
  summary: "No 5 trains between East 180 Street and Bowling Green.",
  overview: [{ text: "No 5 trains run south of East 180 Street. Take the 4 train instead.", stations: ["213", "420"], lines: ["4", "5"] }],
  choices: [{ key: "420", label: "Bowling Green", steps: [{ text: "Take the 4 train at Bowling Green.", stations: ["420"], lines: ["4"] }] }],
});

const BAD_JSON = JSON.stringify({
  version: 1,
  summary: "Elevator EL786 out at NE corner.",
  overview: [{ text: "Elevator EL786 out.", stations: ["NOPE"], lines: ["5"] }],
  choices: [],
});

const reply = (text: string) => ({
  content: [{ type: "text", text }],
  finishReason: { unified: "stop", raw: "stop" },
  usage: { inputTokens: { total: 10 }, outputTokens: { total: 20 } },
  warnings: [],
});

describe("noticeReasoner", () => {
  beforeEach(() => forgetReasonerCooldowns());

  it("caches validated model output in NoticeWalkStore so repeat lookups skip the LLM", async () => {
    const doGenerate = vi.fn(() => Promise.resolve(reply(`\`\`\`json\n${VALID_JSON}\n\`\`\``)) as never);
    const store = new NoticeWalkStore(null);
    const deps = { model: () => new MockLanguageModelV4({ doGenerate }) as never, hasModel: () => true };

    const r1 = await reasonNoticeWalk(GRAPH, deps, store);
    expect(r1.source).toBe("model");
    expect(r1.walk?.summary).toContain("Bowling Green");
    expect(doGenerate).toHaveBeenCalledTimes(1);

    const r2 = await reasonNoticeWalk(GRAPH, deps, store);
    expect(r2.source).toBe("cache");
    expect(doGenerate).toHaveBeenCalledTimes(1);
  });

  it("repairs invalid station IDs / forbidden text in one retry turn", async () => {
    let calls = 0;
    const doGenerate = vi.fn(() => Promise.resolve(reply(calls++ === 0 ? BAD_JSON : VALID_JSON)) as never);
    const store = new NoticeWalkStore(null);
    const deps = { model: () => new MockLanguageModelV4({ doGenerate }) as never, hasModel: () => true };

    const r = await reasonNoticeWalk(GRAPH, deps, store);
    expect(r.source).toBe("model");
    expect(doGenerate).toHaveBeenCalledTimes(2);
  });

  it("falls back cleanly without calling a model when hasModel() is false, or after 2 invalid replies", async () => {
    const doGenerate = vi.fn(() => Promise.resolve(reply(BAD_JSON)) as never);
    const store = new NoticeWalkStore(null);

    const disabled = await reasonNoticeWalk(GRAPH, { model: () => new MockLanguageModelV4({ doGenerate }) as never, hasModel: () => false }, store);
    expect(disabled).toEqual({ source: "disabled", walk: null, errors: [] });
    expect(doGenerate).toHaveBeenCalledTimes(0);

    const fail = await reasonNoticeWalk(GRAPH, { model: () => new MockLanguageModelV4({ doGenerate }) as never, hasModel: () => true }, store, { now: 1_000 });
    expect(fail.source).toBe("fallback");
    expect(fail.walk).toBeNull();
    expect(doGenerate).toHaveBeenCalledTimes(2);

    // Cooldown skips subsequent retry.
    const cool = await reasonNoticeWalk(GRAPH, { model: () => new MockLanguageModelV4({ doGenerate }) as never, hasModel: () => true }, store, { now: 2_000 });
    expect(cool.source).toBe("cooldown");
    expect(doGenerate).toHaveBeenCalledTimes(2);
  });
});
