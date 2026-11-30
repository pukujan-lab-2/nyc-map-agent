import { afterEach, describe, expect, it } from "vitest";
import { cityHoursToOsm, cityOpenState, fromNyWall, openState, toNyWall } from "./openingHours";

const at = (iso: string) => new Date(iso);
/** Fetched an hour before, so the record is fresh. */
const fresh = (now: Date) => ({ now, fetchedAt: new Date(now.getTime() - 3_600_000) });

describe("openState", () => {
  const tz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = tz;
  });

  it("is open until the close, in New York time", () => {
    // Saturday 28 Nov 2026, 1 PM in New York (18:00 UTC).
    const now = at("2026-11-28T18:00:00Z");
    expect(openState("Mo-Su 08:00-19:00", fresh(now))).toEqual({ status: "open", until: "2026-11-29T00:00:00.000Z", opensAt: null, reason: null });
  });

  it("is closed before opening and says when it opens", () => {
    const now = at("2026-11-28T11:00:00Z"); // 6 AM in New York
    expect(openState("Mo-Su 08:00-19:00", fresh(now))).toMatchObject({ status: "closed", opensAt: "2026-11-28T13:00:00.000Z" });
  });

  it("reads overnight hours across midnight", () => {
    const bar = "Mo-Su 17:00-02:00";
    // 1 AM Sunday in New York: still open from Saturday evening, closes at 2 AM.
    expect(openState(bar, fresh(at("2026-11-29T06:00:00Z")))).toMatchObject({ status: "open", until: "2026-11-29T07:00:00.000Z" });
    // 3 AM: closed until 5 PM.
    expect(openState(bar, fresh(at("2026-11-29T08:00:00Z")))).toMatchObject({ status: "closed", opensAt: "2026-11-29T22:00:00.000Z" });
  });

  it("closes at 2 AM wall time on the night the clocks fall back", () => {
    // Sun 1 Nov 2026: 2 AM EDT becomes 1 AM EST. At 1:30 AM EST (06:30 UTC) the bar is open until 2 AM EST (07:00 UTC).
    expect(openState("Mo-Su 17:00-02:00", fresh(at("2026-11-01T06:30:00Z")))).toMatchObject({ status: "open", until: "2026-11-01T07:00:00.000Z" });
  });

  it("closes when the clocks jump past 2 AM on the spring change", () => {
    // Sun 8 Mar 2026: 2 AM EST jumps to 3 AM EDT (07:00 UTC). At 1:30 AM EST the bar closes at that jump.
    expect(openState("Mo-Su 17:00-02:00", fresh(at("2026-03-08T06:30:00Z")))).toMatchObject({ status: "open", until: "2026-03-08T07:00:00.000Z" });
    // A café opening at 9 AM that day opens at 9 AM daylight time (13:00 UTC).
    expect(openState("Mo-Su 09:00-17:00", fresh(at("2026-03-08T11:00:00Z")))).toMatchObject({ status: "closed", opensAt: "2026-03-08T13:00:00.000Z" });
  });

  it("gives the same answer whatever zone the server runs in", () => {
    const now = at("2026-11-29T06:00:00Z");
    const here = openState("Mo-Su 17:00-02:00", fresh(now));
    process.env.TZ = "Asia/Tokyo";
    expect(openState("Mo-Su 17:00-02:00", fresh(now))).toEqual(here);
    process.env.TZ = "UTC";
    expect(openState("Mo-Su 17:00-02:00", fresh(now))).toEqual(here);
  });

  it("24/7 is open with no closing time", () => {
    expect(openState("24/7", fresh(at("2026-11-28T18:00:00Z")))).toEqual({ status: "open", until: null, opensAt: null, reason: null });
  });

  it("never guesses: missing, unreadable and stale hours are unknown", () => {
    const now = at("2026-11-28T18:00:00Z");
    expect(openState(null, fresh(now))).toMatchObject({ status: "unknown", reason: "missing" });
    expect(openState("  ", fresh(now))).toMatchObject({ status: "unknown", reason: "missing" });
    expect(openState("ask the barista", fresh(now))).toMatchObject({ status: "unknown", reason: "unclear" });
    expect(openState("Mo-Su 08:00-19:00", { now, fetchedAt: "2026-10-28T17:00:00Z" })).toMatchObject({ status: "unknown", reason: "stale" });
    expect(openState("Mo-Su 08:00-19:00", { now, fetchedAt: null })).toMatchObject({ status: "unknown", reason: "stale" });
  });

  it("round-trips New York wall time", () => {
    const now = at("2026-07-04T16:20:00Z");
    expect(fromNyWall(toNyWall(now)).toISOString()).toBe(now.toISOString());
    expect(toNyWall(now).getHours()).toBe(12);
  });
});

