/**
 * Builds the cel-shaded city's model kit (#341): the windows, doors, stoops, fire escapes, water
 * towers, shop fronts, awnings, trees and street lamps the street layer (src/lib/map/three/celCity.ts)
 * assembles buildings and streets from.
 *
 *   pnpm build:cel-kit      → public/models/cel-kit/cel-kit.glb and src/lib/map/celKitVersion.ts
 *
 * Every piece is made here from boxes, cylinders and spheres, so the kit is ours and released as CC0
 * (public/models/cel-kit/LICENSE.md); its colours are baked in from src/lib/map/celPalette.ts. Pieces
 * are glTF nodes named after the piece, Y up, the front facing +Z, the origin at the foot of the piece
 * on the wall (on the ground or roof for trees, lamps and tanks). Another kit (Kenney's or Quaternius's,
 * both CC0) can replace this one later as long as it keeps the node names. The file is meshopt
 * compressed (EXT_meshopt_compression), so three.js needs its MeshoptDecoder to read it.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { quantize, reorder } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import { CEL } from "../src/lib/map/celPalette";

const OUT = "public/models/cel-kit/cel-kit.glb";

type V3 = [number, number, number];
interface Part { pos: number[]; nor: number[]; col: number[]; idx: number[] }

const rgb = (c: number): V3 => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];

function part(): Part {
  return { pos: [], nor: [], col: [], idx: [] };
}

/** Rotation about X by `a` radians, then a move; enough for rails, ladders and awnings. */
function place(p: V3, rx: number, at: V3): V3 {
  const c = Math.cos(rx), s = Math.sin(rx);
  return [p[0] + at[0], p[1] * c - p[2] * s + at[1], p[1] * s + p[2] * c + at[2]];
}

