/**
 * The cartoon city's toon shading (#341), shared by its own layer and the street props drawn beside it
 * (bus stop poles and plates, restroom kiosks), so everything at street level has one look.
 */
import * as THREE from "three";

/** Three flat shades, light to dark: the cel steps every cartoon material lights through. */
export function toonGradient(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([95, 175, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

/** A flat cartoon material in a palette colour (sRGB hex, as the palette writes it). */
export function toonMaterial(hex: number, gradientMap: THREE.Texture): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ color: new THREE.Color().setHex(hex).convertSRGBToLinear(), gradientMap });
}