describe("cityHoursToOsm", () => {
  it("reads one range for every day", () => {
    expect(cityHoursToOsm("7am-10pm")).toEqual({ value: "Mo-Su 07:00-22:00", mayOpenLater: false });
    expect(cityHoursToOsm("6:00am-8:00pm Daily")).toEqual({ value: "Mo-Su 06:00-20:00", mayOpenLater: false });
    expect(cityHoursToOsm("Everyday 8:00 am-10:00 pm")?.value).toBe("Mo-Su 08:00-22:00");
    expect(cityHoursToOsm("8am-4pm, Open later seasonally")).toEqual({ value: "Mo-Su 08:00-16:00", mayOpenLater: true });
  });

  it("reads one line per day, with Closed days", () => {
    const text = "Sunday: Closed \nMonday: 10:00 am - 6:00 pm \nTuesday: 1:00 pm - 6:00 pm \nSaturday: 10:00 am - 5:00 pm";
    expect(cityHoursToOsm(text)?.value).toBe("Su off; Mo 10:00-18:00; Tu 13:00-18:00; Sa 10:00-17:00");
    expect(cityHoursToOsm("Monday\t10 am - 6 pm\nSunday\tCLOSED")?.value).toBe("Mo 10:00-18:00; Su off");
  });

  it("passes OSM syntax through and reads 24 hours", () => {
    expect(cityHoursToOsm("Mo-Su 08:00-16:00")?.value).toBe("Mo-Su 08:00-16:00");
    expect(cityHoursToOsm("24 Hours")?.value).toBe("24/7");
    expect(cityHoursToOsm("Open 24/7")?.value).toBe("24/7");
  });

  it("reads the city's free text: day ranges, months, seasons, dusk, past midnight (owner, 2026-11-29)", () => {
    // The library's list, with its "10:00 pm" typo for 10 am.
    const nypl = "Sunday: Closed \nMonday: 10:00 am - 7:00 pm \nTuesday: 10:00 pm - 7:00 pm \nWednesday: 10:00 am - 7:00 pm \nThursday: 10:00 pm - 7:00 pm \nFriday: 10:00 am - 6:00 pm \nSaturday: 10:00 am - 5:00 pm";
    expect(cityHoursToOsm(nypl)?.value).toBe("Mo 10:00-19:00; Tu 10:00-19:00; We 10:00-19:00; Th 10:00-19:00; Fr 10:00-18:00; Sa 10:00-17:00");
    // Bryant Park, 40th St.
    expect(cityHoursToOsm("January - April: 7am-10pm; May - September: 7am-11pm; October: 7am-10pm; November - December: Mon - Wed: 7am-10pm, Thurs - Sun: 7am-midnight")?.value).toBe(
      "Jan-Apr 07:00-22:00; May-Sep 07:00-23:00; Oct 07:00-22:00; Nov-Dec Mo-We 07:00-22:00; Nov-Dec Th-Su 07:00-24:00",
    );
    expect(cityHoursToOsm("March-October: 7am - 11pm, November-March: 7am - 10pm")?.value).toBe("Mar-Oct 07:00-23:00; Nov-Mar 07:00-22:00");
    expect(cityHoursToOsm("Fall, spring summer: 7am - 9pm. Winter: 7am - 5:30pm")?.value).toBe("Sep-Nov,Mar-May,Jun-Aug 07:00-21:00; Dec-Feb 07:00-17:30");
    expect(cityHoursToOsm("Monday to Friday 9:00 am to 8:00 pm, Saturday 10:00 am to 8:00 pm and Sunday 11:00 am to 7:00 pm")?.value).toBe("Mo-Fr 09:00-20:00; Sa 10:00-20:00; Su 11:00-19:00");
    expect(cityHoursToOsm("Monday to Sunday, 8:00 am to 9:00 pm")?.value).toBe("08:00-21:00");
    expect(cityHoursToOsm("Sun, Mon, Weds: 9:30am - 10pm; Tues, Thurs-Sat: 9:30am - 8pm")?.value).toBe("Mo,We,Su 09:30-22:00; Tu,Th-Sa 09:30-20:00");
    expect(cityHoursToOsm("Open M-F, 8am-8pm")?.value).toBe("Mo-Fr 08:00-20:00");
    expect(cityHoursToOsm("7am - dusk")?.value).toBe("07:00-sunset");
    expect(cityHoursToOsm("7:30am - 8:30pm/dusk")?.value).toBe("07:30-sunset");
    expect(cityHoursToOsm("5 am – 1 am")?.value).toBe("05:00-01:00");
    expect(cityHoursToOsm("Everyday 7:00 am-12:00 am")?.value).toBe("07:00-24:00");
    expect(cityHoursToOsm("Friday 4:00-10:00pm, Saturday 12:00pm-10:00pm, Sunday 12:00pm-6:00pm")?.value).toBe("Fr 16:00-22:00; Sa 12:00-22:00; Su 12:00-18:00");
    expect(cityHoursToOsm("7am-8pm, open later during Shakespeare in the Park")).toEqual({ value: "07:00-20:00", mayOpenLater: true });
  });

  it("leaves what it cannot read as unknown", () => {
    expect(cityHoursToOsm("Open during games and weekends in ball season")).toBeNull();
    expect(cityHoursToOsm("Bathrooms are open from 7 a.m.-7 p.m., with a one-hour closure for cleaning from 12 noon-1 p.m.")).toBeNull();
    expect(cityHoursToOsm("7:00am-11:00pm (indoor season) 8:00am-7:30pm (outdoor season)")).toBeNull();
    // M-T and W-S could be Tuesday or Thursday, Saturday or Sunday.
    expect(cityHoursToOsm("M-T 10:00am-2:20pm W-S 10:00am-10:00pm")).toBeNull();
    expect(cityHoursToOsm("Tuesday-Saturday")).toBeNull();
    expect(cityHoursToOsm(null)).toBeNull();
  });
});

