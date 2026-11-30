// Hidden holdout for the restroom list order (docs/PDD.md, "Restroom list order").
// Written from the spec and the owner's evidence by an agent that never saw the
// ranking code. Do not read or tune to these cases; a failing case is a bug in the
// code or a question for the owner, and the case is never edited to pass.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chooseShown, listOrder, pickRestroom } from "../pick";
import rawCases from "./cases.json";

interface HoldoutOpen {
  status: "open" | "unknown" | "closed";
  until: string | null;
  opensAt: string | null;
  reason: string | null;
}

interface HoldoutOption {
  id: string;
  name: string;
  minutes: number;
  open: HoldoutOpen;
  business: boolean;
  likely: boolean;
  fee: boolean | null;
  kind: "public" | "cafe" | "food" | "bar" | "shop";
  brandWikidata: string | null;
  lon: number;
  lat: number;
  hours: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
}

interface HoldoutAnswer {
  confirmedAt: string | null;
  warn: boolean;
  free: boolean | null;
  recentNo: number;
  problem: string | null;
}

interface HoldoutPick {
  closest: string | null;
  free: string | null;
}

interface HoldoutCase {
  id: string;
  why: string;
  fn: "listOrder" | "chooseShown" | "pickRestroom";
  options: HoldoutOption[];
  answers: Record<string, HoldoutAnswer>;
  expect: string[] | HoldoutPick;
}

type ListOptions = Parameters<typeof listOrder>[0];
type ListAnswers = Parameters<typeof listOrder>[1];
type ShownOptions = Parameters<typeof chooseShown>[0];
type PickOptions = Parameters<typeof pickRestroom>[0];
type PickAnswers = Parameters<typeof pickRestroom>[1];

const cases = rawCases as unknown as HoldoutCase[];

describe("restroom list order holdout", () => {
  beforeAll(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T15:00:00Z"));
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  for (const c of cases) {
    it(c.id, () => {
      if (c.fn === "listOrder") {
        const result = listOrder(
          c.options as unknown as ListOptions,
          c.answers as unknown as ListAnswers,
        );
        expect(result.map((o) => o.id)).toEqual(c.expect);
      } else if (c.fn === "chooseShown") {
        const result = chooseShown(c.options as unknown as ShownOptions);
        expect(result.map((o) => o.id)).toEqual(c.expect);
      } else {
        const r = pickRestroom(
          c.options as unknown as PickOptions,
          c.answers as unknown as PickAnswers,
        );
        expect({ closest: r.closest?.id ?? null, free: r.free?.id ?? null }).toEqual(c.expect);
      }
    });
  }
});
