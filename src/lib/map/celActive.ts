/**
 * Whether the cartoon city (#341) is drawing round the camera, and which of today's street-view layers
 * it replaces there. Those are switched off, not made see-through: an invisible extrusion still writes
 * depth and fought the cartoon walls (the green and blue checker blotches on Broadway). No three.js
 * here, so the textured city's own visibility code can read it too.
 */
let active = false;
export const celActive = () => active;
export function setCelActive(on: boolean): void {
  active = on;
}

/** Today's layers the cartoon city draws its own version of, and what replaces each. */
export const CEL_REPLACES: Record<string, string> = {
  "city3d-walls": "cartoon walls from the same footprints, overlaps cut",
  "city3d-roofs": "cartoon roofs",
  "city3d-storefront": "kit shop fronts",
  "city3d-storefront-signs": "cartoon shop signs on the kit fronts",
  "city3d-props": "kit trees, lamps and water tanks",
  // The basemap's flat building footprints: drawn after the cartoon city, they showed as a pale band
  // across the street at eye level.
  building: "cartoon buildings",
};