describe("cityOpenState", () => {
  const now = at("2026-11-28T18:00:00Z");
  it("a closed status wins over the hours", () => {
    expect(cityOpenState("7am-10pm", "Not Operational", fresh(now)).status).toBe("closed");
    expect(cityOpenState("7am-10pm", "Closed for Construction", fresh(now)).status).toBe("closed");
    expect(cityOpenState("Temp Closed", "Operational", fresh(now)).status).toBe("closed");
  });
  it("open later seasonally is unknown after the listed close in the warm months, and closed otherwise", () => {
    expect(cityOpenState("8am-4pm, Open later seasonally", "Operational", fresh(now)).status).toBe("open");
    // Bryant Park at 10:22 PM on 2026-11-29: closed, as Google said.
    expect(cityOpenState("8am-4pm, Open later seasonally", "Operational", fresh(at("2026-11-30T03:22:00Z")))).toMatchObject({ status: "closed", opensAt: "2026-11-30T13:00:00.000Z" });
    expect(cityOpenState("8am-4pm, Open later seasonally", "Operational", fresh(at("2026-07-11T23:00:00Z")))).toMatchObject({ status: "unknown", reason: "unclear" });
    // Before opening it is closed, and says when it opens.
    expect(cityOpenState("8am-4pm, Open later seasonally", "Operational", fresh(at("2026-11-28T11:00:00Z")))).toMatchObject({ status: "closed", opensAt: "2026-11-28T13:00:00.000Z" });
  });
  it("unreadable or old city hours are unknown", () => {
    expect(cityOpenState("Open by permit", "Operational", fresh(now))).toMatchObject({ status: "unknown", reason: "unclear" });
    // The library on a Sunday night: closed, never "open".
    expect(cityOpenState("Sunday: Closed \nMonday: 10:00 am - 6:00 pm \nTuesday: 10:00 pm - 6:00 pm", "Operational", fresh(at("2026-11-30T03:22:00Z")))).toMatchObject({ status: "closed" });
    // Dusk is sunset: 10 PM in November is closed.
    expect(cityOpenState("7am - dusk", "Operational", fresh(at("2026-11-30T03:22:00Z")))).toMatchObject({ status: "closed" });
    expect(cityOpenState(null, null, fresh(now))).toMatchObject({ status: "unknown", reason: "missing" });
    expect(cityOpenState("7am-10pm", "Operational", { now, fetchedAt: "2026-09-01T00:00:00Z" })).toMatchObject({ status: "unknown", reason: "stale" });
  });
});
