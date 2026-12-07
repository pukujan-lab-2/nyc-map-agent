/**
 * An elevator outage told as a walk (plan step 6, `docs/PLAN-notice-walks.md`), ported from the approved prototype
 * (`docs/design/notice-walks-preview.html`, the 161 St–Yankee Stadium walk): what is broken and where, then "if you
 * can use the stairs, nothing changes for you", then "here is the MTA's step-free way around it" and the journey the
 * rider picks ("To the B or D"), its first step saying where it starts ("Step-free from the street to the B or D:").
 * The facts come from `elevatorWalk.ts`, so it works for every live outage. Each step names the elevator to use by
 * corner and street (entranceCorners.json) and carries it, with everything else it names, for the map (`StepMap`).
 * Where our data lacks something, the words say so. Pure: the server builds the same lines to make their speech
 * ahead (server/features/agent/noticeClips.ts).
 */
import { metres } from "@/lib/map/mapRead";
import { formatStationName } from "@/lib/streetName";
import { lineOf } from "@/lib/transit/selectedLine";
import CORNERS from "./entranceCorners.json";
import { elevatorWalk, mtaCorner, type ElevatorWalk, type Journey, type Leg, type StationRef } from "./elevatorWalk";
import type { Outage } from "./hooks";
import { stationOf, type StaticSystem } from "./model";
import type { StepMap } from "./walkMap";
import { spoken } from "./walkPatterns";

type Pos = [number, number];
/** The entrance a step points to: its index in `entrances.features`, its place, and whether it is out or to use. */
type Entrance = { id: string; at: Pos; state: "closed" | "use" };
/** A place a trip leg starts or ends: a station, a street corner in the MTA's words, or an entrance in our data. */
type TripPlace = { name: string; station?: string; entrance?: { id: string; at: Pos } };
/**
 * One leg of a detour, for the 3D and Street trip player (the notice-walk-views session): enough to rebuild the trip,
 * not only to say it. `rail` is Metro-North or the LIRR. `elevator` is the entrance to use going in or out.
 */
export type TripLeg =
  | { kind: "walk"; from: TripPlace; to: TripPlace }
  | { kind: "bus"; routes: Array<{ route: string; toward: string | null }>; board: TripPlace; alight: TripPlace[] }
  | { kind: "ride"; lines: string[]; toward: string | null; from: TripPlace; to: TripPlace }
  | { kind: "rail"; toward: string | null; to: TripPlace[] }
  | { kind: "elevator"; station: string; entrance: { id: string; at: Pos } | null; way: "in" | "out" };
type Step = { text: string; map: StepMap; entrance?: Entrance; legs?: TripLeg[] };
/** One step: what the panel shows, what the voice says, the map, and the entrance it points to (3D and Street view use it). */
export type OutageStep = Step & {
  say: string;
  /** Which detour of the step-free walk this step belongs to (0, 1, …), so each can be played as its own trip. */
  part?: number;
  /** Where that detour starts when it starts on the street: the broken elevator. */
  from?: Pos;
};
/**
 * One answer the rider can pick: either the steps it plays (and, for a detour, its whole trip as legs) or a next
 * question ("I need step-free" asks "Where are you going, step-free?").
 */
interface OutageChoice { key: string; label: string; steps?: OutageStep[]; trip?: TripLeg[]; ask?: OutageAsk }
/** `again`: what is asked once a picked way has played; null offers the others with nothing said ("Going in", then "Coming out"). */
export interface OutageAsk { say: OutageStep; choices: OutageChoice[]; again?: null }
interface OutageWalk {
  /** Played first: what is out and where, and who it does not touch. */
  overview: OutageStep[];
  /**
   * Then the prototype's ask step (docs/design/notice-ask-preview.html): "Where are you going?", the choices as
   * chips, and only the picked one plays; "Anywhere else?" after it. Null when there is nothing to pick.
   */
  ask: OutageAsk | null;
  /** Said after a picked answer's steps: "Anywhere else?", with the same choices. */
  again: OutageStep;
  /** Everything the walk names, for the map to frame once a part ends. */
  whole: StepMap;
}

const COMPASS: Record<string, string> = { NE: "northeast", NW: "northwest", SE: "southeast", SW: "southwest" };
const NUMBER = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const corners: Record<string, { streets: string[]; corner: string | null } | undefined> = CORNERS;

