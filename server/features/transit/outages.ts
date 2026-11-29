/**
 * Elevator and escalator outages from the MTA's equipment feeds, slimmed for the map. Pure, so the shaping is
 * tested without the network. Each outage carries its window in epoch seconds, so a time button (this weekend,
 * tonight) can show an elevator that will be out then, not only one that is out now (2026-11-27 audit: the
 * upcoming feed listed 67 outages the app never read).
 */
import { nyEpoch } from "../../../src/lib/transit/weekend";
import { outagePlaces, type OutagePlaces } from "./outagePlaces";

type Row = Record<string, string>;

type SlimOutage = {
  id: string; station: string; routes: string[]; stops: string[]; equipment: "Elevator" | "Escalator";
  serving: string; reason: string; since: string; back: string; ada: "yes" | "no" | "not-ada"; alternative: string;
  /** The outage window in epoch seconds; `to` 0 when the MTA gives no return time. */
  from: number; to: number;
  /** From the MTA's list of planned outages that have not started yet. */
  upcoming: boolean;
  /**
   * For an elevator inside the station: the street elevators at the same stops whose lower end is one of its ends
   * ("8th Ave & 44 St entrance (SW corner) to intermediate landing" above "intermediate landing to mezzanine" at
   * 42 St). `via` is the end they share. The walk names the street corner riders know instead of the landing.
   */
  above?: Array<{ id: string; serving: string; via: string }>;
} & OutagePlaces;

/** One end of an elevator, as the MTA writes it, compared loosely: "the Intermediate Landing." is "intermediate landing". */
const endKey = (p: string) => p.toLowerCase().replace(/\s+for\s+.*$/, "").replace(/\([^)]*\)/g, "").replace(/[.,]/g, "").replace(/^the\s+/, "").replace(/\s+/g, " ").trim();
/** A street end: a corner, "Street (…)", or an entrance. */
const streetEnd = (p: string) => /\((?:NE|NW|SE|SW) corner\)|^\s*street\b|\bentrance\b/i.test(p);
/** The two ends of "A to B", or null. */
const endsOf = (serving: string): [string, string] | null => {
  const [a, b] = serving.replace(/\.$/, "").split(/\s+to\s+/i);
  return a && b ? [a, b] : null;
};

/** "11/26/2026 05:07:00 PM" in New York time as epoch seconds; 0 when it does not parse. */
export function outageTime(s: string | undefined): number {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))? ?(AM|PM)$/i.exec((s ?? "").trim());
  if (!m) return 0;
  const [, mo, d, y, h, mi, sec, ap] = m;
  const hour = (Number(h) % 12) + (/pm/i.test(ap) ? 12 : 0);
  return nyEpoch(Number(y), Number(mo), Number(d), hour) + Number(mi) * 60 + Number(sec ?? 0);
}

/**
 * Outages placed by the equipment list's GTFS stop ids. `rows` are the current feed's rows (upcoming ones in it are
 * skipped) and `upcoming` the planned-outage feed's rows; pass none for a right-now answer.
 */
export function slimOutages(rows: Row[], equipmentRows: Row[], upcoming: Row[] = [], near?: (stops: string[]) => [number, number] | null): SlimOutage[] {
  const equipment = new Map(equipmentRows.map((q) => [q.equipmentno, q] as const));
  const current = rows.filter((o) => o.isupcomingoutage !== "Y");
  const outNow = new Set(current.map((o) => o.equipment));
  const stopsOf = (q?: Row) => (q?.elevatorsgtfsstopid ?? "").split(/[/,; ]+/).filter(Boolean);
  const shape = (o: Row, isUpcoming: boolean): SlimOutage => {
    const q = equipment.get(o.equipment);
    const stops = stopsOf(q);
    const isElevator = o.equipmenttype === "EL";
    // Still accessible if another active ADA elevator serves the same stop and is not out, or the unit is redundant.
    const adaStation = [...equipment.values()].some((x) => x.ADA === "Y" && stopsOf(x).some((s) => stops.includes(s)));
    const backup = [...equipment.values()].some((x) => x.equipmentno !== o.equipment && x.equipmenttype === "EL" && x.ADA === "Y" && x.isactive === "Y" && !outNow.has(x.equipmentno) && stopsOf(x).some((s) => stops.includes(s)));
    return {
      id: o.equipment,
      station: o.station,
      routes: (o.trainno ?? "").split("/").filter(Boolean),
      stops,
      equipment: isElevator ? "Elevator" : "Escalator",
      serving: o.serving,
      reason: o.reason,
      since: o.outagedate,
      back: o.estimatedreturntoservice,
      ada: adaStation ? (!isElevator || backup || Number(q?.redundant) === 1 ? "yes" : "no") : "not-ada",
      alternative: q?.alternativeroute ?? "",
      from: outageTime(o.outagedate),
      to: outageTime(o.estimatedreturntoservice),
      upcoming: isUpcoming,
      ...(above(o, stops).length ? { above: above(o, stops) } : {}),
    };
  };
  // With the stations' positions: where the broken elevator and the ones still working stand, for the walk's map.
  const placed = (o: SlimOutage): SlimOutage => ({ ...o, ...outagePlaces(o, near ? near(o.stops) : null, equipmentRows, outNow) });
  /** The street elevators that lead down to this inside elevator, by the end they share. */
  const above = (o: Row, stops: string[]): NonNullable<SlimOutage["above"]> => {
    const mine = endsOf(o.serving ?? "");
    if (o.equipmenttype !== "EL" || !mine || mine.some(streetEnd)) return [];
    // A plain "mezzanine" is every station's ticket level, shared by a whole complex (42 St's matched Times Sq's
    // street elevators): only a named middle level ("intermediate landing") ties two elevators together.
    const keys = new Set(mine.map(endKey).filter((k) => !/^(?:main\s+)?mezzanine$/.test(k) && !/platform/.test(k)));
    return [...equipment.values()].flatMap((x) => {
      const e = endsOf(x.serving ?? "");
      if (x.equipmentno === o.equipment || x.equipmenttype !== "EL" || x.isactive === "N" || !e || !stopsOf(x).some((s) => stops.includes(s))) return [];
      const [top, bottom] = streetEnd(e[0]) ? e : streetEnd(e[1]) ? [e[1], e[0]] : [null, null];
      return top && bottom && keys.has(endKey(bottom)) ? [{ id: x.equipmentno, serving: x.serving, via: endKey(bottom) }] : [];
    });
  };
  const seen = new Set(current.map((o) => `${o.equipment}|${o.outagedate}`));
  const later = upcoming.filter((o) => !seen.has(`${o.equipment}|${o.outagedate}`));
  return [...current.map((o) => placed(shape(o, false))), ...later.map((o) => placed(shape(o, true)))];
}

/** Outages in effect at any time from → to: started by `to` and not yet back by `from`. */
export function outagesBetween(list: SlimOutage[], from: number, to: number): SlimOutage[] {
  return list.filter((o) => (o.from || 0) <= to && (!o.to || o.to >= from));
}
