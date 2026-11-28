/**
 * An elevator outage told as a walk (plan step 6, `docs/PLAN-notice-walks.md`), in the order the owner approved in
 * `docs/design/notice-walks-preview.html`: what is broken and where, then "if you can use the stairs, nothing
 * changes for you", then the MTA's step-free way around it, one journey at a time ("To the B/D", "To the street").
 * The facts come from `elevatorWalk.ts`; each step carries the map data for what it names (`StepMap`), so the map
 * flies to the broken elevator and then to each part of the detour. Where our data lacks something, the words say
 * so. Pure: the server builds the same lines to make their speech ahead (server/features/agent/noticeClips.ts).
 */
import { formatStationName } from "@/lib/streetName";
import { lineOf } from "@/lib/transit/selectedLine";
import { elevatorWalk, type ElevatorWalk, type Journey, type StationRef } from "./elevatorWalk";
import type { Outage } from "./hooks";
import { stationOf, type StaticSystem } from "./model";
import type { StepMap } from "./walkMap";
import { spoken } from "./walkPatterns";

export interface OutageStep { text: string; say: string; map: StepMap }
export interface OutageJourney { key: string; label: string }
export interface OutageWalk {
  /** The journeys a rider can pick, in the MTA's order; empty when the MTA gives no detour. */
  journeys: OutageJourney[];
  /** The journey these steps play. */
  journey: string | null;
  steps: OutageStep[];
  /** Everything the journey names, for the map to frame once the last step is said. */
  overview: StepMap;
}

type Pos = [number, number];
const COMPASS: Record<string, string> = { NE: "northeast", NW: "northwest", SE: "southeast", SW: "southwest" };
const START: Record<string, string> = { street: "From the street", train: "On the train", platform: "From the platform", mezzanine: "From the mezzanine" };

const sentence = (s: string) => {
  const t = s.trim().replace(/\s+/g, " ");
  return t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? "" : "."}` : "";
};
/** Lower-case a sentence's first word for the middle of another, but never a name ("Woodlawn-bound", "Reduced-Fare"). */
const COMMON = /^(?:Take|Walk|Leave|Use|See|Contact|Change|Exit|Get|Cross|Follow|Enter|Ask|Transfer|Go|Mezzanine|Platform|Street|Upper|Lower|Intermediate|Downtown|Uptown|From|On)\b/;
const lower = (s: string) => (COMMON.test(s) ? `${s.charAt(0).toLowerCase()}${s.slice(1)}` : s);
const a = (word: string) => (/^[aeiou]/i.test(word) || /^[AEFHILMNORSX]\b/.test(word) || /^8/.test(word) ? "an" : "a");
const or = (list: string[]) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} or ${list.at(-1)}`);
const and = (list: string[]) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

/** "by Monday, November 30, at 3 AM" in New York time, or "" when the MTA gives no return time. */
function backBy(to: number | undefined): string {
  if (!to) return "";
  const d = new Date(to * 1000);
  const day = d.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" });
  const hour = d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).replace(":00", "");
  return `by ${day}, at ${hour}`;
}

/** Our station for the outage: the stop with an elevator entrance first (161 St's lies under the B/D stop). */
function ownStation(list: Outage[], sys: StaticSystem): string | null {
  const ids = [...new Set(list.flatMap((o) => o.stops.map((s) => stationOf("subway", s))))].filter((id) => sys.stations.features.some((f) => f.properties.id === id));
  const withLift = ids.find((id) => (sys.entrances?.features ?? []).some((f) => /elevator/i.test(f.properties.kind) && String(f.properties.id).split(/;\s*/).includes(id)));
  return withLift ?? ids[0] ?? null;
}

const idOf = (r: StationRef | null) => (r?.match.status === "found" ? r.match.ids[0] : null);
const nameOf = (r: StationRef) => formatStationName(r.match.status === "found" ? r.match.name : r.name);

/** "To the B/D", "To the street", "From the street": the chip a rider picks. */
function labelOf(j: Journey): string {
  const g = (j.goal ?? "").replace(/\s+(?:service|stations?|trains?)\b.*$/i, "").trim();
  if (/street level|^exit|^the street/i.test(g)) return "To the street";
  if (/^manhattan/i.test(g)) return "To Manhattan";
  if (/^[A-Z0-9/ ,-]+$/.test(g) && g) return `To the ${g}`;
  if (/-bound\b/i.test(g)) return `To the ${g}`;
  if (/\b(?:St|Av|Ave|Rd|Blvd|Pkwy|Sq)\b|\d/.test(g)) return `To ${formatStationName(g)}`;
  if (g) return g.charAt(0).toUpperCase() + g.slice(1);
  return j.start ? START[j.start] : "Step-free way";
}