const or = (list: string[], word = "or") => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} ${word} ${list.at(-1)}`);
const and = (list: string[]) => or(list, "and");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Lower-case a sentence's first word for the middle of another, never a name ("Woodlawn-bound"). */
const lower = (s: string) => (/^(?:Take|Walk|Leave|Use|See|Contact|Change|Exit|Get|Cross|Follow|Enter|Go|Ride|Travel|Proceed|Head|Show|From|To|If|Ask)\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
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
/** One end of an elevator or escalator that is the street: a corner, "Street (…)", or street names with no level. */
const LEVEL = /mezzanine|platform|landing|concourse|level|bridge|passageway|control area/i;
function isStreetEnd(p: string): boolean {
  return Boolean(mtaCorner(p)) || /^\s*street\b/i.test(p) || (!LEVEL.test(p) && /\b(?:St|Ave?|Av|Blvd|Plaza|Sq|Pl|Rd)\b/.test(p));
}

/**
 * The MTA's station parts in words riders use (owner, 2026-11-29: "intermediate landing" and "mezzanine" mean
 * nothing to a rider): the mezzanine is where the fare gates are, an upper or lower mezzanine is a level.
 */
function plainLevel(w: string): string {
  return w
    .replace(/^the (?:main )?mezzanine$/i, "the fare gates")
    // "intemediate" is the MTA's own spelling at Herald Sq.
    .replace(/^the inte(?:rm|m)ediate (?:landing|mezzanine|level)$/i, "the middle level")
    .replace(/^the path (?:mezzanine|level)$/i, "the PATH level")
    .replace(/^the (\S+) mezzanine$/i, "the $1 level")
    .replace(/^the landing$/i, "the middle level");
}
const levelWords = (part: string) => plainLevel(rawLevelWords(part));

function rawLevelWords(part: string): string {
  if (/^\s*(?:the\s+)?street\.?\s*$/i.test(part)) return "the street";
  // "42 St (between Park Ave & Lexington Ave)" is the street, said as it is; "mezzanine (Sutphin Blvd & Archer Ave)" is the mezzanine.
  if (isStreetEnd(part) && !mtaCorner(part)) return street(part.replace(/\.$/, "").replace(/\s*&\s*/g, " and "));
  const t = part.replace(/\s+for\s+.*$/i, "").replace(/\s*\([^)]*\)/g, "").replace(/\.$/, "").trim();
  const lines = [...new Set(t.match(/(?<![\w-])(?:[1-7]|[B-GJLMNQRWZ]|A(?=\/|\s+platform|\s+mezzanine))(?![\w-])/g) ?? [])];
  // "Woodlawn-bound", "Jamaica 179 St-bound", "uptown".
  const ways = part.match(/(?:[A-Z0-9][\w.]*\s+){0,3}[\w-]+-bound\b|\b(?:uptown|downtown)\b/g) ?? [];
  if (/platform/i.test(part)) {
    if (lines.length && (ways.length >= 2 || /both directions|platforms/i.test(part))) return `the ${and(lines)} platforms`;
    if (lines.length && ways.length === 1) return `the ${ways[0]} ${and(lines)} platform`;
    if (ways.length === 1) return `the ${ways[0]} platform`;
    return /mezzanine/i.test(t) && !/^.*platform/i.test(t) ? "the mezzanine" : "the platform";
  }
  if (/mezzanine/i.test(t)) return lines.length ? `the ${and(lines)} level` : `the ${t.toLowerCase().replace(/\s+level$/, "")}`;
  // A level word is lower-cased ("the intermediate landing"); a place keeps its name ("Peter Minuit Plaza").
  return /^(?:Upper|Lower|Intermediate|Main|Transfer|Street|Landing|Concourse)\b/.test(t) ? `the ${t.charAt(0).toLowerCase()}${t.slice(1)}` : /^[A-Z]/.test(t) ? t : `the ${t}`;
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
  // What our data lacks is left out: riders hear what to do, never what the map can't show (owner, 2026-11-29).
  if (m.status === "found") return { words: "", ents: [], station: m.ids[0] };
  return { words: "", ents: [], station: null };
}

/** Our station for the outage: the stop with an elevator entrance first (161 St's lies under the B/D stop). */
function ownStation(list: Outage[], sys: StaticSystem): string | null {
  const ids = [...new Set(list.flatMap((o) => o.stops.map((s) => stationOf("subway", s))))].filter((id) => sys.stations.features.some((f) => f.properties.id === id));
  const lift = (id: string) => (sys.entrances?.features ?? []).some((f) => /elevator/i.test(f.properties.kind) && String(f.properties.id).split(/;\s*/).includes(id));
  // In a complex, the stop of the lines the elevator is for: 42 St's A, C and E, not Times Sq's 1, 2 and 3.
  const lines = new Set(list.flatMap((o) => linesOf(o.serving)));
  const serves = (id: string) => !lines.size || String(sys.stations.features.find((f) => f.properties.id === id)?.properties.routes ?? "").split(/[\s,]+/).some((r) => lines.has(r));
  return ids.find((id) => serves(id) && lift(id)) ?? ids.find(serves) ?? ids.find(lift) ?? ids[0] ?? null;
}

/** A journey's place to go, for its chip and its first step: "the B or D", "the 4", "the street", "Manhattan"; null when the MTA names none. */
function destOf(j: Journey): string | null {
  const g = (j.goal ?? "").replace(/\s+(?:service|stations?|trains?)\b.*$/i, "").trim();
  if (/street level|^exit|^the street/i.test(g)) return "the street";
  if (/^manhattan/i.test(g) || /reduced.fare/i.test(g)) return "Manhattan";
  const lines = g.replace(/\b[\w-]+-bound\b/gi, "").match(/(?<![\w-])(?:[1-7]|[A-GJLMNQRWZ])(?![\w-])/g);
  if (lines?.length) return `the ${or([...new Set(lines)])}`;
  // "uptown and Queens-bound" names trains, not a place.
  if (/-bound\b|\b(?:uptown|downtown)\b/i.test(g)) return `the ${g.replace(/^the\s+/i, "")} trains`;
  if (g) return g.replace(/^the\s+/i, "");
  return null;
}

/**
 * Where a detour the MTA heads only "If you are on the street" goes: the elevator's other end. A street elevator
 * takes the street to the trains (or the one platform it serves); from below, it is the way to the street.
 */
function otherEnd(o: Outage, start: Journey["start"]): string | null {
  const [a, b] = o.serving.replace(/\.$/, "").split(/\s+to\s+/i);
  if (!start || !b) return null;
  const word = (p: string) => (isStreetEnd(p) ? "the street" : levelWords(p));
  const ends = [word(a), word(b)];
  if (start === "street") {
    const below = ends.find((e) => e !== "the street");
    return !below || !/platform/.test(below) ? "the trains" : below;
  }
  if (ends.includes("the street")) return "the street";
  const here = start === "train" ? "platform" : start;
  return ends.find((e) => !e.includes(here)) ?? null;
}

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
/** Where a detour station puts the rider: the station, by its first elevator entrance when our data has one. */
function placeOf(r: StationRef): TripPlace {
  const m = r.match;
  const e = m.status === "found" ? m.elevators[0] : undefined;
  return { name: nameOf(r), ...(m.status === "found" ? { station: m.ids[0] } : {}), ...(e ? { entrance: { id: String(e.index), at: e.at } } : {}) };
}

/**
 * One detour's steps. `head` opens its first step ("Going in:", "Coming out:", "Changing to the B or D:"); null
 * leaves it plain. `skip` drops legs the rider has already done (the 44 St elevator up to the street, at 42 St).
 */
function journeySteps(j: Journey, own: string | null, head: string | null, start: TripPlace, skip = 0): Step[] {
  const out: Step[] = [];
  let cur = own;
  let here = start;
  const fare = j.legs.some((l) => l.kind === "note" && /reduced.fare/i.test(l.text));
  // "Use elevators to transfer to a Manhattan-bound E": the ride after it says it.
  const legs = j.legs.slice(skip).filter((l, k) => !(l.kind === "note" && /reduced.fare|must present|conductor|also available/i.test(l.text)) && l.kind !== "agent" && !(l.kind === "elevator" && j.legs[skip + k + 1]?.text === l.text));
  let i = 0;
  while (i < legs.length) {
    const first = out.length === 0;
    const parts: string[] = [];
    const map: StepMap = { stations: cur ? [cur] : [], lines: [] };
    let entrance: Entrance | undefined;
    const trip: TripLeg[] = [];
    const go = (to: TripPlace) => { trip.push({ kind: "walk", from: here, to }); here = to; };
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
      if (!l.lines.length) trip.push({ kind: "rail", toward: l.toward, to: [] });
      else if (to) { const there = placeOf(to); trip.push({ kind: "ride", lines: l.lines.map(lineOf), toward: l.toward, from: here, to: { name: there.name, ...(there.station ? { station: there.station } : {}) } }); here = there; }
      if (to && exit && here.station) trip.push({ kind: "elevator", station: here.station, entrance: here.entrance ?? null, way: "out" });
      if (to) {
        const w = reach(to);
        // Leaving at a station with an elevator: by that elevator ("leave the station by the elevator at …").
        parts.push(exit ? (w.startsWith("use ") ? `and leave the station by ${w.slice(4)}` : `and leave the station${w ? `. ${cap(w)}` : ""}`) : w ? `. There, ${w}` : "");
      }
      if (l.lines[0] && from && idOf(to) && from !== idOf(to)) map.ride = { line: lineOf(l.lines[0]), from, to: idOf(to)!, toward: l.toward };
      i += exit ? 2 : 1;
    } else if (l.kind === "walk" || l.kind === "bus" || l.kind === "exit") {
      if (l.kind === "exit") {
        // Skip bare "leave the station" when the very next leg already says "Use elevator to exit station".
        const nextIsExit = legs[i + 1]?.kind === "elevator" && /\bexit\b/i.test(legs[i + 1].text);
        if (!nextIsExit) parts.push("leave the station");
        i++;
      }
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
        // "Walk south on River Av to 157 St" goes to 157 St; "…then west to the station" reaches the station.
        go(w.station && (!w.to || nameOf(w.station).startsWith(w.to)) ? placeOf(w.station) : { name: w.to ? street(w.to) : "the street" });
        if (to && cur && to !== cur) { (map.walk ??= []).push({ from: cur, to }); map.stations.push(to); cur = to; }
      });
      const bus = legs[i]?.kind === "bus" && !(first && walks.length) ? (legs[i] as Extract<Leg, { kind: "bus" }>) : null;
      if (bus) {
        i++;
        const start = cur;
        const from = bus.from ? cap(street(bus.from)) : "";
        // To the bus stop the MTA names, then the bus; where it lets the rider off comes below.
        if (bus.from && here.name !== street(bus.from)) go({ name: street(bus.from) });
        const busLeg: Extract<TripLeg, { kind: "bus" }> = { kind: "bus", routes: bus.routes.map((route, k) => ({ route, toward: bus.towards[k] ?? (bus.towards.filter(Boolean).length === 1 ? bus.towards.find(Boolean) ?? null : null) })), board: here, alight: [] };
        trip.push(busLeg);
        parts.push(parts.length ? `and take ${busWords(bus)}` : from ? `from ${from}, take ${busWords(bus)}` : `take ${busWords(bus)}`);
        const lines = [...new Set(bus.stations.flatMap((s) => s.lines))];
        const stopIds: string[] = [];
        if (bus.stations.length > 1) {
          parts.push(`. Get off for ${or(bus.stations.map(nameOf))}${lines.length ? `, where ${stopsWord(lines)}` : ""}`);
          const said: string[] = [];
          for (const s of bus.stations) {
            const w = reach(s);
            if (idOf(s)) stopIds.push(idOf(s)!);
            if (w) said.push(w.startsWith("use ") ? `At ${nameOf(s)}, ${w}.` : `${cap(w)}.`);
          }
          if (said.length) parts.push(`. ${said.join(" ")}`);
        } else if (bus.stations.length === 1) {
          const s = bus.stations[0];
          if (lines.length) parts.push(`, where ${stopsWord(lines)}`);
          const w = reach(s);
          if (idOf(s)) stopIds.push(idOf(s)!);
          if (w) parts.push(`. There, ${w}`);
        }
        map.bus = bus.routes.map((route) => ({ route, shuttle: false, stops: [...(start ? [{ station: start, corner: bus.from }] : []), ...stopIds.map((station) => ({ station, corner: null }))] }));
        busLeg.alight = bus.stations.length ? bus.stations.map(placeOf) : [{ name: bus.to ? street(bus.to) : "the stop the MTA names" }];
        here = busLeg.alight[0];
        // Into the station at the end, by its elevator.
        if (bus.stations.length && here.station && !(legs[i]?.kind === "ride")) trip.push({ kind: "elevator", station: here.station, entrance: here.entrance ?? null, way: "in" });
        // A bus to a corner, then a train there, is one step: "…to East 149 St, then the 4 at 149 St–Hostos".
        const next = legs[i];
        if (next?.kind === "ride" && next.from && !next.to) {
          i++;
          parts.push(`, then the ${lineWords(next.lines)} at ${nameOf(next.from)}`);
          map.lines.push(...next.lines.map(lineOf));
          const station = placeOf(next.from);
          go(station);
          if (station.station) trip.push({ kind: "elevator", station: station.station, entrance: station.entrance ?? null, way: "in" });
          const w = reach(next.from);
          if (w) parts.push(`. There, ${w}`);
        }
      } else if (!walks.length && l.kind !== "exit") {
        // A bus that opens the walk's first step after a walk waits for the next step; anything else moves on.
        i++;
      }
    } else if (l.kind === "transfer") {
      parts.push(`change at ${or(l.at.map(nameOf))}${rail(j) ? " for the subway" : ""}`);
      // Metro-North's stops for the subway: where the rail leg can end.
      const railLeg = [...out.flatMap((x) => x.legs ?? []), ...trip].reverse().find((x): x is Extract<TripLeg, { kind: "rail" }> => x.kind === "rail");
      if (railLeg) railLeg.to = l.at.map(placeOf);
      for (const r of l.at) { const id = idOf(r); if (id) map.stations.push(id); }

      i++;
    } else {
      parts.push(l.text.replace(/\.$/, ""));
      i++;
    }
    let text = parts.join(" ").replace(/\s+([.,:])/g, "$1").replace(/\.(?:\s*\.)+/g, ".").replace(/,\s*,/g, ",").trim();
    if (!text) continue;
    if (first) {
      const railWay = rail(j) && fare ? " With a Reduced-Fare card, Metro-North is a step-free way instead." : "";
      text = head ? `${head}${railWay} ${railWay ? cap(text) : lower(text)}` : `${railWay.trim()} ${cap(text)}`.trim();
    } else text = cap(text);
    out.push({ text: /[.!?]$/.test(text) ? text : `${text}.`, map: { ...map, stations: [...new Set(map.stations)], lines: [...new Set(map.lines)] }, ...(entrance ? { entrance } : {}), ...(trip.length ? { legs: trip } : {}) });
  }
  return out;
}

/** Names and streets in full, as the notice walks write them ("161 Street-Yankee Stadium", "River Avenue"). */
const full = (t: string) => formatStationName(t.replace(/\b(\d+)(St|Av|Ave)\b/g, "$1 $2")); // "42St/Port Authority" too
/** The MTA's station-office phrases as a rider says them. */
const riderWords = (t: string) => t
  .replace(/,?\s*\b(?:EL|ES)\d+[A-Z]?\b,?\s*/g, " ")
  .replace(/\b(NE|NW|SE|SW)\s+corner\b/g, (_m, c: string) => `${COMPASS[c.toUpperCase()] ?? c} corner`)
  .replace(/\bPA Bus Terminal\b/g, "Port Authority Bus Terminal")
  .replace(/\b([Uu])se an adjacent elevator\b/g, "$1se the other elevator nearby")
  .replace(/\bto exit via (?:the )?(.+?)(?=\s+(?:and|or)\s|[.,;]|$)/g, "to the $1 exit")
  .replace(/\s+for access to (?:the )?(?:subway|[A-Z0-9/, ]+ service)\b/g, "")
  .replace(/\bto (Port Authority Bus Terminal|Transit Center|Barclays Center)\b/g, "to the $1")
  .replace(/(\b[A-Z0-9](?:(?:\s*(?:,|or|and)\s*)[A-Z0-9])+),\s+(where (?:the\s+)?\1 stops?\b)/gi, ", $2")
  // "a downtown 2 or 5 to Simpson St" is "a downtown 2 or 5 train": the word keeps a line apart from what follows.
  .replace(/\b((?:an?|the)\s+(?:(?:uptown|downtown|[\w.'’ -]+?-bound)\s+)?)([A-Z0-9](?:(?:,\s*|\s+or\s+|\s+and\s+)[A-Z0-9])*)(?=\s+(?:to|at|and leave)\b|[.;]|$)/g, "$1$2 train")
  .replace(/\s+([.,:])/g, "$1")
  .replace(/ {2,}/g, " ")
  .trim();
const toStep = (s: Step): OutageStep => { const t = riderWords(full(s.text)); return { text: t, say: spoken(t), map: s.map, ...(s.entrance ? { entrance: s.entrance } : {}), ...(s.legs ? { legs: s.legs } : {}) }; };
const merge = (maps: StepMap[]): StepMap => ({
  stations: [...new Set(maps.flatMap((m) => m.stations))],
  lines: [...new Set(maps.flatMap((m) => m.lines))],
  entrances: maps.flatMap((m) => m.entrances ?? []).filter((e, i, all) => all.findIndex((x) => x.at?.[0] === e.at?.[0] && x.at?.[1] === e.at?.[1] && x.state === e.state) === i),
});

/** "The escalator from the southwest corner of 125 St and Broadway to the mezzanine", for step one. */
function escalatorWords(o: Outage): string {
  const corner = mtaCorner(o.serving);
  const [from, to] = o.serving.replace(/\.$/, "").split(/\s+to\s+/i);
  if (corner && (mtaCorner(from ?? "") || mtaCorner(to ?? ""))) {
    const at = `the ${COMPASS[corner.corner]} corner of ${street(corner.streets[0])} and ${street(corner.streets[1])}`;
    // Which end is the street: "125 St & Broadway (SW corner) to mezzanine" or "4/5/6 mezzanine to 14 St & 4th Ave (NE corner)".
    return mtaCorner(from ?? "") ? `from ${at} to ${levelWords(to ?? "the station")}` : `from ${levelWords(from)} up to ${at}`;
  }
  // A street end with no corner: "from the main mezzanine up to 42 Street (between Park Avenue and Lexington Avenue)".
  if (to && isStreetEnd(to)) return `from ${levelWords(from)} up to ${levelWords(to)}`;
  if (to && isStreetEnd(from)) return `from ${levelWords(from)} to ${levelWords(to)}`;
  return to ? `between ${levelWords(from)} and ${levelWords(to)}` : levelWords(o.serving);
}

const KIND: Array<[RegExp, string]> = [[/elevator/i, "the elevator"], [/escalator/i, "the escalator"], [/ramp/i, "the ramp"], [/stair/i, "the stairs"]];
const kindWords = (kind: string) => KIND.find(([re]) => re.test(kind))?.[1] ?? null;

/** Where an entrance is, by corner and street when our table knows it. */
function placeWords(at: Pos): string | null {
  const c = corners[`${at[0]},${at[1]}`];
  if (!c) return null;
  return c.corner ? `at the ${COMPASS[c.corner]} corner of ${c.streets[0]} and ${c.streets[1]}` : `at ${c.streets[0]} and ${c.streets[1]}`;
}

/** An escalator to or from the street, by the corner the MTA names at one end. */
const isStreet = (o: Outage) => { const [from, to] = o.serving.split(/\s+to\s+/i); return Boolean(to && (isStreetEnd(from ?? "") || isStreetEnd(to))); };

/** The escalators out at one station: what is out, then the other ways in or out from our entrance data. */
function escalatorWalk(list: Outage[], sys: StaticSystem, nowS: number, liftOut: boolean): { intro: string; broken: Entrance[]; choices: OutageChoice[]; inside: Step | null; own: string | null } {
  const own = ownStation(list, sys);
  const station = list[0].station;
  const stops = new Set(list.flatMap((o) => o.stops.map((s) => stationOf("subway", s))));
  if (own) stops.add(own);
  const ents = (sys.entrances?.features ?? []).map((f, index) => ({ f, index, at: f.geometry.coordinates as Pos }))
    .filter(({ f }) => String(f.properties.id).split(/;\s*/).some((id) => stops.has(id)) && kindWords(f.properties.kind));
  // Each street escalator that is out, pinned to its entrance only when the corner table says the same corner.
  const broken: Entrance[] = [];
  let unpinned = false;
  // Escalator entrances that could be the one out: on its corner, or on a corner our table cannot name.
  const maybe = new Set<number>();
  for (const o of list) {
    const c = mtaCorner(o.serving);
    if (!c || !isStreet(o)) continue;
    const esc = ents.filter(({ f }) => /escalator/i.test(f.properties.kind));
    const hits = esc.filter(({ at }) => corners[`${at[0]},${at[1]}`]?.corner === c.corner);
    if (hits.length === 1) { broken.push({ id: String(hits[0].index), at: hits[0].at, state: "closed" }); continue; }
    unpinned = true;
    for (const e of esc) if (!corners[`${e.at[0]},${e.at[1]}`]?.corner || corners[`${e.at[0]},${e.at[1]}`]?.corner === c.corner) maybe.add(e.index);
  }
  const many = list.length > 1;
  // Station names as the notice walks say them ("125 Street").
  const name = formatStationName(station);
  let intro = many ? `${NUMBER[list.length] ?? list.length} escalators are out at ${name}.` : "";
  for (const o of list) {
    const when = backWhen(o.to, nowS);
    intro += ` ${many ? "The one" : "The escalator"} ${escalatorWords(o)}${many ? "" : ` at ${name}`} ${many ? "should be back" : "is out."}${many ? ` ${when || "when the MTA says"}.` : when ? ` It should be back ${when}.` : ""}`;
  }
  intro = intro.replace(" should be back when the MTA says.", " has no return time yet.").trim();
  // Not knowing which entrance it is, the ways below are only those that surely work; riders need not hear why.
  void unpinned;
  const street = list.some(isStreet);
  const stationMap: StepMap = { stations: own ? [own] : [], lines: [], entrances: broken.map((e) => ({ station: own ?? "", ...e })) };
  if (!street) {
    // An escalator inside the station: the stairs beside it, and the elevator if our data has one. No route is claimed.
    const lift = ents.find(({ f }) => /elevator/i.test(f.properties.kind));
    const where = lift ? placeWords(lift.at) : null;
    const text = lift && !liftOut ? `Use the stairs instead. If you need an elevator, the station's street elevator is ${where ?? "on the map"}.` : "Use the stairs instead.";
    return { intro, broken, choices: [], own, inside: { text, map: { ...stationMap, entrances: [...(stationMap.entrances ?? []), ...(lift && !liftOut ? [{ station: own ?? "", id: String(lift.index), at: lift.at, state: "use" as const }] : [])] } } };
  }
  const from = broken[0]?.at ?? ents.find(({ f }) => /escalator/i.test(f.properties.kind))?.at ?? null;
  const near = (p: Pos) => (from ? metres(from, p) : 0);
  const others = ents
    .filter(({ index }) => !broken.some((b) => b.id === String(index)))
    // Not knowing which escalator is out, leave out every one that could be it rather than send someone there.
    .filter(({ index, f }) => !maybe.has(index) && !(liftOut && /elevator/i.test(f.properties.kind)))
    .sort((x, y) => near(x.at) - near(y.at));
  const choice = (key: "in" | "out"): OutageChoice => {
    // One step a way, each place said once: three stairs at one crossing are one "the stairs at …".
    const said = new Set<string>();
    const usable = others.filter(({ f, at }) => {
      if (f.properties.way === (key === "in" ? "out" : "in")) return false;
      const words = `${kindWords(f.properties.kind)} ${placeWords(at) ?? "nearby"}`;
      if (said.has(words)) return false;
      said.add(words);
      return true;
    }).slice(0, 4);
    const steps: Step[] = usable.map(({ f, index, at }, k) => {
      const what = kindWords(f.properties.kind)!;
      const place = placeWords(at);
      const words = `${what}${place ? ` ${place}` : " nearby"}`;
      const verb = key === "in" ? (k ? "Or" : "Use") : k ? "Or leave by" : "Leave by";
      return { text: `${verb} ${words}.`, map: { ...stationMap, entrances: [...(stationMap.entrances ?? []), { station: own ?? "", id: String(index), at, state: "use" }] }, entrance: { id: String(index), at, state: "use" } };
    });
    if (!steps.length) steps.push({ text: "Use the stairs instead.", map: stationMap });
    return { key, label: key === "in" ? "Going in" : "Coming out", steps: steps.map(toStep) };
  };
  return { intro, broken, choices: [choice("in"), choice("out")], inside: null, own };
}

