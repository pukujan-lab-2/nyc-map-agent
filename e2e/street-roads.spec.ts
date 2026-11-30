import { expect, test } from "@playwright/test";
import { expectLayout } from "./layout";
import { mockNetwork } from "./mocks";

/**
 * Street view paints roads at their real width in ground metres (a two-way
 * side street 11 m kerb to kerb with 3 m sidewalks, a one-way one 9 m), and
 * does not paint a raised overpass flat on the street under it: the three.js
 * overpass layer draws it in the air. Widths are read back through MapLibre's
 * own paint evaluation and projection, so a wrong pixel scale fails here
 * (owner, 2026-11-29: the roads were drawn at half their width).
 */
const ROAD = (id: string) => ({ id, type: "line", source: "roads", paint: { "line-color": "#fff", "line-width": 2 } });
const STYLE = JSON.stringify({
  version: 8,
  sources: { roads: { type: "geojson", data: { type: "FeatureCollection", features: [] } } },
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#e5e7eb" } },
    ROAD("road_minor_casing"),
    ROAD("road_minor"),
    ROAD("bridge_motorway"),
  ],
});

// Desktop only: phones use the chat-first layout, where the old street controls are not shown.
for (const size of [{ width: 1280, height: 800 }]) {
  test(`street view draws roads in metres and lifts overpasses off the street at ${size.width}px`, async ({ page }) => {
    await page.setViewportSize(size);
    await mockNetwork(page);
    await page.route("https://tiles.openfreemap.org/styles/**", (route) => route.fulfill({ contentType: "application/json", body: STYLE }));
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/?flags=-agentHome");
    await expect(page.locator("canvas.maplibregl-canvas").first()).toBeVisible();
    await page.getByTestId("view-switcher").getByRole("button", { name: "Street", exact: true }).click();
    await page.waitForTimeout(2500);
    const paint = await page.evaluate(() => {
      type Layer = { paint: { get: (p: string) => { evaluate: (f: unknown, s: unknown) => number } } };
      const map = (window as unknown as { __map: { getPaintProperty: (l: string, p: string) => unknown; getZoom: () => number; getPitch: () => number; getCenter: () => { lng: number; lat: number }; jumpTo: (o: unknown) => void; project: (p: [number, number]) => { x: number; y: number }; style: { _layers: Record<string, Layer> } } }).__map;
      const pitch = map.getPitch();
      map.jumpTo({ pitch: 0 });
      const c = map.getCenter();
      const a = map.project([c.lng, c.lat]);
      const b = map.project([c.lng + 50 / (111_320 * Math.cos((c.lat * Math.PI) / 180)), c.lat]);
      const pxPerM = Math.hypot(b.x - a.x, b.y - a.y) / 50;
      map.jumpTo({ pitch });
      const metres = (layer: string, properties: Record<string, unknown>) =>
        map.style._layers[layer].paint.get("line-width").evaluate({ type: 2, properties }, {}) / pxPerM;
      return {
        twoWay: metres("road_minor", { class: "minor", oneway: 0 }),
        twoWayPaved: metres("road_minor_casing", { class: "minor", oneway: 0 }),
        oneWay: metres("road_minor", { class: "minor", oneway: 1 }),
        bridge: map.getPaintProperty("bridge_motorway", "line-opacity"),
        // At eye level the ground is drawn as polygons from the tiles (streetGround.ts), not these lines.
        hidden: (map as unknown as { getLayoutProperty: (l: string, p: string) => unknown }).getLayoutProperty("road_minor", "visibility"),
      };
    });
    expect(paint.twoWay).toBeCloseTo(11, 0);
    expect(paint.twoWayPaved).toBeCloseTo(17, 0);
    expect(paint.oneWay).toBeCloseTo(9, 0);
    expect(paint.hidden).toBe("none");
    expect(JSON.stringify(paint.bridge)).toContain("motorway");
    expect(errors).toEqual([]);
    await expectLayout(page);
  });
}
