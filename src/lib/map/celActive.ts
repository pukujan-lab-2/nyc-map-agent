/**
 * Whether the cartoon city (#341) is drawing round the camera, and which of today's street-view layers
 * it replaces there. Those are switched off, not made see-through: an invisible extrusion still writes
 * depth and fought the cartoon walls (the green and blue checker blotches on Broadway). No three.js
 * here, so the textured city's own visibility code and 2D walk layers can read/subscribe to it too.
 */
let active = false;
const subs = new Set<(on: boolean) => void>();

export const celActive = () => active;

export function setCelActive(on: boolean): void {
  if (on === active) return;
  active = on;
  subs.forEach((fn) => fn(on));
}

export function onCelActive(fn: (on: boolean) => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

let suppressed = false;
const suppressSubs = new Set<(on: boolean) => void>();

export const celSuppressed = () => suppressed;

export function setCelSuppressed(on: boolean): void {
  if (on === suppressed) return;
  suppressed = on;
  suppressSubs.forEach((fn) => fn(on));
}

export function onCelSuppressed(fn: (on: boolean) => void): () => void {
  suppressSubs.add(fn);
  return () => suppressSubs.delete(fn);
}

let ghost = false;
const ghostSubs = new Set<(on: boolean) => void>();

export const celGhost = () => ghost;

export function setCelGhost(on: boolean): void {
  if (on === ghost) return;
  ghost = on;
  ghostSubs.forEach((fn) => fn(on));
}

export function onCelGhost(fn: (on: boolean) => void): () => void {
  ghostSubs.add(fn);
  return () => ghostSubs.delete(fn);
}

/**
 * Today's layers the cartoon city draws its own version of, and what replaces each. The textured walls,
 * roofs, shop floors and props it replaced are gone from the app; the basemap's 3D buildings are switched
 * off with these (`hideOld` in three/celCity.ts).
 */
export const CEL_REPLACES: Record<string, string> = {
  "city3d-storefront-signs": "cartoon shop signs on the kit fronts",
  "city3d-signs": "cartoon corner sign poles and name blades on the cartoon kerb",
  "city3d-hydrants": "cartoon hydrants on the cartoon sidewalk",
  // The basemap's flat building footprints: drawn after the cartoon city, they showed as a pale band
  // across the street at eye level.
  building: "cartoon buildings",
};
