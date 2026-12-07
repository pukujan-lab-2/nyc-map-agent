import { describe, expect, it, vi } from "vitest";
import type { AiNoticeWalk } from "../../../src/features/transit/aiNoticeWalk";
import { NoticeWalkStore, walkHash, type WalkQuery } from "./noticeWalkStore";

const SAMPLE: AiNoticeWalk = {
  version: 1,
  summary: "No 5 trains between East 180 Street and Bowling Green.",
  overview: [{ text: "No 5 trains run south of East 180 Street.", stations: ["213", "420"], lines: ["5"] }],
  choices: [{
    key: "420",
    label: "Bowling Green",
    steps: [{ text: "Take the 4 train at Bowling Green instead.", stations: ["420"], lines: ["4"] }],
  }],
};

describe("NoticeWalkStore", () => {
  it("computes deterministic content hashes keyed on prompt version and reads back cached rows", async () => {
    const h1 = walkHash("a1", "5", "text", 1);
    const h2 = walkHash("a1", "5", "text", 2);
    expect(h1).not.toBe(h2);

    const dbFn = vi.fn((sql: string) => Promise.resolve(sql.includes("SELECT")
      ? {
          rows: [{
            hash: h1,
            notice_id: "a1",
            route: "5",
            prompt_version: 1,
            model: "openrouter:test",
            walk_json: SAMPLE,
          }],
        }
      : { rows: [] }));
    const store = new NoticeWalkStore(dbFn as unknown as WalkQuery);
    const got = await store.get(h1);
    expect(got?.walk).toEqual(SAMPLE);
    // Second call uses in-memory cache without another SELECT.
    await store.get(h1);
    expect(dbFn.mock.calls.filter((c) => String(c[0]).includes("SELECT")).length).toBe(1);
  });

  it("backs off cleanly and keeps serving memory cache if Octo DB fails", async () => {
    let now = 1_000;
    const db2Fn = vi.fn().mockRejectedValue(new Error("relation core.notice_walks does not exist"));
    const store = new NoticeWalkStore(db2Fn as unknown as WalkQuery, () => now);
    const h = walkHash("a2", "7", "skip", 1);
    await store.set({ hash: h, noticeId: "a2", route: "7", promptVersion: 1, model: "test", walk: SAMPLE });
    expect(store.peek(h)?.walk).toEqual(SAMPLE);
    // Immediate retry is suppressed by backoff.
    now += 1_000;
    expect(await store.get("missing")).toBeNull();
    expect(db2Fn.mock.calls.length).toBe(1);
  });
});
