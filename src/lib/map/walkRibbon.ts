/**
 * Shared 3D walk-path geometry and store for the cartoon Street view (#380).
 * Flat 2D MapLibre route lines sit at z = 0 and get clipped by the cartoon sidewalk plate (KERB_H = 0.15 m)
 * or foreshortened into giant stripes at 86° pitch. When `celCity` draws, 2D walk stripes hide and `celCity`
 * renders this pure 3D ribbon + chevrons at `z = CEL_KERB_H + 0.08` m inside its WebGL depth buffer.
 * Pure (no three.js).
 */
export type RibbonPos = [number, number];
export type RibbonSource = "trip" | "nav";

let tripSegs: RibbonPos[][] = [];
let navSegs: RibbonPos[][] = [];
const subs = new Set<() => void>();

export function setWalkRibbon(source: RibbonSource, coords: readonly RibbonPos[] | null): void {
  setWalkRibbonSegments(source, coords && coords.length >= 2 ? [coords] : null);
}

export function setWalkRibbonSegments(source: RibbonSource, segments: readonly (readonly RibbonPos[])[] | null): void {
  const next = (segments ?? []).filter((s) => s.length >= 2).map((s) => [...s]);
  if (source === "trip") tripSegs = next;
  else navSegs = next;
  subs.forEach((fn) => fn());
}

export function getWalkRibbonSegments(): RibbonPos[][] {
  return navSegs.length ? navSegs : tripSegs;
}

export function getWalkRibbon(): RibbonPos[] | null {
  return getWalkRibbonSegments()[0] ?? null;
}

export function onWalkRibbon(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

const M_PER_DEG = 111_320;

export interface WalkRibbonGeometry {
  ribbonPositions: Float32Array;
  chevronPositions: Float32Array;
}

/**
 * Project `[lng, lat]` coordinates into local metres round `at` at elevation `z` and emit triangle vertex
 * buffers (`x, y, z` triples) for the continuous walk ribbon and forward-pointing chevrons.
 */
export function buildWalkRibbonGeometry(
  coords: readonly RibbonPos[],
  at: { lng: number; lat: number },
  z: number,
  halfWidth = 0.42,
  chevronSpacing = 4.0,
): WalkRibbonGeometry {
  const empty: WalkRibbonGeometry = { ribbonPositions: new Float32Array(0), chevronPositions: new Float32Array(0) };
  if (coords.length < 2) return empty;
  const kx = M_PER_DEG * Math.cos((at.lat * Math.PI) / 180);
  const pts: Array<[number, number]> = [];
  for (const [lng, lat] of coords) {
    const x = (lng - at.lng) * kx;
    const y = (lat - at.lat) * M_PER_DEG;
    const prev = pts.at(-1);
    if (!prev || Math.hypot(x - prev[0], y - prev[1]) >= 0.1) pts.push([x, y]);
  }
  if (pts.length < 2) return empty;

  const ribbon: number[] = [];
  const chevrons: number[] = [];
  const pushTri = (arr: number[], a: [number, number], b: [number, number], c: [number, number], zz: number) => {
    arr.push(a[0], a[1], zz, b[0], b[1], zz, c[0], c[1], zz);
  };

  let carry = chevronSpacing * 0.5;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 0.05) continue;
    const ux = dx / len;
    const uy = dy / len;
    // Left-hand perpendicular
    const nx = -uy;
    const ny = ux;

    const aL: [number, number] = [ax + nx * halfWidth, ay + ny * halfWidth];
    const aR: [number, number] = [ax - nx * halfWidth, ay - ny * halfWidth];
    const bL: [number, number] = [bx + nx * halfWidth, by + ny * halfWidth];
    const bR: [number, number] = [bx - nx * halfWidth, by - ny * halfWidth];
    pushTri(ribbon, aL, aR, bR, z);
    pushTri(ribbon, aL, bR, bL, z);

    // Join disk/cap at vertex `i` so sharp corners never show wedge gaps.
    if (i > 0) {
      const [px, py] = pts[i - 1];
      const pdx = ax - px;
      const pdy = ay - py;
      const plen = Math.hypot(pdx, pdy);
      if (plen >= 0.05) {
        const pnx = -pdy / plen;
        const pny = pdx / plen;
        const pL: [number, number] = [ax + pnx * halfWidth, ay + pny * halfWidth];
        const pR: [number, number] = [ax - pnx * halfWidth, ay - pny * halfWidth];
        pushTri(ribbon, [ax, ay], pL, aL, z);
        pushTri(ribbon, [ax, ay], aR, pR, z);
      }
    }

    // Forward-pointing chevron triangles spaced along the segment.
    let dist = carry;
    while (dist <= len - 0.4) {
      const cx = ax + ux * dist;
      const cy = ay + uy * dist;
      const w = halfWidth * 0.72;
      const tip: [number, number] = [cx + ux * 0.42, cy + uy * 0.42];
      const backL: [number, number] = [cx - ux * 0.16 + nx * w, cy - uy * 0.16 + ny * w];
      const backR: [number, number] = [cx - ux * 0.16 - nx * w, cy - uy * 0.16 - ny * w];
      const notch: [number, number] = [cx + ux * 0.05, cy + uy * 0.05];
      pushTri(chevrons, backL, notch, tip, z + 0.005);
      pushTri(chevrons, notch, backR, tip, z + 0.005);
      dist += chevronSpacing;
    }
    carry = dist - len;
  }

  return {
    ribbonPositions: new Float32Array(ribbon),
    chevronPositions: new Float32Array(chevrons),
  };
}
