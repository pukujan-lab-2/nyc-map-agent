import { describe, expect, it } from "vitest";
import { blendStops, liveWeight, lookupFrom, type SegmentLookup } from "./history";

const stops = [{ id: "A", arr: 100 }, { id: "B", arr: 200 }, { id: "C", arr: 1300 }];

describe("historical segment blend", () => {
  it("falls back to live/schedule times when there is no history", () => {
    expect(blendStops(stops, 0, "G", 0)).toBe(stops);
    expect(blendStops(stops, 0, "G", 0, () => undefined).map((s) => s.arr)).toEqual([100, 200, 1300]);
  });
  it("keeps the next stop's live ETA and pulls far legs toward the median", () => {
    const hist = lookupFrom(new Map([["G", [{ dir: 0, from: "B", to: "C", kind: "travel" as const, n: 20, median: 150, p80: 180 }]]]));
    const out = blendStops(stops, 100, "G", 0, hist);
    expect(out[0].arr).toBe(100);
    expect(out[1].arr).toBe(200);
    const w = liveWeight(100);
    expect(out[2].arr).toBeCloseTo(200 + w * 1100 + (1 - w) * 150, 6);
    expect(out[2].arr).toBeLessThan(1300);
  });
  it("trusts live more for near legs", () => {
    expect(liveWeight(0)).toBeGreaterThan(liveWeight(1200));
  });

  it("applies promoted weight and clamped per-leg delta cleanly while keeping stop 0 locked", () => {
    const hist = lookupFrom(new Map([["G", [{ dir: 0, from: "B", to: "C", kind: "travel" as const, n: 20, median: 150, p80: 170, weight: 0.5, delta: 25 }]]]));
    const out = blendStops(stops, 100, "G", 0, hist);
    expect(out[0].arr).toBe(100);
    expect(out[1].arr).toBe(200);
    const w = (liveWeight(100) + 0.5) / 2;
    expect(out[2].arr).toBeCloseTo(200 + w * 1100 + (1 - w) * 150 + 15, 6);
  });

  it("applies delta once per trip on leg 1 without stacking onto downstream legs", () => {
    const multi = [{ id: "S0", arr: 100 }, { id: "S1", arr: 200 }, { id: "S2", arr: 320 }, { id: "S3", arr: 450 }, { id: "S4", arr: 600 }];
    const rows = [
      { dir: 0, from: "S1", to: "S2", kind: "travel" as const, n: 30, median: 110, p80: 130, weight: 0.7, delta: -40 },
      { dir: 0, from: "S2", to: "S3", kind: "travel" as const, n: 30, median: 120, p80: 140, weight: 0.7, delta: 35 },
      { dir: 0, from: "S3", to: "S4", kind: "travel" as const, n: 30, median: 140, p80: 170, weight: 0.7, delta: -10 },
    ];
    const out = blendStops(multi, 100, "A", 0, lookupFrom(new Map([["A", rows]])));
    for (let i = 1; i < out.length; i++) expect(out[i].arr).toBeGreaterThanOrEqual(out[i - 1].arr + 5);
    const w1 = (liveWeight(100) + 0.7) / 2;
    const leg1Arr = 200 + w1 * 120 + (1 - w1) * 110 - 15;
    expect(out[2].arr).toBeCloseTo(leg1Arr, 6);
    const w2 = (liveWeight(220) + 0.7) / 2;
    expect(out[3].arr).toBeCloseTo(leg1Arr + w2 * 130 + (1 - w2) * 120, 6);
  });

  it("metamorphic: constant arrival time shift preserves relative inter-stop duration and monotonicity", () => {
    const baseHist = lookupFrom(new Map([["G", [{ dir: 0, from: "B", to: "C", kind: "travel" as const, n: 25, median: 180, p80: 210, weight: 0.65, delta: 10 }]]]));
    const shifted = stops.map((s) => ({ ...s, arr: s.arr + 500 }));
    const a = blendStops(stops, 100, "G", 0, baseHist);
    const b = blendStops(shifted, 600, "G", 0, baseHist);
    expect(b[2].arr - b[1].arr).toBeCloseTo(a[2].arr - a[1].arr, 6);
    expect(a[2].arr).toBeGreaterThanOrEqual(a[1].arr);
    const plain: SegmentLookup = () => 180;
    expect(blendStops(stops, 100, "G", 0, plain)[2].arr).toBeLessThan(1300);
  });
});
