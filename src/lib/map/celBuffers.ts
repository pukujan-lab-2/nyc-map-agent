/**
 * The cartoon city's plan as the typed arrays a GPU draws (#341): positions, normals and linear
 * colours for the ground, walls and kerbs, start and end points for the ink, and a matrix and colour
 * per kit piece. Made in the worker and handed to the main thread without copying.
 */
import earcut from "earcut";
import { CEL } from "./celPalette";
import type { CelBase, CelDetail, P3, Piece, Placement, Pt } from "./celCityPlan";

const KERB_H = 0.15;

/** A mesh with no index: three floats a vertex each for position, normal and colour. */
export interface MeshArrays { position: Float32Array; normal: Float32Array; color: Float32Array }
/** Ink segments: three floats each for where every line starts and ends. */
export interface InkArrays { start: Float32Array; end: Float32Array }
/** Every placement of one kit piece: a 4 x 4 matrix (column-major) and a linear colour each. */
export interface PieceArrays { matrices: Float32Array; colors: Float32Array }

export interface BaseBuffers { plate: MeshArrays; green: MeshArrays; roads: MeshArrays; markings: MeshArrays; kerbs: MeshArrays; walls: MeshArrays; pieces: Partial<Record<Piece, PieceArrays>>; ink: InkArrays }
export interface DetailBuffers { pieces: Partial<Record<Piece, PieceArrays>>; ink: InkArrays; signs: CelDetail["signs"] }

/** sRGB 0..255 to the linear 0..1 three.js lights in. */
const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
export function linear(hex: number): [number, number, number] {
  return [toLinear((hex >> 16) & 255), toLinear((hex >> 8) & 255), toLinear(hex & 255)];
}

class Writer {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  vert(p: ArrayLike<number>, n: ArrayLike<number>, c: ArrayLike<number>) {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.col.push(c[0], c[1], c[2]);
  }
  done(): MeshArrays {
    return { position: new Float32Array(this.pos), normal: new Float32Array(this.nor), color: new Float32Array(this.col) };
  }
}

/** Flat polygons, convex or star-shaped from their first point, at height z. */
function flatArrays(polys: Array<{ pts: Pt[]; color: number }>, z: number): MeshArrays {
  const w = new Writer();
  const up = [0, 0, 1];
  for (const { pts, color } of polys) {
    const c = linear(color);
    for (let i = 1; i < pts.length - 1; i++) for (const p of [pts[0], pts[i], pts[i + 1]]) w.vert([p[0], p[1], z], up, c);
  }
  return w.done();
}

const GREEN = { park: 0x8cc46a, grass: 0x9ccc7c, wood: 0x6fae5a, playground: 0xe8a06a, pitch: 0x5c9e8a } as const;
/** Painting order on the ground: lawns and woods first, then playground surfacing, then courts. */
const GREEN_ORDER = { grass: 0, wood: 0, park: 0, playground: 1, pitch: 2 } as const;

/** Parks, lawns and woods, holes kept, at height z. */
function greenArrays(green: CelBase["green"], z: number, walkMarks: CelBase["walkMarks"] = []): MeshArrays {
  const w = new Writer();
  const up = [0, 0, 1];
  // The sidewalk's joints and tree pits first: drawn after the plate, on it.
  for (const { pts, color } of walkMarks) {
    const c = linear(color);
    for (let i = 1; i < pts.length - 1; i++) for (const q of [pts[0], pts[i], pts[i + 1]]) w.vert([q[0], q[1], z], up, c);
  }
  for (const g of [...green].sort((a, b) => GREEN_ORDER[a.kind] - GREEN_ORDER[b.kind])) {
    const c = linear(GREEN[g.kind]);
    const flat: number[] = [], holes: number[] = [];
    for (const [k, r] of g.rings.entries()) {
      if (k) holes.push(flat.length / 2);
      for (const p of r) flat.push(p[0], p[1]);
    }
    const tris = earcut(flat, holes);
    for (const i of tris) w.vert([flat[i * 2], flat[i * 2 + 1], z], up, c);
  }
  return w.done();
}

