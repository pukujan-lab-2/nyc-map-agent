import { describe, expect, it } from "vitest";
import { accessLine, formatWalkTime, isMembersOnlyCategory, isRightHere, listOrder, pickable, pickHeading, pickRestroom, RIGHT_HERE_M, rowHoursLine, type RestroomOption } from "./pick";
import { clockLabel, hoursLabel, stateAt, type OpenState } from "@/lib/openHours";

const OPEN: OpenState = { status: "open", until: null, opensAt: null, reason: null };
const CLOSED: OpenState = { status: "closed", until: null, opensAt: "2026-11-29T13:00:00Z", reason: null };
const UNKNOWN: OpenState = { status: "unknown", until: null, opensAt: null, reason: "missing" };
const r = (id: string, minutes: number, over: Partial<RestroomOption> = {}): RestroomOption => ({
  id, name: id, business: false, kind: "public", brandWikidata: null, lon: 0, lat: 0, open: OPEN, hours: null, fee: null, address: null, phone: null, website: null, minutes, ...over,
});

describe("pickRestroom", () => {
  it("picks the closest open restroom, public or business", () => {
    expect(pickRestroom([r("park", 4), r("cafe", 2, { business: true, kind: "cafe" })]).closest?.id).toBe("cafe");
    expect(pickRestroom([r("park", 4), r("cafe", 6, { business: true, kind: "cafe" })]).closest?.id).toBe("park");
  });
  it("skips closed and unknown restrooms", () => {
    const p = pickRestroom([r("shut", 1, { open: CLOSED }), r("maybe", 2, { open: UNKNOWN }), r("park", 9)]);
    expect(p.closest?.id).toBe("park");
    expect(pickRestroom([r("shut", 1, { open: CLOSED })]).closest).toBeNull();
  });
  it("offers a free public restroom beside a business only when it is open and at most 5 minutes further", () => {
    const cafe = r("cafe", 2, { business: true, kind: "cafe" });
    expect(pickRestroom([cafe, r("park", 7)]).free?.id).toBe("park");
    expect(pickRestroom([cafe, r("park", 8)]).free).toBeNull();
    expect(pickRestroom([cafe, r("park", 4, { open: CLOSED })]).free).toBeNull();
    expect(pickRestroom([cafe, r("park", 4, { open: UNKNOWN })]).free).toBeNull();
    expect(pickRestroom([cafe, r("paid", 3, { fee: true }), r("park", 6)]).free?.id).toBe("park");
    expect(pickRestroom([cafe, r("deli", 3, { business: true, kind: "food" })]).free).toBeNull();
  });
  it("offers no free option when the closest is already public", () => {
    expect(pickRestroom([r("park", 2), r("other", 3)]).free).toBeNull();
  });
});

describe("listOrder", () => {
  it("lists open ones first, then unknown, then closed (not pickable), each nearest first", () => {
    const list = listOrder([r("shut", 1, { open: CLOSED }), r("far", 9), r("maybe", 2, { open: UNKNOWN }), r("near", 3)]);
    expect(list.map((o) => o.id)).toEqual(["near", "far", "maybe", "shut"]);
    expect(list.map(pickable)).toEqual([true, true, true, false]);
  });
});

