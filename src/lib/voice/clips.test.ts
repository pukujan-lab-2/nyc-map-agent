import { afterEach, describe, expect, it, vi } from "vitest";
import { prefetchClips } from "./clips";

/** The sounds for a walk's steps, fetched before the steps that need them (owner, 2026-12-03). */
describe("prefetchClips", () => {
  const A = "a".repeat(64);
  const B = "b".repeat(64);
  afterEach(() => vi.unstubAllGlobals());

  it("asks for each step's sound once, and never for a step that has none", () => {
    const f = vi.fn(() => Promise.resolve(new Response("", { status: 200 })));
    vi.stubGlobal("fetch", f);
    prefetchClips([A, B, A, null]);
    expect(f.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual([`/api/tts/clip/${A}`, `/api/tts/clip/${B}`]);
  });

  it("says nothing when a clip cannot be fetched", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("offline"))));
    expect(() => prefetchClips([A])).not.toThrow();
    await Promise.resolve();
  });
});
