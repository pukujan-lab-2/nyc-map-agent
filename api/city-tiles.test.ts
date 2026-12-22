import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./_lib/octo", () => ({
  octoQuery: vi.fn(),
}));

import { octoQuery } from "./_lib/octo";
import { pmtilesProxy } from "./city-tiles";

describe("city-tiles proxy resilience", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.mocked(octoQuery).mockReset();
  });

  it("retries a transient slice failure once and keeps serving the stale manifest when Octo times out", async () => {
    const body = new Uint8Array([1, 2, 3, 4]);
    vi.mocked(octoQuery).mockResolvedValueOnce({
      columns: [],
      rowCount: 1,
      truncated: false,
      rows: [{ total_bytes: "4", etag: "v1", parts: [{ url: "https://r2.example/part0", bytes: 4 }] }],
    });
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("transient blip"))
      .mockResolvedValueOnce(new Response(body, { status: 206 }));

    const proxy = pmtilesProxy("test-stale-cache.pmtiles");
    const r1 = await proxy(new Request("https://app.example/api/city-tiles", { headers: { range: "bytes=0-3" } }));
    expect(r1.status).toBe(206);
    expect(new Uint8Array(await r1.arrayBuffer())).toEqual(body);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Advance past the 1-hour manifest TTL so a refresh is attempted, then fail Octo.
    const realNow = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(realNow + 61 * 60 * 1000);
    vi.mocked(octoQuery).mockRejectedValueOnce(new Error("connect timeout"));
    fetchMock.mockResolvedValueOnce(new Response(body, { status: 206 }));

    const r2 = await proxy(new Request("https://app.example/api/city-tiles", { headers: { range: "bytes=0-3" } }));
    expect(r2.status).toBe(206);
    expect(new Uint8Array(await r2.arrayBuffer())).toEqual(body);
  });
});
