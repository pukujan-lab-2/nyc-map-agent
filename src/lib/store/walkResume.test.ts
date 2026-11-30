import { beforeEach, describe, expect, it } from "vitest";
import { clearWalk, loadView, loadWalk, RESUME_MS, saveLastGood, saveView, saveWalk } from "./walkResume";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "window", {
  value: { sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } },
  configurable: true,
});
// Jollibee, 1500 Broadway, the owner's walk on 2026-11-29.
const target = { id: "shared:jollibee|1500 broadway street, times sq", name: "Jollibee", lon: -73.98588, lat: 40.75689, business: true };

describe("a walk kept for a reload", () => {
  beforeEach(() => store.clear());
  it("comes back with its target and the last believed spot", () => {
    const now = Date.now();
    saveWalk({ target, startedAt: now });
    saveLastGood({ lon: target.lon, lat: target.lat }, { lon: -73.9864, lat: 40.7567, accuracy: 8, at: now });
    expect(loadWalk(now + 5_000)).toMatchObject({ target: { name: "Jollibee" }, lastGood: { accuracy: 8 } });
  });
  it("does not keep a spot for another walk's end", () => {
    const now = Date.now();
    saveWalk({ target, startedAt: now });
    saveLastGood({ lon: -73.99, lat: 40.75 }, { lon: -73.9864, lat: 40.7567, accuracy: 8, at: now });
    expect(loadWalk(now + 5_000)?.lastGood).toBeUndefined();
  });
  it("forgets an old walk, and a cleared one", () => {
    saveWalk({ target, startedAt: 1_000 });
    expect(loadWalk(1_000 + RESUME_MS + 1)).toBeNull();
    saveWalk({ target, startedAt: 1_000 });
    clearWalk();
    expect(loadWalk(2_000)).toBeNull();
  });
  it("keeps where the map was looking", () => {
    saveView({ lon: -73.9864, lat: 40.7567, zoom: 16, bearing: 30 });
    expect(loadView()).toEqual({ lon: -73.9864, lat: 40.7567, zoom: 16, bearing: 30 });
  });
});