/** What one elevator is and where, in a sentence. */
function brokenWords(w: ElevatorWalk, o: Outage, station: string, many: boolean): string {
  const back = backBy(o.to);
  const when = back ? ` It should be back ${back}.` : "";
  if (w.where === "inside") {
    const serving = o.serving.trim().replace(/\.$/, "");
    const [from, to] = serving.split(/\s+to\s+/i);
    const span = to ? `from the ${lower(from)} to the ${lower(to)}` : lower(serving);
    return `The elevator inside ${many ? "the station" : station}, ${span}, is out.${when}`;
  }
  const corner = w.corner && w.corner.streets.length >= 2 ? `at the ${COMPASS[w.corner.corner]} corner of ${w.corner.streets.join(" and ")}` : `at ${station}`;
  const ours = w.entrance.status === "unsure" ? " Our data has more than one elevator entrance here, so the map can't show which one."
    : w.entrance.status === "not-in-data" ? " Its entrance is not in our data." : "";
  return `The street elevator ${corner} is out.${ours}${when}`;
}

/** One step per leg; "leave the station" joins the step after it. */
function legSteps(j: Journey, from: string | null): Array<{ text: string; map: StepMap; act?: true }> {
  const out: Array<{ text: string; map: StepMap; act?: true }> = [];
  let cur = from;
  let lead = "";
  const here = (...more: Array<string | null>) => [...new Set([cur, ...more].filter((x): x is string => Boolean(x)))];
  const push = (text: string, map: StepMap, act = true) => {
    out.push({ text: lead ? `${lead}, then ${lower(text)}` : text, map, ...(act ? { act: true as const } : {}) });
    lead = "";
  };
  for (const l of j.legs) {
    if (l.kind === "exit") { lead = "Leave the station"; continue; }
    if (l.kind === "ride") {
      const lw = l.lines.length ? or(l.lines) : "train";
      const head = l.toward ? `Take ${a(l.toward)} ${l.toward} ${lw}` : `Take the ${lw}`;
      const to = idOf(l.to), at = idOf(l.from);
      const text = l.to ? `${head} to ${nameOf(l.to)}.` : l.from ? `${head} at ${nameOf(l.from)}.` : `${head}.`;
      const start = at ?? cur;
      push(text, { stations: [...new Set([start, to].filter((x): x is string => Boolean(x)))], lines: l.lines, ...(start && to && l.lines[0] ? { ride: { line: l.lines[0], from: start, to, toward: l.toward } } : {}) });
      cur = to ?? at ?? cur;
      continue;
    }
    if (l.kind === "bus") {
      const ids = l.stations.map(idOf).filter((x): x is string => Boolean(x));
      // "to the 170 St 4 station": the station by its own name.
      const to = l.stations.length === 1 && (!l.to || /^the\b/i.test(l.to)) ? nameOf(l.stations[0]) : l.to;
      const where = `${l.from ? ` from ${l.from}` : ""}${to ? ` to ${to}` : ""}`;
      const off = l.stations.length > 1 ? ` Get off for ${or(l.stations.map(nameOf))}.` : "";
      const text = `Take ${a(l.toward ?? l.routes[0])} ${l.toward ? `${l.toward} ` : ""}${or(l.routes)} bus${where}.${off}`;
      push(text, { stations: here(...ids), lines: [], bus: l.routes.map((route) => ({ route, shuttle: false, stops: [...(cur ? [{ station: cur, corner: l.from }] : []), ...ids.map((station) => ({ station, corner: null }))] })) });
      if (ids.length === 1) cur = ids[0];
      continue;
    }
    if (l.kind === "walk") {
      const to = idOf(l.station);
      const text = sentence(l.text.replace(/^(?:proceed|travel|go|head|continue)\b/i, "Walk"));
      push(text, { stations: here(to), lines: [], ...(cur && to && cur !== to ? { walk: [{ from: cur, to }] } : {}) });
      cur = to ?? cur;
      continue;
    }
    if (l.kind === "transfer") {
      const ids = l.at.map(idOf).filter((x): x is string => Boolean(x));
      push(`Change at ${or(l.at.map(nameOf))}.`, { stations: here(...ids), lines: [] });
      continue;
    }
    push(sentence(l.text), { stations: here(), lines: [] }, l.kind !== "note");
  }
  if (lead) push(`${lead}.`, { stations: here(), lines: [] });
  return out;
}

