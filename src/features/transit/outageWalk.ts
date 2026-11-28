/**
 * An elevator outage told as a walk (plan step 6, `docs/PLAN-notice-walks.md`), ported from the approved prototype
 * (`docs/design/notice-walks-preview.html`, the 161 St–Yankee Stadium walk): what is broken and where, then "if you
 * can use the stairs, nothing changes for you", then "here is the MTA's step-free way around it" and the journey the
 * rider picks ("To the B or D"), its first step saying where it starts ("Step-free from the street to the B or D:").
 * The facts come from `elevatorWalk.ts`, so it works for every live outage. Each step names the elevator to use by
 * corner and street (elevatorCorners.json) and carries it, with everything else it names, for the map (`StepMap`).
 * Where our data lacks something, the words say so. Pure: the server builds the same lines to make their speech
 * ahead (server/features/agent/noticeClips.ts).
 */
import { lineOf } from "@/lib/transit/selectedLine";
import CORNERS from "./elevatorCorners.json";
import { elevatorWalk, type Journey, type Leg, type StationRef } from "./elevatorWalk";
import type { Outage } from "./hooks";
import { stationOf, type StaticSystem } from "./model";
import type { StepMap } from "./walkMap";
import { spoken } from "./walkPatterns";

type Pos = [number, number];
/** The entrance a step points to: its index in `entrances.features`, its place, and whether it is out or to use. */
type Entrance = { id: string; at: Pos; state: "closed" | "use" };
type Step = { text: string; map: StepMap; entrance?: Entrance };
/** One step: what the panel shows, what the voice says, the map, and the entrance it points to (3D and Street view use it). */
type OutageStep = Step & { say: string };
interface OutageWalk {
  /** The journeys a rider can pick; empty when the MTA gives no detour. */
  journeys: Array<{ key: string; label: string }>;
  /** The journey these steps play. */
  journey: string | null;
  steps: OutageStep[];
  /** Everything the walk names, for the map to frame once the last step is said. */
  overview: StepMap;
}

const COMPASS: Record<string, string> = { NE: "northeast", NW: "northwest", SE: "southeast", SW: "southwest" };
const NUMBER = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const corners: Record<string, { streets: string[]; corner: string | null } | undefined> = CORNERS;

