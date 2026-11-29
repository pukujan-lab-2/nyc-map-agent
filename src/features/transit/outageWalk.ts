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
import { elevatorWalk, mtaCorner, type Journey, type Leg, type StationRef } from "./elevatorWalk";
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
export type OutageStep = Step & { say: string };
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

function levelWords(part: string): string {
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
/** Where a detour starts, for its chip: "the street", "the 4" (riding in on it), "the platform". */
function fromOf(j: Journey): string {
  if (j.start === "train") {
    const ride = j.legs.find((l): l is Extract<Leg, { kind: "ride" }> => l.kind === "ride" && l.lines.length > 0);
    return ride ? `the ${lineWords(ride.lines)}` : "the train";
  }
  return j.start === "platform" ? "the platform" : j.start === "mezzanine" ? "the mezzanine" : j.start === "landing" ? "the landing" : "the street";
}
const START: Record<string, string> = { street: "From the street", train: "On the train", platform: "From the platform", mezzanine: "From the mezzanine", landing: "From the landing" };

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

function journeySteps(j: Journey, own: string | null, streetOut: boolean, dest: string | null, start: TripPlace): Step[] {
  const out: Step[] = [];
  let cur = own;
  let here = start;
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
          parts.push(`. There, ${reach(next.from)}`);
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
        : j.start === "platform" ? "the platform" : j.start === "mezzanine" ? "the mezzanine" : j.start === "landing" ? "the landing" : "the street";
      const why = j.start === "street" && streetOut ? " the street elevator is out, so you can't get down to the trains here." : "";
      const railWay = rail(j) && fare ? " With a Reduced-Fare card, Metro-North is a step-free way instead." : "";
      // A detour the MTA gives without saying where it starts ("Use an adjacent elevator") claims no start.
      const head = !j.start ? (dest ? `Step-free to ${dest}:` : "Step-free:") : dest === "Manhattan" ? `Heading to Manhattan from ${from}:` : dest ? `Step-free from ${from} to ${dest}:` : `Step-free from ${from}:`;
      text = `${head}${why}${railWay} ${why || railWay ? cap(text) : lower(text)}`;
    } else text = cap(text);
    out.push({ text: /[.!?]$/.test(text) ? text : `${text}.`, map: { ...map, stations: [...new Set(map.stations)], lines: [...new Set(map.lines)] }, ...(entrance ? { entrance } : {}), ...(trip.length ? { legs: trip } : {}) });
  }
  return out;
}

/** Names and streets in full, as the notice walks write them ("161 Street-Yankee Stadium", "River Avenue"). */
const full = (t: string) => formatStationName(t.replace(/\b(\d+)(St|Av|Ave)\b/g, "$1 $2")); // "42St/Port Authority" too
const toStep = (s: Step): OutageStep => ({ text: full(s.text), say: spoken(full(s.text)), map: s.map, ...(s.entrance ? { entrance: s.entrance } : {}), ...(s.legs ? { legs: s.legs } : {}) });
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
    if (!steps.length) steps.push({ text: key === "in" ? "Our data has no other way in at this station." : "Our data has no other way out at this station.", map: stationMap });
    return { key, label: key === "in" ? "Going in" : "Coming out", steps: steps.map(toStep) };
  };
  return { intro, broken, choices: [choice("in"), choice("out")], inside: null, own };
}

