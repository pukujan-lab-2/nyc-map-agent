import { accessibleStation } from "./noticeAccess";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { slimAlert, type MercuryAlert, type SlimAlert } from "../../../server/features/transit/alerts";
import { hasFacts } from "../../../server/features/transit/noticeFacts";
import type { StaticSystem } from "./model";
import { skipSummary, chipName, factsOf, noticeAsk, noticeWalk, periodWords, type NoticeWalk, type Trip, type WalkStep } from "./noticeWalk";
import type { TransitAlert } from "./hooks";
import { noticeTrip } from "./noticeTrip";
import { PATTERNS, fill } from "./walkPatterns";

const sys = JSON.parse(readFileSync("public/transit/subway.json", "utf8")) as StaticSystem;
// The live MTA subway alerts feed on 2026-11-27 (step 2's fixture): 214 notices.
const feed = JSON.parse(readFileSync("server/features/transit/__fixtures__/subway-alerts-2026-11-27.json", "utf8")) as { header: { timestamp: number }; entity: MercuryAlert[] };
const at = Number(feed.header.timestamp);
const alerts: SlimAlert[] = feed.entity.flatMap((e) => slimAlert(e, at, at + 366 * 86_400) ?? []);
const byText = (t: string) => alerts.find((a) => a.text.includes(t))!;
const texts = (w: NoticeWalk) => w.steps.map((s) => s.text);
const stationName = (id: string) => String(sys.stations.features.find((f) => f.properties.id === id)?.properties.name ?? id);
/** The ask flow's chips, as NoticeDiagram labels them. */
/** The chips the notice sheet shows: one a stop, named by the stop alone (NoticeDiagram.tsx). */
const chips = (ask: ReturnType<typeof noticeAsk>) => ask.stops.filter((id) => ask.part(id).length).map((id) => chipName(stationName(id)));
const stationIds = new Set(sys.stations.features.map((f) => String(f.properties.id)));

/** Every walk the app can show for a notice on a line: no stop picked, then each stop getting off and getting on. */
function everyWalk(a: SlimAlert, route: string): Array<{ trip: Trip; walk: NoticeWalk }> {
  const first = noticeWalk(a, sys, route, null);
  return [{ trip: null, walk: first }, ...first.stops.flatMap((stop) => (["off", "on"] as const).map((mode) => ({ trip: { stop, mode }, walk: noticeWalk(a, sys, route, { stop, mode }) })))];
}

/** What a step names that its map leaves out. */
function missing(s: WalkStep): string[] {
  const m = s.map;
  const out: string[] = [];
  for (const id of s.named.stations) if (!m.stations.includes(id)) out.push(`station ${id}`);
  for (const l of s.named.lines) if (!m.lines.includes(l)) out.push(`line ${l}`);
  for (const b of s.named.buses) if (!(m.bus ?? []).some((x) => x.route === b)) out.push(`bus ${b}`);
  for (const e of s.named.entrances) if (!(m.entrances ?? []).some((x) => x.station === e.station && x.id === e.id)) out.push(`entrance ${e.station}`);
  // A shuttle or a temporary bus is in none of our bus data, so the map needs its stops to draw it.
  for (const b of m.bus ?? []) if (b.shuttle && !b.stops.length) out.push(`stops for the ${b.route} bus`);
  // Every station the map draws is one of ours.
  const drawn = [...m.stations, m.you, ...(m.bus ?? []).flatMap((b) => b.stops.map((x) => x.station)), m.ride?.from, m.ride?.to, ...(m.tracks ?? []).flatMap((t) => [t.from, t.to, ...(t.skip ?? [])]), ...(m.change ?? []).map((c) => c.at), ...(m.walk ?? []).flatMap((w) => [w.from, w.to])];
  for (const id of drawn) if (id !== undefined && !stationIds.has(id)) out.push(`unknown station ${id}`);
  return out;
}

