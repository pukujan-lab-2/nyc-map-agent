import { afterEach, describe, expect, it, vi } from "vitest";
import { getCameraMode, resetCameraModeForTests, sendCamera } from "./cameraMode";
import { celGhost, celSuppressed, onCelGhost, onCelSuppressed, setCelGhost, setCelSuppressed } from "./celActive";
import { closeStationSchematic, isStationSchematicOpen, openStationSchematic } from "./schematicStore";

afterEach(() => {
  closeStationSchematic();
  resetCameraModeForTests();
  setCelSuppressed(false);
});

describe("schematicStore Street View coordination", () => {
  it("leaves Street View immediately when opening a 3D station cutaway", () => {
    sendCamera({ type: "street", target: { lon: -73.91333, lat: 40.75631 } });
    expect(getCameraMode().kind).toBe("street");
    expect(isStationSchematicOpen()).toBe(false);

    openStationSchematic({ schematicId: "46-st", mode: "board", targetRoute: "R", direction: "S" });
    expect(isStationSchematicOpen()).toBe(true);
    expect(getCameraMode().kind).toBe("map");

    closeStationSchematic();
    expect(isStationSchematicOpen()).toBe(false);
  });

  it("publishes cartoon city suppression updates to listeners without duplicate calls", () => {
    const seen: boolean[] = [];
    const listener = vi.fn((on: boolean) => seen.push(on));
    const off = onCelSuppressed(listener);

    expect(celSuppressed()).toBe(false);
    setCelSuppressed(true);
    setCelSuppressed(true);
    setCelSuppressed(false);
    off();
    setCelSuppressed(true);

    expect(seen).toEqual([true, false]);
    expect(celSuppressed()).toBe(true);
  });

  it("publishes cartoon city ghost-mode updates without duplicate calls", () => {
    const seen: boolean[] = [];
    const listener = vi.fn((on: boolean) => seen.push(on));
    const off = onCelGhost(listener);

    expect(celGhost()).toBe(false);
    setCelGhost(true);
    setCelGhost(true);
    setCelGhost(false);
    off();
    setCelGhost(true);

    expect(seen).toEqual([true, false]);
    expect(celGhost()).toBe(true);
    setCelGhost(false);
  });
});