const or = (list: string[], word = "or") => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} ${word} ${list.at(-1)}`);
const and = (list: string[]) => or(list, "and");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Lower-case a sentence's first word for the middle of another, never a name ("Woodlawn-bound"). */
const lower = (s: string) => (/^(?:Take|Walk|Leave|Use|See|Contact|Change|Exit|Get|Cross|Follow|Enter|Go|Ride|Travel|Proceed|Head|Show|From)\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
/** "an M7", "an uptown A", "a Mott Haven-bound Bx1": a letter said on its own takes "an" when it sounds like one. */
const a = (word: string) => (/^[aeiou]/i.test(word) || /^(?:[AEFHILMNORSX](?![a-z])|8|11|18(?!\d))/.test(word) ? "an" : "a");
/** The MTA's "Ave" as the prototype writes it: "161 St and River Av". */
const street = (s: string) => s.replace(/\bAve\b\.?/g, "Av").replace(/\bAvenue\b/g, "Av").replace(/\bStreet\b/g, "St").replace(/\s*\/\s*/g, " and ").replace(/\s+/g, " ").trim();
const lineWords = (lines: string[]) => or([...new Set(lines.map(lineOf))]);
const nameOf = (r: StationRef) => (r.match.status === "found" ? r.match.name : r.name);
const idOf = (r: StationRef | null | undefined) => (r?.match.status === "found" ? r.match.ids[0] : null);
const stopsWord = (lines: string[]) => `the ${and(lines)} ${lines.length > 1 ? "stop" : "stops"}`;

/** "about 1 AM" today, "Monday about 3 AM" this week, "on December 31" later, in New York time; "" with no return time. */
function backWhen(to: number | undefined, nowS: number): string {
  if (!to) return "";
  const d = new Date(to * 1000);
  const ny = (x: Date, o: Intl.DateTimeFormatOptions) => x.toLocaleString("en-US", { timeZone: "America/New_York", ...o });
  const hour = ny(d, { hour: "numeric", minute: "2-digit" }).replace(":00", "");
  const day = (x: Date) => ny(x, { year: "numeric", month: "numeric", day: "numeric" });
  if (day(d) === day(new Date(nowS * 1000))) return `about ${hour}`;
  if (to > nowS && to - nowS < 6 * 86_400) return `${ny(d, { weekday: "long" })} about ${hour}`;
  return `on ${ny(d, { month: "long", day: "numeric" })}`;
}

/** One level of the station, in a few words: "B/D mezzanine" is the B and D level; the 4 platforms both ways. */
function levelWords(part: string): string {
  const t = part.replace(/\s+for\s+.*$/i, "").replace(/\.$/, "").trim();
  const lines = [...new Set(t.match(/(?<![\w-])(?:[1-7]|[B-GJLMNQRWZ]|A(?=\/|\s+platform|\s+mezzanine))(?![\w-])/g) ?? [])];
  const ways = part.match(/\b[\w-]+-bound\b|\b(?:uptown|downtown)\b/gi) ?? [];
  if (/platform/i.test(part)) {
    if (lines.length && (ways.length >= 2 || /both directions|platforms/i.test(part))) return `the ${and(lines)} platforms`;
    if (lines.length && ways.length === 1) return `the ${ways[0]} ${and(lines)} platform`;
    if (ways.length === 1) return `the ${ways[0]} platform`;
    return /mezzanine/i.test(t) && !/^.*platform/i.test(t) ? "the mezzanine" : "the platform";
  }
  if (/mezzanine/i.test(t)) return lines.length ? `the ${and(lines)} level` : `the ${t.toLowerCase().replace(/\s+level$/, "")}`;
  return `the ${t.charAt(0).toLowerCase()}${t.slice(1)}`;
}

/** The elevator entrance at a place, said by corner and street when our corner table knows it. */
function elevatorAt(at: Pos): string {
  const c = corners[`${at[0]},${at[1]}`];
  if (!c) return "the elevator";
  return c.corner ? `the elevator at the ${COMPASS[c.corner]} corner of ${c.streets[0]} and ${c.streets[1]}` : `the elevator at ${c.streets[0]} and ${c.streets[1]}`;
}

/** The corner table's corner as a bearing, so a station's two elevator entrances can be told apart (231 St). */
const CENTRE: Record<string, number> = { NE: 45, SE: 135, SW: 225, NW: 315 };
function tableBearing(at: Pos): number | null {
  const c = corners[`${at[0]},${at[1]}`]?.corner;
  return c ? CENTRE[c] : null;
}

/** What one station of the detour offers a rider who needs an elevator; its entrances go on the map. */
function arrive(r: StationRef): { words: string; ents: Entrance[]; station: string | null } {
  const m = r.match;
  if (m.status === "found" && m.elevators.length) {
    return { words: `use ${elevatorAt(m.elevators[0].at)}`, ents: m.elevators.map((e) => ({ id: String(e.index), at: e.at, state: "use" as const })), station: m.ids[0] };
  }
  if (m.status === "found") return { words: `our data has no elevator entrance at ${m.name}`, ents: [], station: m.ids[0] };
  if (m.status === "not-in-data") return { words: `${r.name} is not a subway station in our data`, ents: [], station: null };
  return { words: `our data has more than one ${r.name}, so the map can't show which`, ents: [], station: null };
}

/** Our station for the outage: the stop with an elevator entrance first (161 St's lies under the B/D stop). */
function ownStation(list: Outage[], sys: StaticSystem): string | null {
  const ids = [...new Set(list.flatMap((o) => o.stops.map((s) => stationOf("subway", s))))].filter((id) => sys.stations.features.some((f) => f.properties.id === id));
  const withLift = ids.find((id) => (sys.entrances?.features ?? []).some((f) => /elevator/i.test(f.properties.kind) && String(f.properties.id).split(/;\s*/).includes(id)));
  return withLift ?? ids[0] ?? null;
}