describe("notice walks over every saved notice (plan step 3)", () => {
  const lines = alerts.flatMap((a) => a.routes.filter((r) => sys.stopM[r]).map((route) => ({ a, route })));
  // Every walk is built once and the tests below read them: 254 notice-and-line pairs, 1,760 walks.
  let all: Array<{ a: SlimAlert; route: string; trip: Trip; walk: NoticeWalk }> = [];
  beforeAll(() => {
    all = lines.flatMap(({ a, route }) => everyWalk(a, route).map((w) => ({ a, route, ...w })));
  });
  const where = (x: (typeof all)[number]) => `${x.a.id} on the ${x.route}${x.trip ? ` (${x.trip.mode} at ${x.trip.stop})` : ""}`;

  it("gives every notice a walk on every line it names", () => {
    expect(alerts.length).toBe(214);
    const first = all.filter((x) => !x.trip);
    expect(first).toHaveLength(lines.length);
    for (const x of first) {
      expect(x.walk.steps.length, where(x)).toBeGreaterThan(0);
      expect(x.walk.read, where(x)).toBe(hasFacts(factsOf(x.a, sys)));
    }
    // Step 2 read all 214 notices into facts on this snapshot; every one is walked from its facts.
    expect(first.filter((x) => x.walk.read)).toHaveLength(lines.length);
  });

  it("shows on the map every station, line, bus and entrance a step names", () => {
    const steps = all.flatMap((x) => x.walk.steps.map((s) => ({ x, s })));
    const gaps = steps.flatMap(({ x, s }) => missing(s).map((m) => `${where(x)}: "${s.text}" names ${m}`));
    expect(gaps).toEqual([]);
    // The preview's audit passed 952 steps over a hand-picked week; this covers every notice, stop and trip.
    expect(steps.length).toBeGreaterThan(952);
  });

  it("gives guidance, not reasons, and leaves no slot empty", () => {
    const bad = all.flatMap((x) => texts(x.walk).filter((t) => /^Why\b|\bdue to\b|\bbecause\b|\bwhile we\b/i.test(t) || /\{|\bundefined\b|\bnull\b|\s[.,]|on the\.|\s{2}/.test(t)).map((t) => `${where(x)}: ${t}`));
    expect(bad).toEqual([]);
  });

  it("says each step in whole sentences with short forms in full, the same way every time", () => {
    const bad = all.flatMap((x) => x.walk.steps.filter((s) => /\b(?:St|Av|Sq|Pkwy|Blvd)\.|\.\./.test(s.say) || /\.\./.test(s.text) || !/[.!?]$/.test(s.say)).map((s) => `${where(x)}: ${s.say}`));
    expect(bad).toEqual([]);
    // Built again from the same facts, every walk says exactly the same words.
    for (const x of all) {
      const again = noticeWalk(x.a, sys, x.route, x.trip);
      expect(again.steps.map((s) => [s.text, s.say]), where(x)).toEqual(x.walk.steps.map((s) => [s.text, s.say]));
    }
    const seven = noticeWalk(byText("Flushing-bound [7] skips 52 St, 69 St, 74 St-Broadway"), sys, "7", { stop: "710", mode: "off" });
    expect(seven.steps.find((s) => s.say.startsWith("Getting off"))?.say).toBe("Getting off at 74th Street, Broadway: your train won't stop there. Stay on to the next stop, Junction Boulevard.");
  });

  it("plays only the rider's case, one action a step", () => {
    const seven = byText("Flushing-bound [7] skips 52 St, 69 St, 74 St-Broadway");
    const off = noticeWalk(seven, sys, "7", { stop: "710", mode: "off" });
    expect(texts(off)[0]).toMatch(/^Flushing-bound 7 trains skip 7 stops.*Manhattan-bound 7 trains still stop there\. If you aren't getting on or off at one of these stops, nothing changes for you\.$/);
    // The approved preview's skip walk (docs/design/notice-walks-preview.html), at the station the MTA names.
    expect(texts(off).slice(-4, -1)).toEqual([
      "Getting off at 74 Street-Broadway: your train won't stop there. Stay on to the next stop, Junction Boulevard.",
      "At Junction Boulevard, go to the platform for Manhattan-bound 7 trains.",
      "Take a Manhattan-bound 7 train three stops back, to 74 Street-Broadway.",
    ]);
    // Platform notes for other stops are said once in the lead, not as the rider's steps.
    expect(texts(off).filter((t) => t.startsWith("Getting"))).toHaveLength(1);
    expect(texts(off).join(" ")).not.toMatch(/Getting on/);
    const on = noticeWalk(seven, sys, "7", { stop: "710", mode: "on" });
    expect(texts(on)).toContain("Getting on at 74 Street-Broadway toward Flushing: trains that way won't stop for you. Board a Manhattan-bound 7 train and ride two stops, to 61 Street-Woodside.");
    expect(texts(on)).toContain("At 61 Street-Woodside, go to the platform for Flushing-bound 7 trains.");
    expect(texts(on).join(" ")).not.toMatch(/Getting off/);
  });

  it("doubles back on the other direction when the MTA names no station to change at", () => {
    const one = byText("downtown [1] skips 125 St");
    const w = noticeWalk({ ...one, description: "" }, sys, "1", { stop: "117", mode: "off" });
    expect(texts(w)).toEqual([
      "Downtown 1 trains skip 125 Street, 116 Street-Columbia University, Cathedral Parkway (110 Street) and 103 Street. Uptown 1 trains still stop there. If you aren't getting on or off at one of these stops, nothing changes for you.",
      "Getting off at 116 Street-Columbia University: your train won't stop there. Stay on to the next stop, 96 Street.",
      "At 96 Street, go to the platform for uptown 1 trains.",
      "Take an uptown 1 train three stops back, to 116 Street-Columbia University.",
      "When: December 4 to 7, December 11 to 14, and December 18 to 21, Friday 11:45 PM to Monday 5:00 AM.",
    ]);
    const s = w.steps[1].map;
    expect(s.ride).toMatchObject({ line: "1", to: "120", toward: "downtown" });
    expect(s.tracks?.[0].skip).toContain("117");
    expect(w.steps[3].map.ride).toEqual({ line: "1", from: "120", to: "117", toward: "uptown" });
    // As in the approved preview, the last step goes back to the skipped stations.
    expect(w.steps.at(-1)!.map.focus).toEqual(["116", "117", "118", "119"]);
  });

  // Owner, 2026-11-28, on the live "Downtown 1 skips 125 St" (alert 35124): the walk listed the note's four weekend
  // stops, never said how to reach 125 St, and showed the whole stretch at once. Owner, 2026-11-29: the note's
  // December weekends have nothing to do with today, so the walk leaves them out.
  describe("Downtown 1 skips 125 St, with a note for some weekends (alert 35124)", () => {
    const a = () => alerts.find((x) => x.id === "lmm:planned_work:35124")!;
    // The ask flow as the owner settled it on 2026-11-29: today's change, the MTA's tips and when, once; then a "To" chip
    // per stop, each playing only its own way there, never the trip player.
    it("as a walk that asks: today's skip, the MTA's tips once, and when", () => {
      const ask = noticeAsk(a(), sys, "1");
      expect(ask.overview.map((x) => x.text)).toEqual([
        "Downtown 1 trains skip 125 Street. Uptown 1 trains still stop there. If you aren't getting on or off at 125 Street, nothing changes for you.",
        "Take the M125 bus to 125 Street on the A, B, C and D.",
        "When: All times, until 1st Quarter 2027.",
      ]);
      expect(chips(ask)).toEqual(["125 St"]);
    });
    it("the 125 St chip plays getting off, getting on, then the nearby stations with why and how far (owner, 2026-11-29)", () => {
      const part = noticeAsk(a(), sys, "1").part("116").map((x) => x.text);
      expect(part).toEqual([
        "Getting off at 125 Street: your train won't stop there. Stay on to the next stop, 116 Street-Columbia University.",
        "At 116 Street-Columbia University, go to the platform for uptown 1 trains.",
        "Take an uptown 1 train one stop back, to 125 Street.",
        "Getting on at 125 Street toward downtown: trains that way won't stop for you. Board an uptown 1 train and ride four stops, to 168 Street-Washington Heights.",
        "At 168 Street-Washington Heights, go to the platform for downtown 1 trains.",
        "Then take a downtown 1 train. It goes past 125 Street without stopping.",
        "Or walk to 137 Street-City College, about 10 minutes away, or to 116 Street-Columbia University, about 12 minutes away.",
        "At 137 Street-City College, you can switch between uptown and downtown 1 trains by going out and back in. With OMNY, that's free once you've hit the weekly fare cap.",
      ]);
      // Nothing riders hear runs a line's number into a count: "an uptown 1 train one stop back".
      expect(part.join(" ")).not.toMatch(/\b(?:uptown|downtown|-bound) [0-9A-Z] (?:back|\d)/);
    });
    it("as a walk that asks: To 125 St is the ride past and back alone, on the notice's map", () => {
      const steps = noticeAsk(a(), sys, "1").alternative("116", "off");
      expect(steps.map((x) => x.text)).toEqual([
        "Getting off at 125 Street: your train won't stop there. Stay on to the next stop, 116 Street-Columbia University.",
        "At 116 Street-Columbia University, go to the platform for uptown 1 trains.",
        "Take an uptown 1 train one stop back, to 125 Street.",
      ]);
      expect(noticeTrip(steps, sys)).toBeNull();
    });
    it("walks today's skip only: nothing from the note's December weekends", () => {
      const w = noticeWalk(a(), sys, "1", null);
      expect(w.stops).toEqual(["116"]);
      expect(w.steps[0].text).toBe("Downtown 1 trains skip 125 Street. Uptown 1 trains still stop there. If you aren't getting on or off at 125 Street, nothing changes for you.");
      expect(w.steps[0].map.tracks?.[0]).toMatchObject({ line: "1", from: "115", to: "117", skip: ["116"] });
      expect(w.steps.some((x) => /December|Cathedral Parkway|103 Street/.test(x.text))).toBe(false);
      for (const mode of ["off", "on"] as const) expect(texts(noticeWalk(a(), sys, "1", { stop: "116", mode })).some((x) => /December/.test(x))).toBe(false);
      expect(w.steps.at(-1)!.text).toBe("When: All times, until 1st Quarter 2027.");
    });
    // Every note with its own dates in the saved feed (9 of them) has a notice of its own for those dates on the same
    // line, so leaving them out of the notice they are written in loses nothing.
    it("every dated note in the saved feed is also a notice of its own", () => {
      const ids = (c: object) => ((c as { stations?: Array<{ id: string | null }> }).stations ?? []).flatMap((x) => (x.id ? [x.id] : []));
      const all = alerts.map((x) => ({ x, f: factsOf(x, sys) }));
      const dated = all.flatMap(({ x, f }) => f.changes.filter((c) => c.note && c.period).map((c) => ({ x, c })));
      expect(dated.length).toBe(9);
      for (const { x, c } of dated) {
        const own = all.some((o) => o.x.id !== x.id && o.f.changes.some((d) => !d.note && d.kind === c.kind && d.line === c.line && ids(c).every((id) => ids(d).includes(id))));
        expect(own, `${x.id}: ${c.kind} on the ${c.line}, ${c.period}`).toBe(true);
      }
    });
    // Owner, 2026-11-29: no sentence talks about the notice itself or our data ("The notice does not say where it
    // stops"); when something isn't known, it is left out.
    it("no sentence of any walk in the saved feed talks about the notice or our data", () => {
      const meta = /\b(?:the|this) notice\b|\bnotice (?:names|does|says|gives)\b|\b(?:is|are) listed\b|\bnot listed\b|\bour data\b/i;
      for (const text of Object.values(PATTERNS)) expect(text, text).not.toMatch(meta);
      const found: string[] = [];
      let said = 0;
      for (const x of alerts) for (const r of x.routes.filter((l) => sys.stopM[l])) {
        const whole = noticeWalk(x, sys, r, null);
        const ask = noticeAsk(x, sys, r);
        const lines = [...whole.steps, ...ask.overview, ...ask.stops.flatMap((id) => ask.alternative(id, "off")),
          ...whole.stops.flatMap((stop) => (["off", "on"] as const).flatMap((mode) => noticeWalk(x, sys, r, { stop, mode }).steps))];
        said += lines.length;
        for (const l of lines) if (meta.test(l.text)) found.push(`${x.id}: ${l.text}`);
      }
      expect(said).toBeGreaterThan(1000);
      expect(found).toEqual([]);
    });
    it("the December weekends (alert 35318): four To chips, each riding past to 96 St and back", () => {
      const w = alerts.find((x) => x.id === "lmm:planned_work:35318")!;
      const ask = noticeAsk(w, sys, "1");
      expect(ask.overview.map((x) => x.text)).toEqual([
        "Downtown 1 trains skip 125 Street, 116 Street-Columbia University, Cathedral Parkway (110 Street) and 103 Street. Uptown 1 trains still stop there. If you aren't getting on or off at one of these stops, nothing changes for you.",
        // Several stops: where to change is said once here, not after every stop.
        "You can change trains at 137 Street-City College.",
        "When: December 4 to 7, December 11 to 14, and December 18 to 21, Friday 11:45 PM to Monday 5:00 AM.",
      ]);
      expect(chips(ask)).toEqual(["125 St", "116 St", "Cathedral Pkwy", "103 St"]);
      expect(ask.alternative("118", "off").map((x) => x.text)).toEqual([
        "Getting off at Cathedral Parkway (110 Street): your train won't stop there. Stay on to the next stop, 96 Street.",
        "At 96 Street, go to the platform for uptown 1 trains.",
        "Take an uptown 1 train two stops back, to Cathedral Parkway (110 Street).",
      ]);
      for (const id of ask.stops) expect(noticeTrip(ask.alternative(id, "off"), sys)).toBeNull();
    });
    it("the December weekends are a notice of their own (alert 35318), so nothing is lost", () => {
      const weekends = alerts.find((x) => x.id === "lmm:planned_work:35318")!;
      expect(weekends.routes).toContain("1");
      const w = noticeWalk(weekends, sys, "1", null);
      expect(w.steps[0].text).toMatch(/^Downtown 1 trains skip 125 Street, 116 Street-Columbia University, Cathedral Parkway \(110 Street\) and 103 Street\./);
    });
    // The preview's skip walk (docs/design/notice-walks-preview.html), with the stations the MTA names.
    it("getting off at 125 St rides past to 116 St and comes back uptown", () => {
      const w = noticeWalk(a(), sys, "1", { stop: "116", mode: "off" });
      const t = texts(w);
      expect(t.slice(1, 4)).toEqual([
        "Getting off at 125 Street: your train won't stop there. Stay on to the next stop, 116 Street-Columbia University.",
        "At 116 Street-Columbia University, go to the platform for uptown 1 trains.",
        "Take an uptown 1 train one stop back, to 125 Street.",
      ]);
      expect(w.steps[3].map.ride).toEqual({ line: "1", from: "117", to: "116", toward: "uptown" });
      expect(t).toContain("Take the M125 bus to 125 Street on the A, B, C and D.");
      expect(t.some((x) => /^Take to\b/.test(x))).toBe(false);
    });
    it("getting on at 125 St rides uptown to 168 St and comes back downtown", () => {
      const w = noticeWalk(a(), sys, "1", { stop: "116", mode: "on" });
      expect(texts(w).slice(1, 4)).toEqual([
        "Getting on at 125 Street toward downtown: trains that way won't stop for you. Board an uptown 1 train and ride four stops, to 168 Street-Washington Heights.",
        "At 168 Street-Washington Heights, go to the platform for downtown 1 trains.",
        "Then take a downtown 1 train. It goes past 125 Street without stopping.",
      ]);
      expect(w.steps[1].map.ride).toMatchObject({ line: "1", from: "116", to: "112", toward: "uptown" });
    });
  });

  it("walks the shuttle bus with the MTA's corners, and says so when the notice gives none", () => {
    const four = alerts.find((a) => /no \[4\] service between 161 St-Yankee Stadium and Woodlawn/.test(a.text))!;
    const w = noticeWalk(four, sys, "4", { stop: "412", mode: "off" });
    expect(texts(w)).toContain("Getting off at 170 Street: ride the 4 to 161 Street-Yankee Stadium and go up to the street.");
    const bus = w.steps.find((s) => s.map.bus)!;
    expect(bus.map.bus?.[0].shuttle).toBe(true);
    expect(texts(w).some((t) => /^Get off the bus at 170 Street/.test(t))).toBe(true);
  });

  it("says our data cannot tell which entrance is closed, rather than guessing one", () => {
    const e = byText("Enter 5 Av/53 St");
    const w = noticeWalk(e, sys, "E", null);
    expect(texts(w)[0]).toMatch(/^At 5 Avenue\/53 Street: enter 5 Av\/53 St E, F Station at 5 Av only, Madison Av side of station is exit only\. Our map can't show which entrance is closed/);
    expect(w.steps[0].map.entrances).toEqual([{ station: "F12", id: null, state: "closed" }]);
  });

  it("says a notice on several lines once", () => {
    const w = noticeWalk(byText("Uptown [2][3] trains are running with delays"), sys, "2", null);
    expect(texts(w)).toEqual(["Uptown 2 and 3 trains are delayed near 14 Street."]);
  });
});

describe("notices as the phone keeps them", () => {
  // The 1's shuttle with the MTA's per-station corners, as the live site served it on 2026-11-08 (an older payload
  // with no facts from the server): the phone reads the facts itself.
  const live = JSON.parse(readFileSync("src/features/transit/alertDiagram.fixtures.json", "utf8")) as Record<string, TransitAlert>;
  it("reads an older notice the rules cannot place in the MTA's own words, without its reason", () => {
    // "Dyckman St, Upper Manhattan" matches none of our stations, so the walk does not guess one.
    const w = noticeWalk(live.oneCorners, sys, "1", null);
    expect(w.read).toBe(false);
    expect(w.stops).toEqual([]);
    expect(w.steps[0].text).toMatch(/^No 1 between/);
    expect(w.steps.length).toBeGreaterThan(1);
    for (const s of w.steps) expect(s.text).not.toMatch(/What's happening|Why:/i);
  });

  it("names the skipped stops and both transfers without asking for a destination", () => {
    const ask = noticeAsk(live.aSkip, sys, "A");
    const facts = factsOf(live.aSkip, sys);
    const summary = skipSummary(ask, sys, facts)!;
    expect(skipSummary(ask, sys, { ...facts, advice: facts.advice.slice(1) })).toBeUndefined();
    expect(summary.overview[0].say).toContain("59th Street, Columbus Circle and 125th Street");
    expect(summary.overview.slice(1, 3).flatMap(s => s.named.stations)).toHaveLength(7);
    expect(summary.overview[3].say).toContain("downtown A or D");
    expect(summary.overview[4].say).toContain("downtown A or D");
    const scenes = summary.overview.flatMap(s => s.map.passage ?? []);
    expect(scenes.map(s => s.action)).toEqual(["pass", "pass", "change", "exit", "board", "change"]);
    expect(scenes[3].path).toEqual([...scenes[0].path].reverse());
    expect(scenes[3].count).toBe(7);
    expect(summary.overview.at(-1)?.parts[0].key).toBe("summary.from");
    expect(summary.overview.map(s => s.say).join(" ")).not.toContain("Which station");
    expect(scenes.filter(s => s.accessible).map(s => s.path[s.first])).toEqual(["A15", "A24"]);
    expect(summary.overview.filter(s => s.say.includes("This station is accessible."))).toHaveLength(2);
    expect(accessibleStation("A15", [{ equipment: "Elevator", stops: ["A15N"] }])).toBe(false);
    expect(accessibleStation("A24", [{ equipment: "Escalator", stops: ["A24"] }])).toBe(true);
    expect(scenes[3].duration).toBeLessThan(12000);
    expect(summary.answer("59 St to 86 St")?.[0].say).toContain("59th Street");
    expect(summary.answer("86th Street")?.[1].say).toContain("Get off at 86th Street");
    expect(summary.answer("42 St to 86 St")).toBeUndefined();
    expect(summary.answer("weather")).toBeUndefined();
  });

  it("keeps the D out of the same skip when the MTA only recommends the A (36846)", () => {
    const alert = { ...live.aSkip, id: "lmm:planned_work:36846", description:
      "For service to these stations, take the [A] to 125 St and transfer to a downtown [A].\n\nFor service from these stations, take the [A] to 59 St-Columbus Circle and transfer to an uptown [A]." };
    const summary = skipSummary(noticeAsk(alert, sys, "A"), sys, factsOf(alert, sys))!;
    expect(summary.overview[3].say).toContain("downtown A");
    for (const s of [...summary.overview, ...summary.answer("86 St")!]) expect(s.say).not.toMatch(/\bD\b/);
  });

  it("walks an older notice the rules can read from its text alone", () => {
    const w = noticeWalk(live.aSkip, sys, "A", { stop: "A17", mode: "off" });
    expect(w.read).toBe(true);
    expect(w.steps[1].text).toMatch(/^Getting off at /);
    for (const s of w.steps) expect(missing(s)).toEqual([]);
  });

  it("says when in full words", () => {
    expect(periodWords("Beginning Nov 7, Sat 12:30 AM until Nov 16, Mon 5:00 AM")).toBe("Beginning November 7, Saturday 12:30 AM until November 16, Monday 5:00 AM");
  });
});

describe("sentence patterns", () => {
  it("fills slots and keeps every key's words", () => {
    expect(fill("skip.off", { you: "74 Street-Broadway", next: "82 Street" })).toBe("Getting off at 74 Street-Broadway: your train won't stop there. Stay on to the next stop, 82 Street.");
    for (const [k, v] of Object.entries(PATTERNS)) expect(v, k).not.toMatch(/\bWhy\b|\bbecause\b/);
  });
});

// Owner, 2026-11-29, on "In the Bronx, no [4] service between 161 St-Yankee Stadium and Woodlawn" (alert 36214): follow
// the MTA's plan. The shuttle runs only from Bedford Park Blvd on the D to Woodlawn; between 161 St and Bedford Park
// Blvd-Lehman College riders use nearby D stations.
describe("the 4's Bronx shuttle notice (alert 36214)", () => {
  const a = () => alerts.find((x) => x.id === "lmm:planned_work:36214")!;
  it("says the MTA's plan in the overview", () => {
    expect(noticeAsk(a(), sys, "4").overview.map((x) => x.text)).toEqual([
      "No 4 trains between 161 Street-Yankee Stadium and Woodlawn. If your trip stays off that stretch, nothing changes for you.",
      "4 trains run only between Brooklyn and 161 Street-Yankee Stadium.",
      "Free shuttle buses run only between Bedford Park Boulevard and Woodlawn, stopping at Mosholu Parkway and Bedford Park Boulevard-Lehman College.",
      "Between 161 Street-Yankee Stadium and Bedford Park Boulevard-Lehman College, use the nearby D stations instead.",
      "You can change between 4 and D trains at 161 Street-Yankee Stadium.",
      "You can change between the trains and the shuttle bus at Bedford Park Boulevard.",
      "When: December 4 to 7 and December 11 to 14, Friday 9:30 PM to Monday 5:00 AM.",
    ]);
  });
  it("offers a To chip for each stop on the stretch", () => {
    expect(chips(noticeAsk(a(), sys, "4"))).toEqual(["167 St", "170 St", "Mt Eden Av", "176 St", "Burnside Av", "183 St", "Fordham Rd", "Kingsbridge Rd", "Bedford Park Blvd", "Mosholu Pkwy", "Woodlawn"]);
  });
  it("a stop below Bedford Park Blvd plays the D there and the walk over", () => {
    expect(noticeAsk(a(), sys, "4").alternative("412", "off").map((x) => x.text)).toEqual([
      "Getting off at 170 Street: ride the 4 to 161 Street-Yankee Stadium, the last stop.",
      "There, change to a Norwood-bound D train.",
      "Get off the D at 170 Street. 170 Street is a 5-minute walk west.",
    ]);
    expect(noticeAsk(a(), sys, "4").alternative("410", "off").at(-1)!.text).toBe("Get off the D at 174-175 Streets. 176 Street is a 4-minute walk north.");
  });
  it("Mosholu Pkwy and Woodlawn take the shuttle from its MTA corner at Bedford Park Blvd, never from the stop itself", () => {
    const ask = noticeAsk(a(), sys, "4");
    expect(ask.alternative("402", "off").map((x) => x.text)).toEqual([
      "Getting off at Mosholu Parkway: ride the 4 to 161 Street-Yankee Stadium, the last stop.",
      "There, change to a Norwood-bound D train.",
      "Get off the D at Bedford Park Boulevard and go up to the street.",
      "Take the free shuttle bus from Grand Concourse at Bedford Park Boulevard.",
      "Get off the bus at Mosholu Parkway, at Jerome Avenue at Mosholu Parkway.",
    ]);
    expect(ask.alternative("401", "off").at(-1)!.text).toBe("Get off the bus at Woodlawn, at Jerome Avenue at Bainbridge Avenue.");
    for (const id of ["402", "401"]) expect(ask.alternative(id, "off").some((x) => /from Jerome Avenue at (?:Mosholu Parkway|Bainbridge Avenue)/.test(x.text))).toBe(false);
  });
});

describe("other lines sharing closed stations and paired express advice (#379)", () => {
  it("recommends another line stopping at the same station instead of a distant open stop", () => {
    const bowling = noticeWalk({
      id: "lmm:planned_work:5-4",
      kind: "planned",
      type: "Suspended",
      reroute: false,
      agency: "MTASBWY",
      routes: ["5"],
      text: "No [5] trains between E 180 St and Bowling Green",
      description: "[5] trains run between Eastchester-Dyre Av and E 180 St.",
      stops: ["222", "420"],
      period: "Weekends",
    }, sys, "5", { stop: "420", mode: "off" });
    expect(bowling.steps.map((s) => s.text).join(" ")).toContain("Take the 4 instead.");
    expect(bowling.steps.map((s) => s.text).join(" ")).not.toContain("East 180th Street");
  });

  it("distinguishes going-to vs leaving-from when express advice pairs the same stations", () => {
    const six = noticeWalk({
      id: "lmm:planned_work:6-pair",
      kind: "planned",
      type: "Express",
      reroute: false,
      agency: "MTASBWY",
      routes: ["6"],
      text: "Manhattan-bound [6] trains run express from Parkchester to 3 Av-138 St",
      description: "For service to St Lawrence Av and Morrison Av-Soundview, take the [6] to Hunts Point Av and transfer to a Pelham Bay Park-bound [6]. For service from St Lawrence Av and Morrison Av-Soundview, take a Pelham Bay Park-bound [6] to Parkchester and transfer to a Manhattan-bound [6].",
      stops: ["611", "610"],
      period: "Nights",
    }, sys, "6", null);
    const joined = six.steps.map((s) => s.text).join("\n");
    expect(joined).toContain("Going to ");
    expect(joined).toContain("Leaving ");
  });
});