/** A box `w × h × d` centred on `at`, tilted `rx` about X. */
function box(g: Part, at: V3, w: number, h: number, d: number, color: number, rx = 0) {
  const [r, gg, b] = rgb(color);
  const faces: Array<{ n: V3; c: V3[] }> = [
    { n: [0, 0, 1], c: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
    { n: [0, 0, -1], c: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
    { n: [1, 0, 0], c: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
    { n: [-1, 0, 0], c: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
    { n: [0, 1, 0], c: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
    { n: [0, -1, 0], c: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
  ];
  for (const f of faces) {
    const base = g.pos.length / 3;
    const n = place(f.n, rx, [0, 0, 0]);
    for (const c of f.c) {
      g.pos.push(...place([(c[0] * w) / 2, (c[1] * h) / 2, (c[2] * d) / 2], rx, at));
      g.nor.push(...n);
      g.col.push(r, gg, b);
    }
    g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

/** An upright cylinder (or cone with `rTop` 0) standing on `at`. */
function cylinder(g: Part, at: V3, rBottom: number, rTop: number, h: number, seg: number, color: number, caps = true) {
  const [r, gg, b] = rgb(color);
  const slope = (rBottom - rTop) / h;
  const base = g.pos.length / 3;
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, x = Math.sin(a), z = Math.cos(a);
    const len = Math.hypot(1, slope);
    for (const [y, rr] of [[0, rBottom], [h, rTop]] as const) {
      g.pos.push(at[0] + x * rr, at[1] + y, at[2] + z * rr);
      g.nor.push(x / len, slope / len, z / len);
      g.col.push(r, gg, b);
    }
  }
  for (let i = 0; i < seg; i++) {
    const a = base + i * 2;
    g.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  if (!caps) return;
  for (const [y, rr, ny] of [[h, rTop, 1], [0, rBottom, -1]] as const) {
    if (rr <= 0) continue;
    const c = g.pos.length / 3;
    g.pos.push(at[0], at[1] + y, at[2]);
    g.nor.push(0, ny, 0);
    g.col.push(r, gg, b);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      g.pos.push(at[0] + Math.sin(a) * rr, at[1] + y, at[2] + Math.cos(a) * rr);
      g.nor.push(0, ny, 0);
      g.col.push(r, gg, b);
    }
    for (let i = 0; i < seg; i++) {
      if (ny > 0) g.idx.push(c, c + 1 + i, c + 2 + i);
      else g.idx.push(c, c + 2 + i, c + 1 + i);
    }
  }
}

/** A low-poly sphere, squashed by `sy`. */
function sphere(g: Part, at: V3, rad: number, color: number, sy = 1, seg = 9, rings = 6) {
  const [r, gg, b] = rgb(color);
  const base = g.pos.length / 3;
  for (let j = 0; j <= rings; j++) {
    const v = (j / rings) * Math.PI;
    for (let i = 0; i <= seg; i++) {
      const u = (i / seg) * Math.PI * 2;
      const n: V3 = [Math.sin(v) * Math.sin(u), Math.cos(v), Math.sin(v) * Math.cos(u)];
      g.pos.push(at[0] + n[0] * rad, at[1] + n[1] * rad * sy, at[2] + n[2] * rad);
      g.nor.push(...n);
      g.col.push(r, gg, b);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < seg; i++) {
      const a = base + j * (seg + 1) + i, c = a + seg + 1;
      g.idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
}

// ---- The pieces ----

const pieces: Record<string, Part> = {};
const piece = (name: string, build: (g: Part) => void) => {
  const g = part();
  build(g);
  pieces[name] = g;
};

/** A sash window, 1.2 m × 1.7 m in its frame, sill at the origin: ink frame, glass, stone sill and lintel. */
const sash = (g: Part, w: number) => {
  const h = 1.7, y0 = 0.12;
  box(g, [0, 0.06, 0.12], w + 0.2, 0.12, 0.24, CEL.trim); // sill
  box(g, [0, y0 + h / 2, 0.025], w - 0.2, h - 0.2, 0.05, CEL.window); // glass
  box(g, [0, y0 + 0.05, 0.05], w, 0.1, 0.1, CEL.ink); // frame, bottom
  box(g, [0, y0 + h - 0.05, 0.05], w, 0.1, 0.1, CEL.ink); // top
  box(g, [-(w - 0.1) / 2, y0 + h / 2, 0.05], 0.1, h, 0.1, CEL.ink); // sides
  box(g, [(w - 0.1) / 2, y0 + h / 2, 0.05], 0.1, h, 0.1, CEL.ink);
  box(g, [0, y0 + h / 2, 0.04], w, 0.07, 0.08, CEL.ink); // meeting rail of the two sashes
  box(g, [0, y0 + h + 0.1, 0.07], w + 0.2, 0.16, 0.14, CEL.trim); // lintel
};
piece("window", (g) => sash(g, 1.2));
piece("window_wide", (g) => sash(g, 2.6));

piece("door", (g) => {
  box(g, [0, 1.2, 0.02], 1.1, 2.4, 0.04, CEL.door);
  box(g, [0, 1.85, 0.045], 0.6, 0.6, 0.02, CEL.window);
  box(g, [-0.6, 1.25, 0.06], 0.12, 2.5, 0.12, CEL.ink);
  box(g, [0.6, 1.25, 0.06], 0.12, 2.5, 0.12, CEL.ink);
  box(g, [0, 2.5, 0.06], 1.32, 0.12, 0.12, CEL.ink);
  box(g, [0, 2.75, 0.08], 1.5, 0.3, 0.16, CEL.trim); // transom hood
});

/** A brownstone stoop: a landing at the door 1 m up and four steps down to the sidewalk, iron rails. */
piece("stoop", (g) => {
  const w = 1.8, rise = 0.2, run = 0.32, landing = 0.9, top = 1.0;
  box(g, [0, top / 2, landing / 2], w, top, landing, CEL.stoop);
  for (let j = 1; j <= 4; j++) box(g, [0, (top - j * rise) / 2, landing + (j - 0.5) * run], w, top - j * rise, run, CEL.stoop);
  const len = Math.hypot(4 * run, 4 * rise), a = Math.atan2(4 * rise, 4 * run);
  for (const x of [-w / 2 + 0.05, w / 2 - 0.05]) {
    box(g, [x, top + 0.45, 0.45], 0.06, 0.9, 0.06, CEL.iron);
    box(g, [x, top + 0.9, landing / 2], 0.06, 0.06, landing, CEL.iron);
    box(g, [x, top - 2 * rise + 0.9, landing + 2 * run], 0.06, 0.06, len, CEL.iron, a);
    box(g, [x, 0.45, landing + 4 * run - 0.03], 0.06, 0.9 + 0.2, 0.06, CEL.iron);
  }
});

/** One floor of a fire escape: a grated landing with railings, and the stair down to the floor below. */
piece("fire_escape", (g) => {
  const w = 3.6, d = 1.1, rail = 0.95, floor = 3.2;
  box(g, [0, 0.04, d / 2], w, 0.08, d, CEL.iron);
  box(g, [0, rail, d - 0.03], w, 0.06, 0.06, CEL.iron);
  for (const x of [-w / 2 + 0.03, w / 2 - 0.03]) box(g, [x, rail, d / 2], 0.06, 0.06, d, CEL.iron);
  for (let i = 0; i <= 8; i++) box(g, [-w / 2 + 0.03 + (i * (w - 0.06)) / 8, rail / 2, d - 0.03], 0.04, rail, 0.04, CEL.iron);
  for (const x of [-w / 2 + 0.03, w / 2 - 0.03]) box(g, [x, rail / 2, 0.55], 0.04, rail, 0.04, CEL.iron);
  // The stair runs along the landing from its right end down to the left end of the one below.
  const run = 2.2, a = Math.atan2(floor, run), len = Math.hypot(floor, run);
  for (const z of [0.35, 0.75]) {
    const stringer = part();
    box(stringer, [0, 0, 0], 0.05, len, 0.05, CEL.iron);
    // Tilt about Z by turning the stringer into place by hand: it leans from (0.6, 0) down to (-1.6, -floor).
    const cx = 0.6 - run / 2, cy = -floor / 2;
    for (let i = 0; i < stringer.pos.length; i += 3) {
      const x = stringer.pos[i], y = stringer.pos[i + 1];
      const c = Math.cos(a - Math.PI / 2), s = Math.sin(a - Math.PI / 2);
      stringer.pos[i] = x * c - y * s + cx;
      stringer.pos[i + 1] = x * s + y * c + cy;
      stringer.pos[i + 2] += z;
      const nx = stringer.nor[i], ny = stringer.nor[i + 1];
      stringer.nor[i] = nx * c - ny * s;
      stringer.nor[i + 1] = nx * s + ny * c;
    }
    const base = g.pos.length / 3;
    g.pos.push(...stringer.pos);
    g.nor.push(...stringer.nor);
    g.col.push(...stringer.col);
    g.idx.push(...stringer.idx.map((i) => i + base));
  }
  for (let k = 1; k < 8; k++) box(g, [0.6 - (k * run) / 8, -(k * floor) / 8, 0.55], 0.22, 0.04, 0.45, CEL.iron);
});

/** A rooftop water tank on legs: four legs, a deck, a banded wooden barrel and a cone roof. */
piece("water_tower", (g) => {
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(g, [x, 1.1, z], 0.18, 2.2, 0.18, CEL.iron);
  box(g, [0, 2.25, 0], 2.7, 0.15, 2.7, CEL.iron);
  cylinder(g, [0, 2.32, 0], 1.3, 1.3, 2.8, 12, CEL.tank);
  for (const y of [2.7, 3.7, 4.7]) cylinder(g, [0, y, 0], 1.34, 1.34, 0.08, 12, CEL.iron, false);
  cylinder(g, [0, 5.12, 0], 1.48, 0, 1.2, 12, CEL.tankRoof);
  box(g, [0, 6.4, 0], 0.12, 0.3, 0.12, CEL.iron);
});

/** A shop front's frame, 1 m wide (stretched to the shop's width), tinted per shop: bulkhead, header and cap. */
piece("shop_frame", (g) => {
  box(g, [0, 0.25, 0.09], 1, 0.5, 0.18, CEL.white);
  box(g, [0, 3.3, 0.1], 1, 0.6, 0.2, CEL.white);
  box(g, [0, 3.66, 0.15], 1, 0.12, 0.3, CEL.white);
});
/** The shop window between bulkhead and header, with a transom bar; stretched like the frame. */
piece("shop_glass", (g) => {
  box(g, [0, 1.75, 0.03], 1, 2.5, 0.06, CEL.glass);
  box(g, [0, 2.55, 0.07], 1, 0.07, 0.08, CEL.ink);
  box(g, [0, 0.53, 0.08], 1, 0.06, 0.1, CEL.ink);
  box(g, [0, 2.98, 0.08], 1, 0.06, 0.1, CEL.ink);
});
/** The pier at each end of a shop front. */
piece("shop_pier", (g) => box(g, [0, 1.8, 0.12], 0.3, 3.6, 0.24, CEL.trim));
/** A shop door: ink frame, glass door, push bar. */
piece("shop_door", (g) => {
  box(g, [0, 1.25, 0.04], 1.0, 2.5, 0.06, CEL.glass);
  box(g, [-0.5, 1.3, 0.08], 0.1, 2.6, 0.12, CEL.ink);
  box(g, [0.5, 1.3, 0.08], 0.1, 2.6, 0.12, CEL.ink);
  box(g, [0, 2.55, 0.08], 1.1, 0.1, 0.12, CEL.ink);
  box(g, [0, 1.05, 0.11], 0.7, 0.06, 0.06, CEL.ink);
});
/** An awning 1 m wide (stretched), sloping 1.3 m out from the header, with a valance; tinted per shop. */
piece("awning", (g) => {
  const out = 1.3, drop = 0.55, a = Math.atan2(drop, out), len = Math.hypot(out, drop);
  box(g, [0, 3.05 - drop / 2, out / 2], 1, 0.05, len, CEL.white, a);
  box(g, [0, 3.05 - drop - 0.15, out], 1, 0.3, 0.04, CEL.white);
});
/** A roll-down gate's housing over the shop window (delis, supermarkets, plain shops). */
piece("gate_box", (g) => box(g, [0, 2.8, 0.2], 1, 0.28, 0.16, CEL.iron));
/** A pharmacy's green cross on a bracket, standing out from the wall so it reads down the block. */
piece("cross", (g) => {
  box(g, [0, 0, 0.35], 0.06, 0.06, 0.7, CEL.iron);
  box(g, [0, 0, 0.85], 0.1, 0.84, 0.3, CEL.white);
  box(g, [0, 0, 0.85], 0.1, 0.3, 0.84, CEL.white);
  box(g, [0, 0, 0.85], 0.14, 0.7, 0.22, CEL.health);
  box(g, [0, 0, 0.85], 0.14, 0.22, 0.7, CEL.health);
});
/** A deli's fruit stand on the sidewalk. */
piece("produce", (g) => {
  box(g, [0, 0.4, 0.45], 1.6, 0.8, 0.9, CEL.tankRoof, -0.2);
  const fruit = [CEL.fruitA, CEL.fruitB, CEL.fruitC];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) box(g, [-0.65 + i * 0.26, 0.9 - j * 0.12, 0.25 + j * 0.25], 0.2, 0.18, 0.2, fruit[(i + j) % 3]);
});
/** A café table with two chairs. */
piece("cafe_table", (g) => {
  cylinder(g, [0, 0.72, 0], 0.38, 0.38, 0.04, 10, CEL.white);
  cylinder(g, [0, 0, 0], 0.04, 0.04, 0.72, 6, CEL.iron, false);
  for (const x of [-0.6, 0.6]) {
    box(g, [x, 0.45, 0], 0.42, 0.05, 0.42, CEL.iron);
    box(g, [x + Math.sign(x) * 0.19, 0.7, 0], 0.04, 0.5, 0.42, CEL.iron);
  }
});
/** A cornice, 1 m long (stretched along the roof edge): a deep cap over a band and a row of brackets. */
piece("cornice", (g) => {
  box(g, [0, 0.22, 0.24], 1, 0.16, 0.48, CEL.trim);
  box(g, [0, 0.05, 0.12], 1, 0.18, 0.24, CEL.trim);
  box(g, [0, -0.07, 0.06], 1, 0.06, 0.12, CEL.ink);
});
/** A street tree: trunk and a lumpy crown of three spheres. Scaled per tree. */
piece("tree", (g) => {
  cylinder(g, [0, 0, 0], 0.18, 0.13, 2.8, 7, CEL.trunk, false);
  sphere(g, [0, 3.9, 0], 1.6, CEL.leaf, 0.85);
  sphere(g, [0.9, 3.3, 0.3], 1.05, CEL.leaf, 0.9, 8, 5);
  sphere(g, [-0.7, 3.4, -0.5], 1.1, CEL.leaf, 0.9, 8, 5);
});
/** A NYC cobra-head street light: base, pole, an arm reaching over the street (+Z) and the lamp head. */
piece("lamp", (g) => {
  cylinder(g, [0, 0, 0], 0.2, 0.16, 0.7, 8, CEL.lamp);
  cylinder(g, [0, 0.7, 0], 0.09, 0.07, 6.6, 7, CEL.lamp, false);
  box(g, [0, 7.25, 0.9], 0.1, 0.1, 1.9, CEL.lamp, -0.12);
  box(g, [0, 7.42, 1.95], 0.36, 0.2, 0.7, CEL.lamp);
  box(g, [0, 7.3, 1.95], 0.26, 0.05, 0.5, CEL.lens);
});

/** A traffic light: pole, a mast arm over the street (+Z), a signal head facing both ways along it, a walk signal. */
piece("traffic_light", (g) => {
  const pole = 0x2f4a3c;
  cylinder(g, [0, 0, 0], 0.16, 0.13, 0.6, 8, pole);
  cylinder(g, [0, 0.6, 0], 0.1, 0.08, 5.0, 8, pole, false);
  box(g, [0, 5.4, 2.1], 0.12, 0.12, 4.2, pole);
  box(g, [0, 4.75, 3.9], 0.38, 1.1, 0.38, CEL.iron);
  for (const [y, c] of [[5.1, 0xd9352b], [4.75, 0xf2b84b], [4.4, 0x3fbf5f]] as const) {
    box(g, [0.2, y, 3.9], 0.04, 0.24, 0.24, c);
    box(g, [-0.2, y, 3.9], 0.04, 0.24, 0.24, c);
  }
  box(g, [0, 2.6, 0.2], 0.34, 0.34, 0.25, CEL.iron);
  box(g, [0, 2.6, 0.33], 0.26, 0.26, 0.02, 0xfff2b3);
});
/** A NYC fire hydrant, 0.75 m: barrel, bonnet, cap and two side nozzles; +Z (its front nozzle) faces the street. */
piece("hydrant", (g) => {
  const red = 0xd9352b, cap = 0xf2b84b;
  cylinder(g, [0, 0, 0], 0.16, 0.16, 0.08, 10, red);
  cylinder(g, [0, 0.08, 0], 0.12, 0.11, 0.5, 10, red);
  cylinder(g, [0, 0.58, 0], 0.14, 0.06, 0.14, 10, red);
  cylinder(g, [0, 0.72, 0], 0.04, 0.03, 0.05, 6, cap);
  for (const x of [-0.16, 0.16]) box(g, [x, 0.4, 0], 0.08, 0.09, 0.09, red);
  box(g, [0, 0.38, 0.14], 0.12, 0.12, 0.09, cap);
});
/** A corner street-name sign pole, 3.7 m, NYC green, with a cap; the name blades are signs on top of it. */
piece("sign_pole", (g) => {
  const c = 0x0b6b3a;
  cylinder(g, [0, 0, 0], 0.07, 0.06, 3.75, 8, c);
  box(g, [0, 3.78, 0], 0.12, 0.06, 0.12, c);
});
/** Two metres of park fence: top and bottom rails between posts, pickets between. */
piece("fence", (g) => {
  const c = 0x2f4a3c;
  for (const x of [-1, 1]) box(g, [x, 0.6, 0], 0.08, 1.2, 0.08, c);
  for (const y of [0.15, 1.05]) box(g, [0, y, 0], 2, 0.05, 0.04, c);
  for (let i = 1; i < 10; i++) box(g, [-1 + i * 0.2, 0.6, 0], 0.025, 1.0, 0.025, c);
});
/** A park bench, 1.8 m: seat, back and two legs. */
piece("bench", (g) => {
  box(g, [0, 0.45, 0], 1.8, 0.06, 0.45, CEL.tankRoof);
  box(g, [0, 0.8, -0.2], 1.8, 0.35, 0.05, CEL.tankRoof);
  for (const x of [-0.75, 0.75]) box(g, [x, 0.22, 0], 0.08, 0.44, 0.45, CEL.iron);
});
/** A slide: ladder, deck and chute. */
piece("slide", (g) => {
  for (const x of [-0.4, 0.4]) for (const z of [-0.4, 0.4]) box(g, [x, 0.9, z], 0.08, 1.8, 0.08, 0x2f6fd1);
  box(g, [0, 1.5, 0], 0.9, 0.08, 0.9, 0x2f6fd1);
  for (let k = 0; k < 5; k++) box(g, [0, 0.3 * k + 0.2, -0.6], 0.6, 0.05, 0.08, 0x2f6fd1);
  box(g, [0, 0.8, 1.4], 0.6, 0.06, 2.2, 0xf2b84b, Math.atan2(1.5, 2.0));
});
/** A swing set: A-frames, top bar, two seats on chains. */
piece("swing", (g) => {
  for (const x of [-1.6, 1.6]) for (const z of [-0.6, 0.6]) box(g, [x, 1.1, z * 0.6], 0.08, 2.3, 0.08, 0xd9352b, z * 0.35);
  box(g, [0, 2.2, 0], 3.3, 0.1, 0.1, 0xd9352b);
  for (const x of [-0.7, 0.7]) {
    for (const dx of [-0.2, 0.2]) box(g, [x + dx, 1.4, 0], 0.02, 1.6, 0.02, CEL.iron);
    box(g, [x, 0.55, 0], 0.5, 0.05, 0.2, CEL.iron);
  }
});
/** A climbing frame: a cube of bars. */
piece("climber", (g) => {
  for (const x of [-1, 0, 1]) for (const z of [-1, 0, 1]) box(g, [x, 0.9, z], 0.07, 1.8, 0.07, 0x7cbf6b);
  for (const y of [0.6, 1.2, 1.8]) for (const z of [-1, 0, 1]) box(g, [0, y, z], 2, 0.07, 0.07, 0x7cbf6b);
  for (const y of [0.6, 1.2, 1.8]) for (const x of [-1, 0, 1]) box(g, [x, y, 0], 0.07, 0.07, 2, 0x7cbf6b);
});

// ---- Write ----

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene("cel-kit");
for (const [name, g] of Object.entries(pieces)) {
  const prim = doc
    .createPrimitive()
    .setAttribute("POSITION", doc.createAccessor().setType("VEC3").setArray(new Float32Array(g.pos)).setBuffer(buffer))
    .setAttribute("NORMAL", doc.createAccessor().setType("VEC3").setArray(new Float32Array(g.nor)).setBuffer(buffer))
    .setAttribute("COLOR_0", doc.createAccessor().setType("VEC3").setArray(new Float32Array(g.col)).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType("SCALAR").setArray(new Uint16Array(g.idx)).setBuffer(buffer))
    .setMaterial(doc.createMaterial(name).setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(1).setMetallicFactor(0));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
}
doc.getRoot().getAsset().copyright = "nyc-map-agent cel kit, CC0 1.0 (public/models/cel-kit/LICENSE.md)";

await MeshoptEncoder.ready;
await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ quantizeColor: 8 }));
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
mkdirSync(dirname(OUT), { recursive: true });
await io.write(OUT, doc);
// The layer asks for the kit by this version, so a phone that kept an older kit fetches the new one.
const version = createHash("sha256").update(readFileSync(OUT)).digest("hex").slice(0, 10);
writeFileSync(
  "src/lib/map/celKitVersion.ts",
  `/** Written by scripts/build-cel-kit.ts: the first characters of public/models/cel-kit/cel-kit.glb's sha256. */\nexport const CEL_KIT_VERSION = "${version}";\n`,
);
const tris = Object.values(pieces).reduce((n, g) => n + g.idx.length / 3, 0);
console.log(`${OUT}: ${Object.keys(pieces).length} pieces, ${tris} triangles, ${statSync(OUT).size} bytes`);