/** A journey's place to go, for its chip and its first step: "the B or D", "the 4", "the street", "Manhattan"; null when the MTA names none. */
function destOf(j: Journey): string | null {
  const g = (j.goal ?? "").replace(/\s+(?:service|stations?|trains?)\b.*$/i, "").trim();
  if (/street level|^exit|^the street/i.test(g)) return "the street";
  if (/^manhattan/i.test(g) || /reduced.fare/i.test(g)) return "Manhattan";
  const lines = g.replace(/\b[\w-]+-bound\b/gi, "").match(/(?<![\w-])(?:[1-7]|[A-GJLMNQRWZ])(?![\w-])/g);
  if (lines?.length) return `the ${or([...new Set(lines)])}`;
  if (g) return g.replace(/^the\s+/i, "");
  return null;
}
const START: Record<string, string> = { street: "From the street", train: "On the train", platform: "From the platform", mezzanine: "From the mezzanine" };

/** Rail at a Reduced-Fare discount (Metro-North, the LIRR): a ride on no subway line. */
const rail = (j: Journey) => j.legs.some((l) => l.kind === "ride" && !l.lines.length);

/** One bus leg in words: "a Riverdale-bound Bx1 or a Kingsbridge Heights-bound Bx2 to Tremont Av". */
function busWords(bus: Extract<Leg, { kind: "bus" }>): string {
  const each = bus.routes.map((r, k) => {
    const t = bus.towards[k] ?? null;
    return t ? `${a(t)} ${t} ${r}` : `${a(r)} ${r}`;
  });
  // "a Mott Haven-bound Bx1 or Bx2": one direction for both when the MTA gives it once.
  const named = bus.towards.filter(Boolean).length === 1 && bus.towards[0] ? `${a(bus.towards[0])} ${bus.towards[0]} ${or(bus.routes)}` : or(each);
  const to = bus.stations.length === 1 && (!bus.to || /^the\b/i.test(bus.to)) ? nameOf(bus.stations[0]) : bus.to ? street(bus.to) : "";
  return `${named}${to ? ` to ${to}` : ""}`;
}

