/**
 * Ground-floor facade categories for storefronts. The order is the cell order
 * of public/textures/storefront-atlas.png (5 x 2, scripts/make-storefront-atlas.py).
 */
export const FACADE_CATEGORIES = ["restaurant", "cafe", "deli", "pharmacy", "bank", "clothing", "supermarket", "mall", "bar", "generic"] as const;
export type FacadeCategory = (typeof FACADE_CATEGORIES)[number];

// Compact: category ← space-separated OSM shop / amenity values. Only shops of that very kind get a
// front with its symbols (the pharmacy's green cross and shelves, the restaurant's awning and tables,
// the clothing rail). Everything else gets the plain front: an optician on Broadway was drawn as a
// pharmacy, a beauty salon as a dress shop (owner, 2026-11-29).
const GROUPS: Array<[FacadeCategory, string]> = [
  ["restaurant", "restaurant fast_food food_court"],
  ["cafe", "cafe bakery coffee ice_cream tea pastry confectionery"],
  ["deli", "convenience deli greengrocer kiosk"],
  ["pharmacy", "pharmacy chemist"],
  ["bank", "bank bureau_de_change"],
  ["clothing", "clothes boutique fashion"],
  ["supermarket", "supermarket grocery variety_store"],
  ["mall", "mall department_store"],
  ["bar", "bar pub nightclub biergarten"],
];
const BY_KIND = new Map(GROUPS.flatMap(([c, ks]) => ks.split(" ").map((k) => [k, c] as const)));

/**
 * OSM shop / amenity value (the sign's `kind`) plus its coarse `cat` → facade category. Pure.
 * The coarse category alone never picks a themed front ("health" is opticians and dentists as
 * much as pharmacies), except a mall, whose main sign carries no kind.
 */
export function facadeCategory(kind: string | undefined, cat?: string): FacadeCategory {
  const k = (kind ?? "").toLowerCase();
  const hit = BY_KIND.get(k);
  if (hit) return hit;
  if (!k && cat === "mall") return "mall";
  return "generic";
}

/** Atlas cell (column, row) of a category. Pure. */
export function atlasCell(c: FacadeCategory): [number, number] {
  const i = FACADE_CATEGORIES.indexOf(c);
  return [i % 5, Math.floor(i / 5)];
}