describe("labels", () => {
  const now = new Date("2026-11-28T18:00:00Z"); // 1 PM in New York
  it("says when it closes or opens, in New York time", () => {
    expect(hoursLabel({ ...OPEN, until: "2026-11-29T02:00:00Z" }, now)).toBe("Open now · until 9 PM");
    expect(hoursLabel({ ...OPEN, until: "2026-11-28T23:30:00Z" }, now)).toBe("Open now · until 6:30 PM");
    expect(hoursLabel(OPEN, now)).toBe("Open now · 24 hours");
    expect(hoursLabel({ ...CLOSED, opensAt: "2026-11-29T15:00:00Z" }, now)).toBe("Closed · opens Sun 10 AM");
    expect(hoursLabel({ ...CLOSED, opensAt: "2026-11-28T20:00:00Z" }, now)).toBe("Closed · opens 3 PM");
    expect(hoursLabel({ ...CLOSED, opensAt: null }, now)).toBe("Closed");
    expect(clockLabel("2026-11-28T13:00:00Z", now)).toBe("8 AM");
  });
  // Owner at Queens Center, 2026-11-28: four places with no hours were headed "Nothing nearby is open now".
  it("never calls unknown hours closed", () => {
    expect(hoursLabel(UNKNOWN, now)).toBe("No hours listed");
    expect(hoursLabel({ ...UNKNOWN, reason: "stale" }, now)).toBe("Hours may have changed");
    expect(hoursLabel({ ...UNKNOWN, reason: "unclear" }, now)).toBe("Hours unclear");
    expect(clockLabel("2026-11-28T13:00:00Z", now)).toBe("8 AM");
  });
  it("a cached open state past its closing time reads as closed", () => {
    expect(stateAt({ ...OPEN, until: "2026-11-28T17:00:00Z" }, now).status).toBe("closed");
    expect(stateAt({ ...CLOSED, opensAt: "2026-11-28T17:00:00Z" }, now).status).toBe("unknown");
    expect(stateAt(null, now).status).toBe("unknown");
  });
  it("business rows say customers only; public ones say free", () => {
    expect(accessLine(r("cafe", 1, { business: true }))).toBe("Has a restroom · may be customers only");
    // From the shared scrape with only the kind of place to go on (Jollibee, Times Square, 2026-11-30).
    expect(accessLine(r("jollibee", 1, { business: true, likely: true }))).toBe("Likely has a restroom");
    expect(accessLine(r("park", 1))).toBe("Public · free");
    expect(accessLine(r("paid", 1, { fee: true }))).toBe("Public · fee");
    expect(isMembersOnlyCategory("Fitness center")).toBe(true);
    expect(isMembersOnlyCategory("Pilates studio")).toBe(true);
    expect(isMembersOnlyCategory("Coffee shop")).toBe(false);
    expect(accessLine(r("gym", 1, { business: true, membersOnly: true }))).toBe("Has a restroom · may be members only");
    expect(accessLine(r("studio", 1, { business: true, likely: true, membersOnly: true }))).toBe("Likely has a restroom · may be members only");
  });
});

describe("pickHeading", () => {
  it("says nothing when one nearby is open", () => {
    expect(pickHeading([r("park", 3), r("shut", 1, { open: CLOSED })])).toBeNull();
    expect(pickHeading([])).toBeNull();
  });
  it("says nothing is open only when every nearby one is known closed", () => {
    expect(pickHeading([r("a", 1, { open: CLOSED }), r("b", 4, { open: CLOSED })])).toBe("Nothing nearby is open now");
  });
  it("says there are no hours when none are known (Queens Center)", () => {
    const mall = ["Queens Center", "JCPenney", "Macy's"].map((n, i) => r(n, i + 2, { business: true, kind: "shop", open: UNKNOWN }));
    expect(pickHeading([...mall, r("Newtown Playground", 7, { open: { ...UNKNOWN, reason: "unclear" } })])).toBe("No hours for the nearest ones");
  });
  it("says none is known to be open when some are closed and the rest unknown", () => {
    expect(pickHeading([r("a", 1, { open: CLOSED }), r("b", 4, { open: UNKNOWN })])).toBe("None nearby is known to be open");
  });
});

describe("rowHoursLine", () => {
  const now = new Date("2026-11-28T18:00:00Z");
  it("warns explicitly when hours are missing so unverified spots never look open", () => {
    expect(rowHoursLine({ open: { status: "unknown", until: null, opensAt: null, reason: "missing" } }, now)).toBe("Hours unknown · Check Google");
  });
  it("keeps open, closed and stale hours", () => {
    expect(rowHoursLine({ open: { status: "open", until: "2026-11-29T00:00:00Z", opensAt: null, reason: null } }, now)).toMatch(/^Open now · until 7 PM$/);
    expect(rowHoursLine({ open: { status: "closed", until: null, opensAt: "2026-11-29T13:00:00Z", reason: null } }, now)).toMatch(/^Closed · opens/);
    expect(rowHoursLine({ open: { status: "unknown", until: null, opensAt: null, reason: "stale" } }, now)).toBe("Hours may have changed");
  });
});

describe("right here prioritization", () => {
  it("never skips a restroom you are standing on top of for a farther 1-minute spot", () => {
    const rightHere = r("times-sq", 0, { name: "Times Square Restroom", distanceM: 8, business: true });
    const farther = r("a-spot", 1, { name: "A Spot", distanceM: 75 });
    const alsoHere = r("b-here", 0, { name: "B Here", distanceM: 22 });
    expect(RIGHT_HERE_M).toBe(30);
    expect(isRightHere(rightHere)).toBe(true);
    expect(formatWalkTime(rightHere)).toBe("Right here");
    expect(isRightHere(farther)).toBe(false);
    expect(formatWalkTime(farther)).toBe("1 min");
    expect(listOrder([farther, alsoHere, rightHere]).map((o) => o.id)).toEqual(["times-sq", "b-here", "a-spot"]);
    expect(pickRestroom([farther, alsoHere, rightHere]).closest?.id).toBe("times-sq");
  });
});