/** Every elevator and escalator out at one station, told as a walk that asks where the rider is going. */
export function outageWalk(list: Outage[], sys: StaticSystem, nowS = Date.now() / 1000): OutageWalk | null {
  const elevators = list.filter((o) => o.equipment === "Elevator");
  const escalators = list.filter((o) => o.equipment === "Escalator");
  if (!elevators.length) {
    if (!escalators.length) return null;
    const e = escalatorWalk(escalators, sys, nowS, false);
    const map: StepMap = { stations: e.own ? [e.own] : [], lines: [], entrances: e.broken.map((b) => ({ station: e.own ?? "", ...b })) };
    // No "Going in or coming out?" (owner, 2026-11-29): the other ways play in a row. Most stations' ways serve both
    // directions, so they are said once; an exit-only or entry-only one gets its own "Going in:" or "Coming out:".
    const [inn, out] = [e.choices.find((c) => c.key === "in")?.steps ?? [], e.choices.find((c) => c.key === "out")?.steps ?? []];
    const same = inn.length === out.length && inn.every((x, k) => x.text === out[k].text || x.text.replace(/^Use /, "Leave by ").replace(/^Or /, "Or leave by ") === out[k].text);
    const ways = same ? inn : [
      ...inn.map((x, k) => (k ? x : toStep({ text: `Going in: ${lower(x.text)}`, map: x.map, ...(x.entrance ? { entrance: x.entrance } : {}) }))),
      ...out.map((x, k) => (k ? x : toStep({ text: `Coming out: ${lower(x.text)}`, map: x.map, ...(x.entrance ? { entrance: x.entrance } : {}) }))),
    ];
    const overview = [toStep({ text: e.intro, map, entrance: e.broken[0] }), ...(e.inside ? [toStep(e.inside)] : []), ...ways];
    return { overview, ask: null, again: toStep({ text: "Anywhere else?", map }), whole: merge(overview.map((x) => x.map)) };
  }
  const own = ownStation(elevators, sys);
  const station = full(elevators[0].station);
  const walks = elevators.map((o) => ({ o, w: elevatorWalk(o, sys, { bearingOf: tableBearing }) }));

  // Where the broken elevator stands: our entrance when the corner matched it, else the place the server found from
  // the MTA's words. An inside elevator under a street one (42 St's landing under 8 Av and 44 St) stands at that
  // street elevator, and the walk names its corner rather than the landing (owner, 2026-11-29).
  const chained = (o: Outage) => o.above?.find((x) => mtaCorner(x.serving)) ?? null;
  const brokenAt = (o: Outage, w: ElevatorWalk): Pos | null => {
    if (w.entrance.status === "matched") return w.entrance.entrance.at;
    const up = chained(o);
    return (up ? o.aboveAt?.[up.id] : o.at) ?? null;
  };
  const brokenEnt: Entrance[] = walks.flatMap(({ o, w }) => { const at = brokenAt(o, w); return at ? [{ id: w.entrance.status === "matched" ? String(w.entrance.entrance.index) : "", at, state: "closed" as const }] : []; });
  const broken: StepMap = { stations: own ? [own] : [], lines: [], entrances: brokenEnt.map((e) => ({ station: own ?? "", ...e, id: e.id || null })) };

  // Step one: which elevator is out, in street words, and when it should be back.
  const said = walks.map(({ o, w }) => {
    const when = backWhen(o.to, nowS);
    const up = chained(o);
    const lines = linesOf(o.serving);
    if (up) return `The elevator at ${cornerWords(mtaCorner(up.serving)!)} can't take you to the ${lines.length ? and(lines) : ""} trains right now${when ? `. It should be back ${when}` : ""}.`.replace(/the\s+trains/, "the trains");
    if (w.where === "inside") {
      const [from, to] = o.serving.split(/\s+to\s+/i);
      return `The elevator ${to ? `between ${levelWords(from)} and ${levelWords(to)}` : levelWords(o.serving)} at ${station} is out${when ? `. It should be back ${when}` : ""}.`;
    }
    const at = w.corner && w.corner.streets.length >= 2 ? cornerWords(w.corner) : "";
    return `The street elevator ${at ? `at ${at}` : `at ${station}`} is out${when ? `. It should be back ${when}` : ""}.`;
  });
  // Two the same ("the street elevator at Howard Beach", twice): one line with both return times.
  const one = new Set(said.map((x) => x.replace(/\.\s*It should be back .*$/, ""))).size === 1;
  const backs = walks.map(({ o }) => backWhen(o.to, nowS)).filter(Boolean);
  // Several different ones: one short line each, as the approved prototype says them ("The street elevator, at …,
  // should be back about 2 PM. The one between … should be back Monday about 3 AM.").
  const each = walks.map(({ o, w }, k) => {
    const when = backWhen(o.to, nowS);
    const back = when ? `should be back ${when}` : "has no return time yet";
    const up = chained(o);
    if (up) return `${k ? "The one" : "The elevator"} below the elevator at ${cornerWords(mtaCorner(up.serving)!)} ${back}.`;
    if (w.where === "inside") { const [from, to] = o.serving.split(/\s+to\s+/i); return `${k ? "The one" : "The elevator"} ${to ? `between ${levelWords(from)} and ${levelWords(to)}` : levelWords(o.serving)} ${back}.`; }
    const at = w.corner && w.corner.streets.length >= 2 ? cornerWords(w.corner) : "";
    return `The street elevator${at ? `, at ${at},` : ""} ${back}.`;
  });
  let intro = said.length < 2 ? said[0]
    : one ? `${NUMBER[said.length] ?? said.length} ${said[0].replace(/^The (street )?elevator\b(.*?) is out.*$/, "$1elevators$2")} are out.${backs.length ? ` They should be back ${and([...new Set(backs)])}.` : ""}`
      : `${NUMBER[said.length] ?? said.length} elevators are out at ${station}. ${each.join(" ")}`;
  // An escalator out at the same station is said too; its ways round are the stairs, so nothing more is asked.
  if (escalators.length) intro += ` ${escalators.length > 1 ? `${NUMBER[escalators.length] ?? escalators.length} escalators are` : "An escalator is"} out too: ${escalators.map((o) => `the one ${escalatorWords(o)}`).join("; ")}.`;

  // Each detour, said as going in, coming out or changing trains, in that order, all in a row: no "Where are you
  // going?" and no buttons for a direction (owner, 2026-11-29).
  type Way = { j: Journey; o: Outage; kind: "in" | "out" | "change" | "manhattan" | "other"; dest: string | null; skip: number };
  const found: Way[] = [];
  for (const { o, w } of walks) {
    const up = chained(o);
    w.journeys.forEach((j) => {
      const dest = destOf(j) ?? otherEnd(o, j.start);
      // 42 St: "If you are on the intermediate landing: take elevator to street level and walk down 8 Av…" is a rider
      // on the street at 44 St, going in; the ride up they never took is left out.
      const fromStreet = j.start === "street" || (j.start === "landing" && Boolean(up));
      const skip = j.start === "landing" && up && j.legs[0]?.kind === "elevator" && /street/i.test(j.legs[0].text) ? 1 : 0;
      // Away from the trains: to the street, an entrance, or a level above the platforms.
      const away = dest && /street|entrance|sidewalk|exit|level|landing|fare gates|concourse/i.test(dest) && !/platform/i.test(dest);
      const kind: Way["kind"] = dest === "Manhattan" ? "manhattan"
        : dest === "the street" || (!fromStreet && away) ? "out"
          : fromStreet || j.start === "mezzanine" ? "in"
            : (j.start === "platform" || j.start === "train") && dest && !/level|fare gates|concourse/.test(dest) ? "change"
              : (j.start === "platform" || j.start === "train") ? "out" : "other";
      if (found.some((x) => x.kind === kind && x.dest === dest && x.j.legs.map((l) => l.text).join() === j.legs.map((l) => l.text).join())) return;
      found.push({ j, o, kind, dest, skip });
    });
  }
  const RANK = { in: 0, out: 1, change: 2, other: 3, manhattan: 4 } as const;
  const lineDest = (d: string | null) => Boolean(d && /^the [A-Z0-9](?:(?:,\s*|\s+or\s+|\s+and\s+)[A-Z0-9])*$/.test(d));
  const wayKey = (x: Way) => `${x.kind}|${x.kind === "change" ? (x.dest ?? "") : lineDest(x.dest) ? x.dest! : ""}`;
  const wayCost = (x: Way) => {
    const active = x.j.legs.slice(x.skip).filter((l) => l.kind !== "agent" && l.kind !== "note");
    const buses = active.filter((l) => l.kind === "bus").length;
    return buses * 100 + active.length;
  };
  // Keep one best primary detour per goal (kind + destination lines), preferring 0-bus and shorter routes (#379).
  const bestByGoal = new Map<string, Way>();
  for (const w of found) {
    const k = wayKey(w);
    const prev = bestByGoal.get(k);
    if (!prev || wayCost(w) < wayCost(prev)) bestByGoal.set(k, w);
  }
  const pickedWays = [...bestByGoal.values()].sort((x, y) => RANK[x.kind] - RANK[y.kind]);
  const seenKind = new Map<string, number>();
  const ways = (o: Outage) => o.ways ?? [];
  const stepFree: OutageStep[] = [];
  pickedWays.forEach((x, part) => {
    const n = seenKind.get(x.kind) ?? 0;
    seenKind.set(x.kind, n + 1);
    // "Going in, for the B or D:" when the way in reaches only some of the station's trains.
    const forLines = lineDest(x.dest) ? `, for ${x.dest}` : "";
    const head = x.kind === "in" ? `${n && !forLines ? "Or, going in" : "Going in"}${forLines}:` : x.kind === "out" ? (n ? "Or, coming out:" : "Coming out:")
      : x.kind === "change" ? `${n ? "Or, changing" : "Changing"} to ${x.dest}:` : x.kind === "manhattan" ? (n ? "Or, heading to Manhattan:" : "Heading to Manhattan:") : null;
    const at = brokenAt(x.o, walks.find((v) => v.o === x.o)!.w);
    const start: TripPlace = (x.kind === "in" || x.kind === "manhattan") && at ? { name: station, ...(own ? { station: own } : {}), entrance: { id: "", at } } : { name: station, ...(own ? { station: own } : {}) };
    const steps = journeySteps(x.j, own, head, start, x.skip);
    // The street elevator the detour sends the rider to, when the MTA names one the server placed ("Port Authority Bus
    // Terminal"): on the map with a walk to it, and "take the elevator down (up) there" in the words.
    // Only a last walk or exit that names it ("walk down 8 Av to the Port Authority Bus Terminal"), never a bus stop.
    const end = x.j.legs.at(-1);
    const to = end && (end.kind === "walk" || end.kind === "exit" || end.kind === "note") ? ways(x.o).find((v) => placeIn(v.place, end.text)) : undefined;
    if (to && steps.length) {
      const last = steps.length - 1;
      const lift = x.kind === "out" ? " and take the elevator up there" : x.kind === "in" ? " and take the elevator down there" : "";
      steps[last] = { ...steps[last], text: steps[last].text.replace(/\s+for access to (?:the )?subway/i, "").replace(/\.$/, `${lift}.`) };
    }
    if (to?.at && steps.length) {
      const first = steps[0];
      const last = steps.length - 1;
      const use = { station: own ?? "", id: null, at: to.at, state: "use" as const };
      for (const st of steps) st.map = { ...st.map, entrances: [...(st.map.entrances ?? []), use] };
      if (x.kind === "in" && at) first.map = { ...first.map, entrances: [...(first.map.entrances ?? []), { station: own ?? "", id: null, at, state: "closed" as const }], walk: [...(first.map.walk ?? []), ...(own ? [{ from: own, to: own, path: [at, to.at] as [Pos, Pos] }] : [])] };
      steps[last].entrance = { id: "", at: to.at, state: "use" };
    } else if (x.kind === "in" && at && steps[0]) {
      steps[0].map = { ...steps[0].map, entrances: [...(steps[0].map.entrances ?? []), { station: own ?? "", id: null, at, state: "closed" as const }] };
    }
    const converted = steps
      .map((st) => ({ ...toStep(st), part, ...(start.entrance ? { from: start.entrance.at } : {}) }))
      .filter((st) => !/^(?:Or,\s*)?(?:coming out|going in):\s*leave the station\.?$/i.test(st.text));
    for (const st of converted) {
      if (stepFree.at(-1)?.text === st.text) continue;
      stepFree.push(st);
    }
  });
  // The MTA gives no way around it: the nearest station on the same lines with an elevator entrance.
  if (!stepFree.length) {
    const near = nearestStepFree(sys, own, elevators.flatMap((o) => o.routes));
    stepFree.push(toStep({ text: near ? `The nearest station with an elevator is ${full(near.name)}, on the ${and(near.lines)}.` : "Use another station with an elevator.", map: near ? { ...broken, stations: [...broken.stations, near.id], entrances: [...(broken.entrances ?? []), { station: near.id, id: String(near.index), at: near.at, state: "use" }] } : broken }));
  }

  // The station's stairs, as usual: drawn with the stairs step.
  const stairs = own ? (sys.entrances?.features ?? []).flatMap((f, k) => (/stair/i.test(f.properties.kind) && String(f.properties.id).split(/;\s*/).includes(own) ? [{ station: own, id: String(k), at: f.geometry.coordinates as Pos, state: "use" as const }] : [])) : [];
  const stairsStep = toStep({ text: "If you can use the stairs, nothing changes for you.", map: { ...broken, entrances: [...(broken.entrances ?? []), ...stairs] }, ...(brokenEnt[0] ? { entrance: brokenEnt[0] } : {}) });
  const shown = [toStep({ text: intro, map: broken, ...(brokenEnt[0] ? { entrance: brokenEnt[0] } : {}) })];
  return {
    overview: shown,
    ask: { say: toStep({ text: "Do you need an elevator?", map: broken }), choices: [{ key: "step-free", label: "I need step-free", steps: stepFree }, { key: "stairs", label: "Stairs are fine", steps: [stairsStep] }] },
    again: toStep({ text: "Anywhere else?", map: broken }),
    whole: merge([...shown.map((x) => x.map), stairsStep.map, ...stepFree.map((x) => x.map)]),
  };
}