/** The steps of one journey, grouped as the prototype tells them. */
function journeySteps(j: Journey, own: string | null, streetOut: boolean, dest: string | null): Step[] {
  const out: Step[] = [];
  let cur = own;
  const fare = j.legs.some((l) => l.kind === "note" && /reduced.fare/i.test(l.text));
  // "Use elevators to transfer to a Manhattan-bound E": the ride after it says it.
  const legs = j.legs.filter((l, k) => !(l.kind === "note" && /reduced.fare|must present|conductor|also available/i.test(l.text)) && l.kind !== "agent" && !(l.kind === "elevator" && j.legs[k + 1]?.text === l.text));
  const firstLines = j.legs.find((l): l is Extract<Leg, { kind: "ride" }> => l.kind === "ride" && l.lines.length > 0)?.lines ?? [];
  let i = 0;
  while (i < legs.length) {
    const first = out.length === 0;
    const parts: string[] = [];
    const map: StepMap = { stations: cur ? [cur] : [], lines: [] };
    let entrance: Entrance | undefined;
    // Arriving at a station: say which elevator to use there, and put it on the map.
    const reach = (r: StationRef | null | undefined) => {
      if (!r) return "";
      const got = arrive(r);
      if (got.station) { map.stations.push(got.station); cur = got.station; }
      if (got.ents.length) { (map.entrances ??= []).push(...got.ents.map((e) => ({ station: got.station ?? "", ...e }))); entrance ??= got.ents[0]; }
      return got.words;
    };
    const l = legs[i];
    if (l.kind === "ride") {
      const to = l.to ?? l.from;
      const exit = legs[i + 1]?.kind === "exit";
      const lw = l.lines.length ? lineWords(l.lines) : "";
      const from = cur;
      if (!l.lines.length) parts.push(fare ? `show your Reduced-Fare card to the conductor and ride ${a(l.toward ?? "train")} ${l.toward ? `${l.toward} ` : ""}train at no extra cost` : `take ${a(l.toward ?? "train")} ${l.toward ? `${l.toward} ` : ""}train`);
      else if (l.to) parts.push(`ride ${l.toward ? `${a(l.toward)} ${l.toward}` : "the"} ${lw} to ${nameOf(l.to)}`);
      else if (l.from) parts.push(`take the ${lw} at ${nameOf(l.from)}`);
      else parts.push(`take ${l.toward ? `${a(l.toward)} ${l.toward}` : "the"} ${lw}`);
      map.lines.push(...l.lines.map(lineOf));
      if (to) {
        const w = reach(to);
        // Leaving at a station with an elevator: by that elevator ("leave the station by the elevator at …").
        parts.push(exit ? (w.startsWith("use ") ? `and leave the station by ${w.slice(4)}` : `and leave the station. ${cap(w)}`) : `. There, ${w}`);
      }
      if (l.lines[0] && from && idOf(to) && from !== idOf(to)) map.ride = { line: lineOf(l.lines[0]), from, to: idOf(to)!, toward: l.toward };
      i += exit ? 2 : 1;
    } else if (l.kind === "walk" || l.kind === "bus" || l.kind === "exit") {
      if (l.kind === "exit") { parts.push("leave the station"); i++; }
      // Walks, then the bus they lead to; the first step carries its walk alone, as the prototype does.
      const walks: Array<Extract<Leg, { kind: "walk" }>> = [];
      while (legs[i]?.kind === "walk") walks.push(legs[i++] as Extract<Leg, { kind: "walk" }>);
      walks.forEach((w, k) => {
        let t = w.text.replace(/^(?:proceed|travel|go|head|continue)\b/i, "walk");
        if (k) t = t.replace(/^walk\s+/i, "");
        const target = w.station ?? walks.find((x) => x.station)?.station ?? null;
        if (/to the station$/i.test(t) && target) t = t.replace(/the station$/i, `the ${nameOf(target)} station`);
        parts.push(k ? `, then ${t}` : parts.length ? `, then ${lower(t)}` : t);
        const to = idOf(w.station);
        if (to && cur && to !== cur) { (map.walk ??= []).push({ from: cur, to }); map.stations.push(to); cur = to; }
      });
      const bus = legs[i]?.kind === "bus" && !(first && walks.length) ? (legs[i] as Extract<Leg, { kind: "bus" }>) : null;
      if (bus) {
        i++;
        const start = cur;
        const from = bus.from ? cap(street(bus.from)) : "";
        parts.push(parts.length ? `and take ${busWords(bus)}` : from ? `from ${from}, take ${busWords(bus)}` : `take ${busWords(bus)}`);
        const lines = [...new Set(bus.stations.flatMap((s) => s.lines))];
        const stopIds: string[] = [];
        if (bus.stations.length > 1) {
          parts.push(`. Get off for ${or(bus.stations.map(nameOf))}${lines.length ? `, where ${stopsWord(lines)}` : ""}`);
          const said: string[] = [];
          for (const s of bus.stations) {
            const w = reach(s);
            if (idOf(s)) stopIds.push(idOf(s)!);
            said.push(w.startsWith("use ") ? `At ${nameOf(s)}, ${w}.` : `${cap(w)}.`);
          }
          parts.push(`. ${said.join(" ")}`);
        } else if (bus.stations.length === 1) {
          const s = bus.stations[0];
          if (lines.length) parts.push(`, where ${stopsWord(lines)}`);
          const w = reach(s);
          if (idOf(s)) stopIds.push(idOf(s)!);
          parts.push(`. There, ${w}`);
        }
        map.bus = bus.routes.map((route) => ({ route, shuttle: false, stops: [...(start ? [{ station: start, corner: bus.from }] : []), ...stopIds.map((station) => ({ station, corner: null }))] }));
        // A bus to a corner, then a train there, is one step: "…to East 149 St, then the 4 at 149 St–Hostos".
        const next = legs[i];
        if (next?.kind === "ride" && next.from && !next.to) {
          i++;
          parts.push(`, then the ${lineWords(next.lines)} at ${nameOf(next.from)}`);
          map.lines.push(...next.lines.map(lineOf));
          parts.push(`. There, ${reach(next.from)}`);
        }
      } else if (!walks.length && l.kind !== "exit") {
        // A bus that opens the walk's first step after a walk waits for the next step; anything else moves on.
        i++;
      }
    } else if (l.kind === "transfer") {
      parts.push(`change at ${or(l.at.map(nameOf))}${rail(j) ? " for the subway" : ""}`);
      for (const r of l.at) { const id = idOf(r); if (id) map.stations.push(id); }
      const unknown = l.at.filter((r) => r.match.status !== "found");
      if (unknown.length) parts.push(`. ${cap(and(unknown.map((r) => arrive(r).words)))}`);
      i++;
    } else {
      parts.push(l.text.replace(/\.$/, ""));
      i++;
    }
    let text = parts.join(" ").replace(/\s+([.,:])/g, "$1").replace(/\.(?:\s*\.)+/g, ".").replace(/,\s*,/g, ",").trim();
    if (!text) continue;
    if (first) {
      const line = firstLines.length ? lineWords(firstLines) : "";
      const from = j.start === "train" ? (dest === "the street" && line ? `the ${line} platform` : line ? `${a(line)} ${line} train` : "the train")
        : j.start === "platform" ? "the platform" : j.start === "mezzanine" ? "the mezzanine" : "the street";
      const why = j.start === "street" && streetOut ? " the street elevator is out, so you can't get down to the trains here." : "";
      const railWay = rail(j) && fare ? " With a Reduced-Fare card, Metro-North is a step-free way instead." : "";
      const head = dest === "Manhattan" ? `Heading to Manhattan from ${from}:` : dest ? `Step-free from ${from} to ${dest}:` : `Step-free from ${from}:`;
      text = `${head}${why}${railWay} ${why || railWay ? cap(text) : lower(text)}`;
    } else text = cap(text);
    out.push({ text: /[.!?]$/.test(text) ? text : `${text}.`, map: { ...map, stations: [...new Set(map.stations)], lines: [...new Set(map.lines)] }, ...(entrance ? { entrance } : {}) });
  }
  return out;
}

