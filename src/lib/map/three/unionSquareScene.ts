import type { Map as MapLibreMap } from "maplibre-gl";
import * as THREE from "three";
import { buildSchematicScene, extractRoutes, sampleRouteAt, toThree, type NormalizedRoute, type SampledRider, type StationSchematic } from "@/lib/map/three/schematicStation";
type Crossing = "enter" | "exit";

let blueprint: Promise<StationSchematic> | undefined;
export function loadUnionSquare() {
  return blueprint ??= fetch("/transit/schematics/union-sq.json").then(async (response) => {
    if (!response.ok) throw new Error("Union Square illustration unavailable");
    return await response.json() as StationSchematic;
  }).catch((error: unknown) => { blueprint = undefined; throw error; });
}

export function crossingRoute(data: StationSchematic, direction: Crossing) {
  const walk = data.walks?.find((w) => w.id === "nqrw-to-14-4av-stepfree");
  if (!walk) return;
  const down = direction === "enter";
  const route = extractRoutes({ ...data,
    walks: [{ ...walk, path: down ? [...walk.path].reverse() : walk.path }],
    connectors: down ? data.connectors?.map((c) => ({ ...c, from_level: c.to_level, to_level: c.from_level })) : data.connectors,
  })[0];
  const lifts = route?.steps.flatMap((s) => s.connector?.equipment_id ?? []);
  if (route?.steps.length === 5 && lifts.join() === (down ? "EL217,EL219" : "EL219,EL217")) return route;
}

/** Average the walking direction over a 20 m window. Weight each run by
 * its share of a smooth curve so entering and leaving a turn has no snap.
 * The window stops moving during vertical travel, including at both ends. */
export function chasePose(route: NormalizedRoute, rider: SampledRider) {
  let remaining = rider.totalM - rider.remainingM;
  let walked = 0;
  const runs = [];
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1], b = route.points[i];
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    const distance = Math.hypot(length, b.z - a.z);
    if (length) {
      runs.push({ x: dx / length, y: dy / length, length });
      walked += length * THREE.MathUtils.clamp(remaining / distance, 0, 1);
    }
    remaining -= distance;
  }
  const start = THREE.MathUtils.smoothstep(-walked, -10, 10);
  let end = 0, previous = start;
  const forward = new THREE.Vector2();
  for (const run of runs) {
    end += run.length;
    const weight = THREE.MathUtils.smoothstep(end - walked, -10, 10);
    forward.x += run.x * (weight - previous);
    forward.y += run.y * (weight - previous);
    previous = weight;
  }
  // A truncated window at the start or finish isn't a bend.
  const bend = 1 - forward.length() / (previous - start || 1);
  forward.normalize();
  const widen = THREE.MathUtils.smoothstep(bend, 0.015, 0.30);
  return new THREE.Vector3(-forward.x * 7.7, 4.4, forward.y * 7.7).multiplyScalar(1 + 0.32 * widen);
}

/** One illustration in the unobstructed map area. The player's clock owns every frame. */
export function mountCrossing(map: MapLibreMap, data: StationSchematic, direction: Crossing) {
  const match = crossingRoute(data, direction);
  if (!match) return;
  const route = match;
  const panel = document.createElement("div");
  panel.dataset.testid = "union-square-preview";
  panel.className = "pointer-events-none absolute z-[1] overflow-hidden rounded-2xl shadow-lg";
  const label = document.createElement("div");
  label.className = "absolute left-1/2 top-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white";
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0xf5f4ef);
  renderer.domElement.setAttribute("aria-hidden", "true");
  renderer.domElement.className = "h-full w-full";
  const built = buildSchematicScene(data);
  built.setRoute(route, 1);
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xfffcf5, 1.2);
  sun.position.set(35, 70, 40);
  const sky = new THREE.HemisphereLight(0xffffff, 0xdbe2ea, 1.2);
  scene.add(built.root, sky, sun);
  // Render the rider after glass, floor slabs and the route. Clearing only depth
  // keeps the figure visible in the shaft while its own limbs still occlude.
  built.root.getObjectByName("rider")?.traverse((obj) => obj.layers.set(1));
  sun.layers.enable(1);
  sky.layers.enable(1);
  renderer.autoClear = false;
  const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 1200);
  const container = map.getContainer();
  panel.append(renderer.domElement, label);
  container.appendChild(panel);
  let width = 0, height = 0, last = -1;
  let frame = { progress: 0, opacity: 0 }, still = false;
  function render(next: typeof frame, reduced: boolean) {
    frame = next;
    still = reduced;
    const { progress, opacity } = frame;
    const { left = 0, right = 0, top = 0, bottom = 0 } = map.getPadding();
    const w = Math.max(1, Math.min(720, container.clientWidth - left - right - 24));
    const h = Math.max(1, Math.min(540, container.clientHeight - top - bottom - 24));
    panel.style.left = (container.clientWidth + left - right - w) / 2 + "px";
    panel.style.top = (container.clientHeight + top - bottom - h) / 2 + "px";
    panel.style.width = w + "px";
    panel.style.height = h + "px";
    panel.style.opacity = String(opacity);
    panel.style.transform = reduced ? "" : `scale(${0.93 + 0.07 * opacity})`;
    if (w === width && h === height && progress === last) return;
    if (w !== width || h !== height) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      width = w;
      height = h;
    }
    last = progress;
    const rider = sampleRouteAt(route, progress);
    built.updateRider(rider, progress, 1);
    const lift = route.steps[rider.step].connector?.equipment_id;
    const moving = lift && progress > route.steps[rider.step].progress;
    const floor = moving ? lift : rider.level === "S0" ? "Street" : rider.level === "B1" ? "Mezzanine" : "Platform";
    if (panel.dataset.floor !== floor) {
      panel.dataset.floor = floor;
      label.textContent = floor + " · Illustration";
    }
    const target = toThree(rider.x, rider.y, rider.z);
    target.y += 1.35;
    camera.position.copy(target).add(chasePose(route, rider));
    camera.lookAt(target);
    renderer.clear();
    camera.layers.set(0);
    renderer.render(scene, camera);
    renderer.clearDepth();
    camera.layers.set(1);
    renderer.render(scene, camera);
  }
  // Padding changes when a sheet opens, even while the playback clock is paused.
  const resize = () => render(frame, still);
  map.on("move", resize);
  map.on("resize", resize);
  return { render, stop() {
    map.off("move", resize);
    map.off("resize", resize);
    panel.remove();
    built.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  } };
}
