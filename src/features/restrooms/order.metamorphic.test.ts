import { describe, expect, it } from "vitest";
import type { OpenState } from "@/lib/openHours";
import { chooseShown, listOrder, MAX_GUESSES, pickRestroom, SHOWN, type RankAnswer, type RestroomOption } from "./pick";

/**
 * Metamorphic checks of the restroom list order (docs/PDD.md "Restroom list order"): relations that must hold for any
 * list, run over a few hundred generated ones. A seeded generator, so a failure names a seed that reproduces it.
 */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const STATUS: OpenState["status"][] = ["open", "unknown", "closed"];
const state = (status: OpenState["status"]): OpenState => ({ status, until: null, opensAt: null, reason: status === "unknown" ? "missing" : null });

function makeList(seed: number): { options: RestroomOption[]; answers: Record<string, RankAnswer> } {
  const r = rng(seed);
  const n = 1 + Math.floor(r() * 24);
  const options: RestroomOption[] = [];
  const answers: Record<string, RankAnswer> = {};
  for (let i = 0; i < n; i++) {
    const kind = r();
    const business = kind > 0.4;
    const likely = business && kind > 0.75;
    const id = `p${seed}-${i}`;
    options.push({
      id, name: `Place ${String.fromCharCode(65 + Math.floor(r() * 26))}${i}`, business, likely, kind: business ? "food" : "public", brandWikidata: null,
      lon: 0, lat: 0, open: state(STATUS[Math.floor(r() * 3)]), hours: null, fee: business ? null : r() < 0.1, address: null, phone: null, website: null,
      minutes: 1 + Math.floor(r() * 20),
    });
    const a = r();
    if (a < 0.15) answers[id] = { confirmedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), warn: false };
    else if (a < 0.25) answers[id] = { confirmedAt: null, warn: true };
  }
  return { options, answers };
}

const ids = (list: RestroomOption[]) => list.map((o) => o.id);
const tierOf = (o: RestroomOption, a: Record<string, RankAnswer>) => (o.open.status === "closed" ? 3 : a[o.id]?.warn ? 2 : o.open.status === "open" ? 0 : 1);
const SEEDS = Array.from({ length: 300 }, (_, i) => i + 1);

describe("restroom list order: metamorphic relations", () => {
  it("does not depend on the order the places come in", () => {
    for (const seed of SEEDS) {
      const { options, answers } = makeList(seed);
      const shuffled = [...options].reverse();
      expect(ids(listOrder(shuffled, answers)), `seed ${seed}`).toEqual(ids(listOrder(options, answers)));
    }
  });

  it("goes nearest first within each tier, and the tiers in order", () => {
    for (const seed of SEEDS) {
      const { options, answers } = makeList(seed);
      const out = listOrder(options, answers);
      for (let i = 1; i < out.length; i++) {
        const [a, b] = [out[i - 1], out[i]];
        const [ta, tb] = [tierOf(a, answers), tierOf(b, answers)];
        expect(ta, `seed ${seed}: tiers out of order`).toBeLessThanOrEqual(tb);
        if (ta === tb) expect(Math.round(a.minutes), `seed ${seed}: ${a.name} before nearer ${b.name}`).toBeLessThanOrEqual(Math.round(b.minutes));
      }
    }
  });

  it("never moves a place earlier for making it farther, or later for making it nearer", () => {
    for (const seed of SEEDS) {
      const { options, answers } = makeList(seed);
      const before = ids(listOrder(options, answers));
      const pick = options[seed % options.length];
      const farther = listOrder(options.map((o) => (o === pick ? { ...o, minutes: o.minutes + 3 } : o)), answers);
      const nearer = listOrder(options.map((o) => (o === pick ? { ...o, minutes: Math.max(1, o.minutes - 3) } : o)), answers);
      expect(ids(farther).indexOf(pick.id), `seed ${seed}`).toBeGreaterThanOrEqual(before.indexOf(pick.id));
      expect(ids(nearer).indexOf(pick.id), `seed ${seed}`).toBeLessThanOrEqual(before.indexOf(pick.id));
    }
  });

  it("keeps the others' order when a place is added", () => {
    for (const seed of SEEDS) {
      const { options, answers } = makeList(seed);
      const extra: RestroomOption = { ...options[0], id: "extra", name: "Extra", minutes: 1 + (seed % 20) };
      const without = ids(listOrder(options, answers));
      const withExtra = ids(listOrder([...options, extra], answers)).filter((id) => id !== "extra");
      expect(withExtra, `seed ${seed}`).toEqual(without);
    }
  });

  it("never moves a place earlier for closing it or for riders reporting it", () => {
    for (const seed of SEEDS) {
      const { options, answers } = makeList(seed);
      const before = ids(listOrder(options, answers));
      const pick = options[seed % options.length];
      const closed = listOrder(options.map((o) => (o === pick ? { ...o, open: state("closed") } : o)), answers);
      const reported = listOrder(options, { ...answers, [pick.id]: { confirmedAt: null, warn: true } });
      expect(ids(closed).indexOf(pick.id), `seed ${seed}`).toBeGreaterThanOrEqual(before.indexOf(pick.id));
      expect(ids(reported).indexOf(pick.id), `seed ${seed}`).toBeGreaterThanOrEqual(before.indexOf(pick.id));
    }
  });

  it("gives the same order when every place is moved by the same offset", () => {
    for (const seed of SEEDS) {
      const { options, answers } = makeList(seed);
      const moved = options.map((o) => ({ ...o, lon: o.lon + 0.01, lat: o.lat - 0.02 }));
      expect(ids(listOrder(moved, answers)), `seed ${seed}`).toEqual(ids(listOrder(options, answers)));
    }
  });

  it("lists at most twenty, at most eight of them guesses, and never skips a nearer place for a farther one of its kind", () => {
    for (const seed of SEEDS) {
      const { options } = makeList(seed + 1000);
      const many = [...options, ...makeList(seed + 2000).options, ...makeList(seed + 3000).options];
      const shown = chooseShown(many);
      expect(shown.length, `seed ${seed}`).toBeLessThanOrEqual(SHOWN);
      expect(shown.filter((o) => o.likely).length, `seed ${seed}`).toBeLessThanOrEqual(MAX_GUESSES);
      const farthest = Math.max(...shown.filter((o) => !o.likely).map((o) => Math.round(o.minutes)), 0);
      if (shown.length === SHOWN) {
        for (const o of many) if (!o.likely && !shown.includes(o)) expect(Math.round(o.minutes), `seed ${seed}: left out a nearer ${o.name}`).toBeGreaterThanOrEqual(farthest);
      }
    }
  });

  it("picks as the closest the first open, unreported place in the list", () => {
    for (const seed of SEEDS) {
      const { options, answers } = makeList(seed);
      const first = listOrder(options, answers).find((o) => o.open.status === "open" && !answers[o.id]?.warn) ?? null;
      expect(pickRestroom(options, answers).closest?.id ?? null, `seed ${seed}`).toBe(first?.id ?? null);
    }
  });
});