/**
 * Where one elevator or escalator is, in a few rider words, for the notice's subtitle and the station card (owner,
 * 2026-11-29: "intermediate landing to mezzanine" means nothing to a rider). "Southwest corner of 8 Av and 44 St";
 * an inside elevator under a street one says that corner and the trains it reaches; another inside one says its levels.
 */
export function outageWhere(o: Outage, both = false): string {
  // An up and down pair: one row, between its two ends.
  if (both) {
    const [a, b] = o.serving.replace(/\.$/, "").split(/\s+to\s+/i);
    const end = (p: string) => (mtaCorner(p) ? cornerWords(mtaCorner(p)!) : levelWords(p));
    if (b) return `Between ${end(a)} and ${end(b)}`;
  }
  if (o.equipment === "Escalator") return cap(escalatorWords(o).replace(/^from /, "From "));
  const up = o.above?.find((x) => mtaCorner(x.serving));
  const lines = linesOf(o.serving);
  if (up) return `${cap(cornerWords(mtaCorner(up.serving)!))}, down to the ${lines.length ? `${and(lines)} ` : ""}trains`;
  const c = mtaCorner(o.serving);
  if (c && c.streets.length >= 2) return cap(cornerWords(c));
  const [from, to] = o.serving.replace(/\.$/, "").split(/\s+to\s+/i);
  return to ? `Between ${levelWords(from)} and ${levelWords(to)}` : cap(levelWords(o.serving));
}

