import { afterEach, describe, expect, it, vi } from "vitest";
import { prefetchClips, stepClips } from "./clips";

describe("clips", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("computes keys only for languages the server builds clips for", async () => {
    const info = { voice: "multilingual:kokoro-1", langs: ["en"] };
    const en = await stepClips(["Take the 7 train."], "en", info);
    expect(en[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(await stepClips(["Toma el tren 7."], "es", info)).toEqual([null]);
  });

  it("prefetches each non-null clip key once", () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      seen.push(url);
      return Promise.resolve(new Response("", { status: 200 }));
    });
    const k1 = "a".repeat(64);
    const k2 = "b".repeat(64);
    prefetchClips([k1, null, k1, k2]);
    expect(seen).toEqual([`/api/tts/clip/${k1}`, `/api/tts/clip/${k2}`]);
  });
});