/** Every elevator and escalator out at one station, told as a walk that asks where the rider is going. */
export function outageWalk(list: Outage[], sys: StaticSystem, nowS = Date.now() / 1000): OutageWalk | null {
  const elevators = list.filter((o) => o.equipment === "Elevator");
  const escalators = list.filter((o) => o.equipment === "Escalator");
  const stepsOf = (c: OutageChoice): OutageStep[] => [...(c.steps ?? []), ...(c.ask?.choices.flatMap(stepsOf) ?? [])];
  if (!elevators.length) {
    if (!escalators.length) return null;
    const e = escalatorWalk(escalators, sys, nowS, false);
    const map: StepMap = { stations: e.own ? [e.own] : [], lines: [], entrances: e.broken.map((b) => ({ station: e.own ?? "", ...b })) };
    const overview = [toStep({ text: e.intro, map, entrance: e.broken[0] }), ...(e.inside ? [toStep(e.inside)] : [])];
    // "Going in or coming out?"; once one has played, the other is offered with nothing more said.
    const a = e.choices.length ? { say: toStep({ text: "Going in or coming out?", map }), choices: e.choices, again: null } : null;
    return { overview, ask: a, again: toStep({ text: "Anywhere else?", map }), whole: merge([...overview.map((s) => s.map), ...e.choices.flatMap(stepsOf).map((s) => s.map)]) };
  }
  const own = ownStation(elevators, sys);
  const station = elevators[0].station;
  const walks = elevators.map((o) => ({ o, w: elevatorWalk(o, sys, { bearingOf: tableBearing }) }));
  const streetOut = walks.some(({ w }) => w.where === "street");

  // One journey per place to go. With the street elevator out, riders start on the street: its detours win.
  // Two elevators' detours to one place are one chip; one elevator's own detours from different places stay apart
  // (Court Sq: from the 7 mezzanine and from the lower landing both reach the 7 platform).
  const byDest = new Map<string, { key: string; j: Journey; street: boolean; unit: string; dest: string }>();
  for (const { o, w } of walks) {
    w.journeys.forEach((j, i) => {
      const dest = destOf(j) ?? otherEnd(o, j.start) ?? (j.start ? START[j.start] : "Another way");
      const fromStreet = w.where === "street";
      const had = byDest.get(dest);
      const entry = { key: `${o.id}:${i}`, j, street: fromStreet, unit: o.id, dest };
      // Same elevator, same place, another start: its own chip. Same start too ("Then either … Or …"): the MTA's first way.
      if (had && had.unit === o.id) { if (had.j.start !== j.start && !byDest.has(`${dest}|${j.start ?? ""}`)) byDest.set(`${dest}|${j.start ?? ""}`, entry); }
      else if (!had || (fromStreet && !had.street)) byDest.set(dest, entry);
    });
  }
  // In the owner's order (2026-11-29): the MTA's first way to a train, then out to the street, then the other
  // trains, Manhattan by rail last.
  const order = [...byDest.keys()];
  const firstTrain = [...byDest.values()].find((v) => v.dest !== "the street" && v.dest !== "Manhattan")?.dest;
  const rank = (k: string) => { const d = byDest.get(k)!.dest; return d === firstTrain ? 0 : d === "the street" ? 1 : d === "Manhattan" ? 3 : 2; };
  const journeys = [...byDest.entries()].sort(([x], [y]) => rank(x) - rank(y) || order.indexOf(x) - order.indexOf(y)).map(([, v]) => {
    const dest = v.dest;
    const to = Object.values(START).includes(dest) || dest === "Another way" ? null : dest;
    // Each detour starts somewhere of its own: the rider picks the one that fits ("From the 4 to the street").
    const from = fromOf(v.j);
    return { ...v, dest: to, label: !v.j.start ? (to ? `To ${to}` : "Another way") : to ? `From ${from} to ${to}` : `From ${from}` };
  });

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
  // An escalator out at the same station is said too; its ways round are the stairs, so nothing more is asked.
  if (escalators.length) intro += ` ${escalators.length > 1 ? `${NUMBER[escalators.length] ?? escalators.length} escalators are` : "An escalator is"} out too: ${escalators.map((o) => `the one ${escalatorWords(o)}`).join("; ")}.`;

  const brokenEnt: Entrance[] = walks.flatMap(({ w }) => (w.entrance.status === "matched" ? [{ id: String(w.entrance.entrance.index), at: w.entrance.entrance.at, state: "closed" as const }] : []));
  const broken: StepMap = { stations: own ? [own] : [], lines: [], entrances: brokenEnt.map((e) => ({ station: own ?? "", ...e })) };
  // The station's stairs, as usual: drawn with the stairs step.
  const stairs = own ? (sys.entrances?.features ?? []).flatMap((f, k) => (/stair/i.test(f.properties.kind) && String(f.properties.id).split(/;\s*/).includes(own) ? [{ station: own, id: String(k), at: f.geometry.coordinates as Pos, state: "use" as const }] : [])) : [];
  // The prototype's two questions: "Do you need an elevator?", then, for step-free riders, where they are going.
  const stairsStep = toStep({ text: "If you can use the stairs, nothing changes for you.", map: { ...broken, entrances: [...(broken.entrances ?? []), ...stairs] }, entrance: brokenEnt[0] });
  const stairsFine: OutageChoice = { key: "stairs", label: "Stairs are fine", steps: [stairsStep] };
  // Where a detour starts: the street elevator's own corner, or the station for one that starts on a train.
  const startOf = (j: Journey): TripPlace => {
    const c = walks.find(({ w }) => w.where === "street")?.w.corner;
    const e = brokenEnt[0];
    return j.start === "street" && c ? { name: `the ${COMPASS[c.corner]} corner of ${street(c.streets[0])} and ${street(c.streets[1] ?? "")}`, ...(own ? { station: own } : {}), ...(e ? { entrance: { id: e.id, at: e.at } } : {}) } : { name: station, ...(own ? { station: own } : {}) };
  };
  const ways: OutageChoice[] = journeys.map((x) => {
    const steps = journeySteps(x.j, own, streetOut, x.dest, startOf(x.j)).map(toStep);
    return { key: x.key, label: x.label, steps, trip: steps.flatMap((st) => st.legs ?? []) };
  });
  const stepFree: OutageChoice = ways.length
    ? { key: "step-free", label: "I need step-free", ask: { say: toStep({ text: "Where are you going, step-free?", map: broken }), choices: ways } }
    : { key: "step-free", label: "I need step-free", steps: [toStep({ text: "The MTA gives no step-free way around it.", map: broken })] };
  const shown = [toStep({ text: intro, map: broken, entrance: brokenEnt[0] })];
  return {
    overview: shown,
    ask: { say: toStep({ text: "Do you need an elevator?", map: broken }), choices: [stepFree, stairsFine] },
    again: toStep({ text: "Anywhere else?", map: broken }),
    whole: merge([...shown.map((s) => s.map), stairsStep.map, ...ways.flatMap(stepsOf).map((s) => s.map)]),
  };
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
