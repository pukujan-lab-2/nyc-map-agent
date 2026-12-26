import type { Map as MapLibreMap } from "maplibre-gl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { celGhost, setCelGhost } from "@/lib/map/celActive";
import { setMarker, setTripBus, setXray } from "./tripLayer";

function fakeMap() {
  const sources = new Map<string, { data: unknown; setData: ReturnType<typeof vi.fn> }>();
  const layers = new Map<string, Record<string, unknown>>();
  const moved: string[] = [];
  const map = {
    getSource: vi.fn((id: string) => sources.get(id)),
    addSource: vi.fn((id: string, spec: { data: unknown }) => {
      const entry = {
        data: spec.data,
        setData: vi.fn((next: unknown) => {
          entry.data = next;
        }),
      };
      sources.set(id, entry);
    }),
    getLayer: vi.fn((id: string) => layers.get(id)),
    addLayer: vi.fn((spec: { id: string } & Record<string, unknown>) => {
      layers.set(spec.id, spec);
    }),
    moveLayer: vi.fn((id: string) => {
      moved.push(id);
    }),
    setLayoutProperty: vi.fn(),
    getStyle: vi.fn(() => ({ layers: [...layers.values()] })),
    getPaintProperty: vi.fn(() => 1),
    setPaintProperty: vi.fn(),
  };
  return { map: map as unknown as MapLibreMap, sources, layers, moved };
}

afterEach(() => {
  setCelGhost(false);
});

describe("tripLayer preview visibility", () => {
  it("populates the arriving bus polygon and always-visible route badge above buildings", () => {
    const { map, sources, moved } = fakeMap();
    setTripBus(map, { at: [-73.882, 40.747], heading: 45, color: "#0078c6", route: "Q70-SBS" });

    const busPoly = sources.get("agent-vehicle")?.data as { features: Array<{ properties: { color: string } }> };
    const busPin = sources.get("agent-vehicle-pin")?.data as { features: Array<{ properties: { color: string; label: string } }> };
    expect(busPoly.features).toHaveLength(1);
    expect(busPin.features).toHaveLength(1);
    expect(busPin.features[0].properties).toEqual({ color: "#0078c6", label: "Q70-SBS bus" });
    expect(moved).toContain("agent-vehicle-badge");
    expect(moved).toContain("agent-marker-label");

    setMarker(map, [-73.8821, 40.7471], "Q70-SBS");
    expect((sources.get("agent-marker")?.data as { features: unknown[] }).features).toHaveLength(1);

    setTripBus(map, null);
    expect((sources.get("agent-vehicle")?.data as { features: unknown[] }).features).toHaveLength(0);
    expect((sources.get("agent-vehicle-pin")?.data as { features: unknown[] }).features).toHaveLength(0);
  });

  it("toggles cartoon city ghost mode together with extruded building opacity", () => {
    const { map } = fakeMap();
    expect(celGhost()).toBe(false);
    setXray(map, true);
    expect(celGhost()).toBe(true);
    setXray(map, false);
    expect(celGhost()).toBe(false);
  });
});