/** Every elevator out at one station: the journeys a rider can pick and the steps of the one picked. */
export function outageWalk(list: Outage[], sys: StaticSystem, pick: string | null, nowS = Date.now() / 1000): OutageWalk | null {
  const elevators = list.filter((o) => o.equipment === "Elevator");
  if (!elevators.length) return null;
  const own = ownStation(elevators, sys);
  const station = elevators[0].station;
  const walks = elevators.map((o) => ({ o, w: elevatorWalk(o, sys, { bearingOf: tableBearing }) }));
  const streetOut = walks.some(({ w }) => w.where === "street");

  // One journey per place to go. With the street elevator out, riders start on the street: its detours win.
  const byDest = new Map<string, { key: string; j: Journey; street: boolean }>();
  for (const { o, w } of walks) {
    w.journeys.forEach((j, i) => {
      const dest = destOf(j) ?? START[j.start ?? "street"];
      const had = byDest.get(dest);
      const fromStreet = w.where === "street";
      if (!had || (fromStreet && !had.street)) byDest.set(dest, { key: `${o.id}:${i}`, j, street: fromStreet });
    });
  }
  // The street first, Manhattan by rail last, the trains between in the MTA's order (as the prototype lists them).
  const rank = (d: string) => (d === "the street" ? 0 : d === "Manhattan" ? 2 : 1);
  const journeys = [...byDest.entries()].sort(([x], [y]) => rank(x) - rank(y)).map(([dest, v]) => {
    const to = Object.values(START).includes(dest) ? null : dest;
    return { ...v, dest: to, label: to ? `To ${to}` : dest };
  });
  const chosen = journeys.find((x) => x.key === pick) ?? journeys[0] ?? null;

  // Step one: what is broken and where, and when it should be back.
  const parts = walks.map(({ o, w }) => {
    const when = backWhen(o.to, nowS);
    if (w.where === "inside") {
      const [from, to] = o.serving.split(/\s+to\s+/i);
      return { street: false, what: to ? `between ${levelWords(from)} and ${levelWords(to)}` : levelWords(o.serving), when };
    }
    const c = w.corner && w.corner.streets.length >= 2 ? `at the ${COMPASS[w.corner.corner]} corner of ${street(w.corner.streets[0])} and ${street(w.corner.streets[1])}` : "";
    return { street: true, what: c, when };
  });
  let intro: string;
  if (parts.length > 1) {
    intro = `${NUMBER[parts.length] ?? parts.length} elevators are out at ${station}.`;
    parts.forEach((p, k) => {
      const who = p.street ? `The street elevator${p.what ? `, ${p.what},` : ""}` : `${k ? "The one" : "The elevator"} ${p.what}`;
      intro += p.when ? ` ${who} should be back ${p.when}.` : ` ${who} has no return time yet.`;
    });
  } else {
    const p = parts[0];
    intro = p.street ? `The street elevator at ${station}${p.what ? `, ${p.what},` : ""} is out.` : `The elevator ${p.what} at ${station} is out.`;
    if (p.when) intro += ` It should be back ${p.when}.`;
  }
  const unplaced = walks.filter(({ w }) => w.where === "street" && w.entrance.status !== "matched");
  if (unplaced.length) intro += unplaced.some(({ w }) => w.entrance.status === "unsure") ? " Our data has more than one elevator entrance here, so the map can't show which one is out." : " Its entrance is not in our data.";

  const brokenEnt: Entrance[] = walks.flatMap(({ w }) => (w.entrance.status === "matched" ? [{ id: String(w.entrance.entrance.index), at: w.entrance.entrance.at, state: "closed" as const }] : []));
  const broken: StepMap = { stations: own ? [own] : [], lines: [], entrances: brokenEnt.map((e) => ({ station: own ?? "", ...e })) };
  // The station's stairs, as usual: drawn with the stairs step.
  const stairs = own ? (sys.entrances?.features ?? []).flatMap((f, k) => (/stair/i.test(f.properties.kind) && String(f.properties.id).split(/;\s*/).includes(own) ? [{ station: own, id: String(k), at: f.geometry.coordinates as Pos, state: "use" as const }] : [])) : [];
  const steps: Step[] = [
    { text: intro, map: broken, entrance: brokenEnt[0] },
    { text: "If you can use the stairs, nothing changes for you.", map: { ...broken, entrances: [...(broken.entrances ?? []), ...stairs] }, entrance: brokenEnt[0] },
  ];
  if (!chosen) steps.push({ text: "The MTA gives no step-free way around it.", map: broken });
  else {
    steps.push({ text: "If you need an elevator, here is the MTA's step-free way around it.", map: broken, entrance: brokenEnt[0] });
    steps.push(...journeySteps(chosen.j, own, streetOut, chosen.dest));
  }
  const all = steps.map((s) => s.map);
  const overview: StepMap = {
    stations: [...new Set(all.flatMap((m) => m.stations))],
    lines: [...new Set(all.flatMap((m) => m.lines))],
    entrances: [...(broken.entrances ?? []), ...all.slice(3).flatMap((m) => m.entrances ?? [])],
  };
  return {
    journeys: journeys.map(({ key, label }) => ({ key, label })),
    journey: chosen?.key ?? null,
    steps: steps.map((s) => ({ text: s.text, say: spoken(s.text), map: s.map, ...(s.entrance ? { entrance: s.entrance } : {}) })),
    overview,
  };
}

/** Every line any journey of this outage can say, as spoken: the server makes these ahead. Pure. */
export function outageWalkLines(list: Outage[], sys: StaticSystem, nowS = Date.now() / 1000): string[] {
  const first = outageWalk(list, sys, null, nowS);
  if (!first) return [];
  const out = new Set(first.steps.map((s) => s.say));
  for (const j of first.journeys.slice(1)) for (const s of outageWalk(list, sys, j.key, nowS)?.steps ?? []) out.add(s.say);
  return [...out];
}

/** The outage notices the line panel can show: per line, every unit out at one station, grouped as lineNotices.ts does. Pure. */
export function outageGroups(outages: Outage[]): Outage[][] {
  const out = new Map<string, Outage[]>();
  for (const route of new Set(outages.flatMap((o) => o.routes.map(lineOf)))) {
    const seen = new Set<string>();
    const byStation = new Map<string, Outage[]>();
    for (const o of outages) {
      if (!o.routes.some((r) => lineOf(r) === route) || seen.has(o.id)) continue;
      seen.add(o.id);
      byStation.set(o.station, [...(byStation.get(o.station) ?? []), o]);
    }
    for (const list of byStation.values()) out.set(list.map((o) => o.id).join(","), list);
  }
  return [...out.values()];
}
