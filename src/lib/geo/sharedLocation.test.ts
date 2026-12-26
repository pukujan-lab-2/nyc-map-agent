import { afterEach, describe, expect, it, vi } from "vitest";
import { resetLocationForTests, sharedCoords, startSharing, stopSharing, useSharedLocation, watchPermissionGrant } from "./sharedLocation";

type Ok = (p: { coords: { longitude: number; latitude: number } }) => void;
type Fail = (e?: { code: number }) => void;

function fakeGeo() {
  let ok: Ok = () => {};
  let fail: Fail = () => {};
  const g = {
    watchPosition: vi.fn((a: Ok, b: Fail) => { ok = a; fail = b; return 7; }),
    clearWatch: vi.fn(),
  };
  return { g, ok: (lon: number, lat: number) => ok({ coords: { longitude: lon, latitude: lat } }), fail: (code?: number) => fail(code === undefined ? undefined : { code }) };
}

describe("shared location", () => {
  afterEach(() => resetLocationForTests());

  it("asks nothing until started, then shares the exact position", async () => {
    const f = fakeGeo();
    expect(f.g.watchPosition).not.toHaveBeenCalled();
    expect(sharedCoords()).toBeNull();
    const p = startSharing(f.g as unknown as Geolocation);
    f.ok(-73.990312, 40.735901);
    await expect(p).resolves.toEqual({ lon: -73.990312, lat: 40.735901 });
    expect(sharedCoords()).toEqual({ lon: -73.990312, lat: 40.735901 });
  });

  it("stop sharing clears the watch and forgets the position", async () => {
    const f = fakeGeo();
    const p = startSharing(f.g as unknown as Geolocation);
    f.ok(-74, 40.7);
    await p;
    stopSharing(f.g as unknown as Geolocation);
    expect(f.g.clearWatch).toHaveBeenCalledWith(7);
    expect(sharedCoords()).toBeNull();
    f.ok(-74.1, 40.8);
    expect(sharedCoords()).toBeNull();
  });

  it("a refusal leaves nothing shared", async () => {
    const f = fakeGeo();
    const p = startSharing(f.g as unknown as Geolocation);
    f.fail();
    await expect(p).resolves.toBeNull();
    expect(sharedCoords()).toBeNull();
  });

  it("standing still past the watch's timeout keeps the last fix; a refusal later still stops it", async () => {
    const f = fakeGeo();
    const p = startSharing(f.g as unknown as Geolocation);
    f.ok(-74, 40.7);
    await p;
    f.fail(3); // TIMEOUT
    f.fail(2); // POSITION_UNAVAILABLE
    expect(sharedCoords()).toEqual({ lon: -74, lat: 40.7 });
    expect(f.g.clearWatch).not.toHaveBeenCalled();
    f.ok(-74.001, 40.7);
    expect(sharedCoords()).toEqual({ lon: -74.001, lat: 40.7 });
    f.fail(1); // PERMISSION_DENIED
    expect(sharedCoords()).toBeNull();
  });

  it("keeps the watch alive on a first-fix timeout and falls back to lower accuracy (#380)", async () => {
    const callbacks: Array<{ ok: Ok; fail: Fail; opts?: PositionOptions }> = [];
    let nextId = 1;
    const g = {
      watchPosition: vi.fn((a: Ok, b: Fail, opts?: PositionOptions) => {
        callbacks.push({ ok: a, fail: b, opts });
        return nextId++;
      }),
      clearWatch: vi.fn(),
    };
    const p = startSharing(g as unknown as Geolocation);
    expect(callbacks[0].opts?.enableHighAccuracy).toBe(true);
    callbacks[0].fail({ code: 3 }); // high-accuracy TIMEOUT triggers one low-accuracy fallback
    expect(g.clearWatch).toHaveBeenCalledWith(1);
    expect(callbacks[1].opts?.enableHighAccuracy).toBe(false);
    callbacks[1].ok({ coords: { longitude: -73.98, latitude: 40.75 } });
    await expect(p).resolves.toEqual({ lon: -73.98, lat: 40.75 });
    expect(useSharedLocation).toBeDefined();
    expect(sharedCoords()).toEqual({ lon: -73.98, lat: 40.75 });
  });

  it("lets concurrent callers while asking await the first fix", async () => {
    const f = fakeGeo();
    const p1 = startSharing(f.g as unknown as Geolocation);
    const p2 = startSharing(f.g as unknown as Geolocation);
    expect(f.g.watchPosition).toHaveBeenCalledTimes(1);
    f.ok(-73.91, 40.75);
    await expect(Promise.all([p1, p2])).resolves.toEqual([
      { lon: -73.91, lat: 40.75 },
      { lon: -73.91, lat: 40.75 },
    ]);
  });

  it("starts sharing when browser permission transitions to granted and respects manual stop", async () => {
    const f = fakeGeo();
    const changeListeners: Array<() => void> = [];
    const perm = {
      state: "prompt" as PermissionState,
      addEventListener: vi.fn((_ev: string, fn: () => void) => { changeListeners.push(fn); }),
      removeEventListener: vi.fn(),
    };
    const perms = { query: vi.fn(() => Promise.resolve(perm as unknown as PermissionStatus)) };
    const off = watchPermissionGrant({ permissions: perms, geo: f.g as unknown as Geolocation });
    await Promise.resolve();
    expect(f.g.watchPosition).not.toHaveBeenCalled();

    perm.state = "granted";
    changeListeners.forEach((fn) => fn());
    expect(f.g.watchPosition).toHaveBeenCalledTimes(1);
    f.ok(-73.99, 40.73);
    expect(sharedCoords()).toEqual({ lon: -73.99, lat: 40.73 });

    stopSharing(f.g as unknown as Geolocation);
    changeListeners.forEach((fn) => fn());
    expect(f.g.watchPosition).toHaveBeenCalledTimes(1);
    off();
    expect(perm.removeEventListener).toHaveBeenCalled();
  });
});
