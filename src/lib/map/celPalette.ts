/**
 * The cel-shaded city's colours (#341), from the cartoon look the owner picked on 2026-11-30.
 * The kit builder (scripts/build-cel-kit.ts) bakes them into the model pieces, and the street layer
 * (three/celCity.ts) paints walls, roofs and streets with them. Plain numbers, so both can import it.
 */
export const CEL = {
  road: 0x5b5f6b,
  // Concrete: darker and greyer than the kerb's top, so the kerb reads as a lip and the sidewalk does
  // not fill the frame with one bright cream (owner's audit review, #341).
  walk: 0xcdc6b6,
  /** Joints between sidewalk flags, and the soil of a street tree's pit. */
  joint: 0xa69e8d,
  pit: 0x6e5a44,
  curb: 0xfff6e6,
  stripe: 0xfff6e6,
  centre: 0xffc21a,
  trim: 0xfff1d6,
  window: 0x2f3d5c,
  ink: 0x1a1410,
  iron: 0x2e2e33,
  door: 0x5a3a28,
  stoop: 0x9c4a2a,
  glass: 0x9ccbe0,
  tank: 0x9b6a45,
  tankRoof: 0x6e4a30,
  leaf: 0x5fb24a,
  trunk: 0x7a4a24,
  lamp: 0x3d4a52,
  lens: 0xfff2b3,
  white: 0xffffff,
  health: 0x2e9a57,
  fruitA: 0xe8473c,
  fruitB: 0xf2b84b,
  fruitC: 0x7cbf6b,
} as const;

/** Wall colours by building style; a building picks one by its own hash, so a block never looks cloned. */
export const WALLS: Record<string, readonly number[]> = {
  brownstone: [0xb5532f, 0xa8492b, 0xc0623a],
  rowhouse: [0xc9602f, 0xe86a4a, 0xd98a5a, 0xb5532f, 0xe8b07a],
  walkup: [0xe86a4a, 0xf2b84b, 0xd9779e, 0xc9602f, 0x9a7fd1, 0xe8b07a],
  modern: [0x5c9ed6, 0x7cbf6b, 0xf2b84b, 0xe9dfc9],
  tower: [0x5c9ed6, 0x8fb3d9, 0x9a7fd1],
};

/** Sign and awning colours by the shop's coarse category (storefronts' `cat`). */
export const SHOP: Record<string, number> = {
  food: 0xd9352b, shop: 0x2f6fd1, health: 0x2e9a57, money: 0x3d3f4a, service: 0x8a4fd1, mall: 0x1d1f2a,
  // Corner street-name blades: NYC street-sign green.
  street: 0x0b6b3a,
};

/** Roofs read darker than walls, as in the prototype. */
export function roofOf(wall: number): number {
  const k = 0.62;
  return (Math.round(((wall >> 16) & 255) * k) << 16) | (Math.round(((wall >> 8) & 255) * k) << 8) | Math.round((wall & 255) * k);
}