/** Every building's walls (only those the plan keeps, each from its own bottom) and roof, holes kept, coloured per building. */
export function wallArrays(base: CelBase): MeshArrays {
  const w = new Writer();
  const up = [0, 0, 1];
  for (const b of base.buildings) {
    const wall = linear(b.wall), roof = linear(b.roof);
    for (const [a, c, from, top = b.h] of b.walls) {
      if (from >= top - 0.05) continue;
      const dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1;
      const n = [dy / l, -dx / l, 0];
      for (const v of [[a[0], a[1], from], [c[0], c[1], from], [c[0], c[1], top], [a[0], a[1], from], [c[0], c[1], top], [a[0], a[1], top]]) w.vert(v, n, wall);
    }
    const flat: number[] = [], holes: number[] = [];
    b.rings.forEach((r, k) => {
      if (k) holes.push(flat.length / 2);
      for (const p of r) flat.push(p[0], p[1]);
    });
    // earcut keeps the outline's winding; the outline is counter-clockwise, so these face up.
    for (const i of earcut(flat, holes)) w.vert([flat[i * 2], flat[i * 2 + 1], b.h], up, roof);
  }
  return w.done();
}

/** Kerb stones: the face toward the road and the top, KERB_H tall and 0.25 m deep. */
function kerbArrays(base: CelBase): MeshArrays {
  const w = new Writer();
  const c = linear(CEL.curb);
  const quad = (q: number[][], n: number[]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) w.vert(q[i], n, c);
  };
  for (const [a, b, n] of base.kerbs) {
    const a2 = [a[0] + n[0] * 0.25, a[1] + n[1] * 0.25], b2 = [b[0] + n[0] * 0.25, b[1] + n[1] * 0.25];
    quad([[a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], KERB_H], [a[0], a[1], KERB_H]], [-n[0], -n[1], 0]);
    quad([[a[0], a[1], KERB_H], [b[0], b[1], KERB_H], [b2[0], b2[1], KERB_H], [a2[0], a2[1], KERB_H]], [0, 0, 1]);
  }
  return w.done();
}

function inkArrays(segs: ReadonlyArray<[P3, P3]>): InkArrays {
  const start = new Float32Array(segs.length * 3), end = new Float32Array(segs.length * 3);
  segs.forEach(([p, q], i) => {
    start.set(p, i * 3);
    end.set(q, i * 3);
  });
  return { start, end };
}

/** One matrix per placement: the piece's X along `t`, Y up, Z out along `n`, scaled by `s`, at `p`. */
export function pieceArrays(pieces: readonly Placement[]): Partial<Record<Piece, PieceArrays>> {
  const by = new Map<Piece, Placement[]>();
  for (const p of pieces) {
    const list = by.get(p.piece);
    if (list) list.push(p);
    else by.set(p.piece, [p]);
  }
  const out: Partial<Record<Piece, PieceArrays>> = {};
  for (const [piece, list] of by) {
    const matrices = new Float32Array(list.length * 16), colors = new Float32Array(list.length * 3);
    list.forEach((pl, i) => {
      const [sx, sy, sz] = pl.s;
      matrices.set([pl.t[0] * sx, pl.t[1] * sx, 0, 0, 0, 0, sy, 0, pl.n[0] * sz, pl.n[1] * sz, 0, 0, pl.p[0], pl.p[1], pl.p[2], 1], i * 16);
      colors.set(pl.tint === undefined ? [1, 1, 1] : linear(pl.tint), i * 3);
    });
    out[piece] = { matrices, colors };
  }
  return out;
}

export function baseBuffers(base: CelBase): BaseBuffers {
  return {
    plate: flatArrays([{ pts: base.plate, color: CEL.walk }], KERB_H),
    green: greenArrays(base.green, KERB_H, base.walkMarks),
    roads: flatArrays(base.roads.map((pts) => ({ pts, color: CEL.road })), 0),
    markings: flatArrays(base.markings.map((m) => ({ pts: m.pts, color: m.color ?? (m.yellow ? CEL.centre : CEL.stripe) })), 0),
    kerbs: kerbArrays(base),
    walls: wallArrays(base),
    pieces: pieceArrays(base.pieces),
    ink: inkArrays(base.ink),
  };
}

export function detailBuffers(d: CelDetail): DetailBuffers {
  return { pieces: pieceArrays(d.pieces), ink: inkArrays(d.ink), signs: d.signs };
}

/** The arrays to hand over without copying. */
export function transferables(b: BaseBuffers | DetailBuffers): ArrayBuffer[] {
  const out: ArrayBuffer[] = [];
  const add = (a: Float32Array) => out.push(a.buffer as ArrayBuffer);
  for (const m of ["plate", "green", "roads", "markings", "kerbs", "walls"] as const) {
    const mesh = (b as BaseBuffers)[m];
    if (mesh) [mesh.position, mesh.normal, mesh.color].forEach(add);
  }
  for (const p of Object.values(b.pieces)) if (p) [p.matrices, p.colors].forEach(add);
  [b.ink.start, b.ink.end].forEach(add);
  return out;
}