/** "A/C/E" in "for A/C/E service in both directions": the lines an elevator is for. */
function linesOf(serving: string): string[] {
  const m = /\bfor\s+([A-Z0-9](?:\/[A-Z0-9])*)\s+service/i.exec(serving);
  return m ? m[1].split("/") : [];
}

/** "the southwest corner of 8 Av and 44 St". */
function cornerWords(c: { streets: string[]; corner: string }): string {
  return `the ${COMPASS[c.corner] ?? c.corner} corner of ${street(c.streets[0])} and ${street(c.streets[1] ?? "")}`;
}

/** Does the detour's text name this place ("Port Authority Bus Terminal"; "Jackson Ave & 23 St" by both streets)? */
function placeIn(place: string, text: string): boolean {
  const norm = (x: string) => x.toLowerCase().replace(/\b(\d+)(?:st|nd|rd|th)\b/g, "$1").replace(/\b(?:avenue|ave)\b/g, "av").replace(/\bstreet\b/g, "st").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  const t = norm(text);
  const parts = place.split(/\s*(?:&|\band\b)\s*/i).map(norm).filter(Boolean);
  return parts.length > 1 ? parts.every((p) => t.includes(p)) : Boolean(parts[0]) && t.includes(parts[0]);
}

/** The nearest other station on any of these lines with an elevator entrance in our data. */
function nearestStepFree(sys: StaticSystem, own: string | null, routes: string[]): { id: string; name: string; lines: string[]; at: Pos; index: number } | null {
  const lines = new Set(routes.map(lineOf));
  const here = own ? (sys.stations.features.find((f) => f.properties.id === own)?.geometry.coordinates as Pos | undefined) : undefined;
  if (!here) return null;
  let best: { id: string; name: string; lines: string[]; at: Pos; index: number; d: number } | null = null;
  (sys.entrances?.features ?? []).forEach((f, index) => {
    if (!/elevator/i.test(f.properties.kind)) return;
    for (const id of String(f.properties.id).split(/;\s*/)) {
      if (id === own) continue;
      const st = sys.stations.features.find((x) => x.properties.id === id);
      const shared = String(st?.properties.routes ?? "").split(/[\s,]+/).filter((r) => lines.has(lineOf(r)));
      if (!st || !shared.length) continue;
      const d = metres(here, st.geometry.coordinates as Pos);
      if (!best || d < best.d) best = { id, name: String(st.properties.name), lines: [...new Set(shared.map(lineOf))], at: f.geometry.coordinates as Pos, index, d };
    }
  });
  return best;
}

/** Every line the walk can say, as spoken: the server makes these ahead. Pure. */
export function outageWalkLines(list: Outage[], sys: StaticSystem, nowS = Date.now() / 1000): string[] {
  const w = outageWalk(list, sys, nowS);
  if (!w) return [];
  const all = (a: OutageAsk): OutageStep[] => [a.say, ...a.choices.flatMap((c) => [...(c.steps ?? []), ...(c.ask ? all(c.ask) : [])])];
  const steps = [...w.overview, w.again, ...(w.ask ? all(w.ask) : [])];
  return [...new Set(steps.map((s) => s.say))];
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