/** Where the journey ends: which of its stations have an elevator entrance in our data, and which we cannot place. */
function endStep(j: Journey): { text: string; map: StepMap } | null {
  if (j.end.kind !== "station" || !j.end.stations.length) return null;
  const has: string[] = [], none: string[] = [], outside: string[] = [], unsure: string[] = [];
  const entrances: NonNullable<StepMap["entrances"]> = [];
  for (const r of j.end.stations) {
    const m = r.match;
    if (m.status === "found" && m.elevators.length) {
      has.push(nameOf(r));
      for (const e of m.elevators) entrances.push({ station: m.ids[0], id: null, at: e.at as Pos, state: "use" });
    } else if (m.status === "found") {
      none.push(nameOf(r));
      entrances.push({ station: m.ids[0], id: null, state: "use" });
    } else if (m.status === "not-in-data") outside.push(nameOf(r));
    else unsure.push(nameOf(r));
  }
  const parts = [
    has.length ? `${and(has)} ${has.length > 1 ? "have elevators" : "has an elevator"}.` : "",
    none.length ? `${and(none)}: no elevator entrance in our data.` : "",
    outside.length ? `${and(outside)}: not a subway station in our data.` : "",
    unsure.length ? `${and(unsure)}: our data has more than one, so the map can't show which.` : "",
  ].filter(Boolean);
  const stations = j.end.stations.map(idOf).filter((x): x is string => Boolean(x));
  return { text: parts.join(" "), map: { stations, lines: [], entrances } };
}

/** Every elevator out at one station, as journeys the rider can pick and the steps of the one picked. */
export function outageWalk(list: Outage[], sys: StaticSystem, pick: string | null): OutageWalk | null {
  const elevators = list.filter((o) => o.equipment === "Elevator");
  if (!elevators.length) return null;
  const own = ownStation(elevators, sys);
  const station = formatStationName(elevators[0].station);
  const walks = elevators.map((o) => ({ o, w: elevatorWalk(o, sys) }));
  const many = walks.length > 1;
  const journeys: Array<OutageJourney & { j: Journey }> = [];
  for (const { o, w } of walks) {
    w.journeys.forEach((j, i) => journeys.push({ key: `${o.id}:${i}`, label: labelOf(j), j }));
  }
  // Two elevators can each have a "To the B/D": say where each starts.
  const twins = (x: { label: string }) => journeys.filter((y) => y.label === x.label).length > 1;
  for (const x of journeys.filter(twins)) if (x.j.start && !x.label.startsWith(START[x.j.start])) x.label = `${x.label}, ${lower(START[x.j.start])}`;
  // Still the same words (49 St has three ways from the platform): number them.
  const seen = new Map<string, number>();
  for (const x of journeys.filter(twins)) { const n = (seen.get(x.label) ?? 0) + 1; seen.set(x.label, n); if (n > 1) x.label = `${x.label} · ${n}`; }
  const chosen = journeys.find((x) => x.key === pick) ?? journeys[0] ?? null;

  const broken: StepMap = {
    stations: own ? [own] : [], lines: [],
    entrances: walks.flatMap(({ w }) => (w.entrance.status === "matched" && own ? [{ station: own, id: null, at: w.entrance.entrance.at as Pos, state: "closed" as const }] : [])),
  };
  const intro = [many ? `${walks.length} elevators are out at ${station}.` : "", ...walks.map(({ o, w }) => brokenWords(w, o, station, many))].filter(Boolean).join(" ");
  const steps: Array<{ text: string; map: StepMap }> = [
    { text: intro, map: broken },
    { text: "If you can use the stairs, nothing changes for you.", map: broken },
  ];
  if (!chosen) steps.push({ text: "The MTA gives no step-free way around it.", map: broken });
  else {
    steps.push({ text: "If you need an elevator, here is the MTA's step-free way around it.", map: broken });
    const legs = legSteps(chosen.j, own);
    // The first thing to do says where it starts from ("From the street, walk east …"); an MTA note before it does not.
    const first = legs.findIndex((l) => l.act);
    if (first >= 0 && chosen.j.start) legs[first] = { ...legs[first], text: `${START[chosen.j.start]}, ${lower(legs[first].text)}` };
    steps.push(...legs);
    const end = endStep(chosen.j);
    if (end) steps.push(end);
  }
  const all = steps.map((s) => s.map);
  const overview: StepMap = {
    stations: [...new Set(all.flatMap((m) => m.stations))],
    lines: [...new Set(all.flatMap((m) => m.lines))],
    entrances: all.flatMap((m) => m.entrances ?? []),
  };
  return {
    journeys: journeys.map(({ key, label }) => ({ key, label })),
    journey: chosen?.key ?? null,
    steps: steps.map((s) => ({ text: s.text, say: spoken(s.text), map: s.map })),
    overview,
  };
}

/** Every line any journey of this outage can say, as spoken: the server makes these ahead. Pure. */
export function outageWalkLines(list: Outage[], sys: StaticSystem): string[] {
  const first = outageWalk(list, sys, null);
  if (!first) return [];
  const out = new Set(first.steps.map((s) => s.say));
  for (const j of first.journeys.slice(1)) for (const s of outageWalk(list, sys, j.key)?.steps ?? []) out.add(s.say);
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
