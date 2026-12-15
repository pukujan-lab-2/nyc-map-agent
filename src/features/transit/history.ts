/**
 * Blends historical segment travel times (median by route, direction and hour
 * of week, from /api/transit-segments) with live GTFS-rt arrival times.
 * Near-term legs trust the live ETA more; far legs, where feeds often carry
 * plain schedule times, lean on history. With no history, live/schedule
 * times are used unchanged. The next stop's live ETA is never moved, so the
 * monotonic hold and the displayed ETA stay tied to the feed.
 */
export type SegmentRow = {
  dir: number;
  from: string;
  to: string;
  kind: "travel" | "dwell";
  n: number;
  median: number;
  p80: number;
  weight?: number;
  delta?: number;
};
type SegmentMeta = { weight?: number; delta?: number; n?: number; p80?: number };
/** Median travel seconds from one stop to the next, if known (with optional promoted ML meta hook). */
export type SegmentLookup = ((route: string, dir: number | null, from: string, to: string) => number | undefined) & {
  dwell?: (route: string, dir: number | null, stop: string) => number | undefined;
  meta?: (route: string, dir: number | null, from: string, to: string) => SegmentMeta | undefined;
};

/** Weight of the live ETA for a leg starting `lead` seconds from now. */
export const liveWeight = (lead: number) => Math.min(0.9, Math.max(0.4, 0.9 - (lead / 1200) * 0.5));

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export function blendStops<S extends { id: string; arr: number; dep?: number }>(
  stops: S[], now: number, route: string, dir: number | null, hist?: SegmentLookup,
): S[] {
  if (!hist || stops.length < 2) return stops;
  const out = stops.map((s) => ({ ...s }));
  let deltaApplied = false;
  for (let i = 1; i < out.length; i++) {
    const a = stops[i - 1], b = stops[i];
    const median = hist(route, dir, a.id, b.id);
    const shift = out[i - 1].arr - a.arr;
    if (median === undefined || !(median > 0)) {
      out[i].arr = b.arr + shift;
      if (b.dep !== undefined) out[i].dep = b.dep + shift;
      continue;
    }
    const leave = a.dep ?? a.arr;
    const live = b.arr - leave;
    const baseW = liveWeight(Math.max(0, leave - now));
    const m = hist.meta?.(route, dir, a.id, b.id);
    const w = typeof m?.weight === "number" ? clamp((baseW + m.weight) / 2, 0.4, 0.92) : baseW;
    let delta = 0;
    if (!deltaApplied && typeof m?.delta === "number") {
      delta = clamp(m.delta, -15, 15);
      deltaApplied = true;
    }
    const travel = Math.max(5, w * live + (1 - w) * median + delta);
    const leaveOut = out[i - 1].dep ?? out[i - 1].arr;
    out[i].arr = Math.max(out[i - 1].arr, leaveOut + travel);
    if (b.dep !== undefined) out[i].dep = out[i].arr + (b.dep - b.arr);
  }
  return out;
}

/** Lookup over rows from /api/transit-segments, keyed by route. */
export function lookupFrom(byRoute: Map<string, SegmentRow[]>): SegmentLookup {
  const dwell = new Map<string, number>();
  const idx = new Map<string, { median: number; meta?: SegmentMeta }>();
  for (const [route, rows] of byRoute) {
    for (const r of rows) {
      if (r.kind === "dwell") {
        if (r.n >= 5 && r.median > 0) dwell.set([route, r.dir, r.from].join("|"), clamp(r.median, 10, 60));
        continue;
      }
      const hasMl = typeof r.weight === "number" || typeof r.delta === "number";
      idx.set(`${route}|${r.dir}|${r.from}|${r.to}`, {
        median: r.median,
        ...(hasMl ? { meta: { weight: r.weight, delta: r.delta, n: r.n, p80: r.p80 } } : {}),
      });
    }
  }
  const get = (route: string, dir: number | null, from: string, to: string) =>
    idx.get(`${route}|${dir ?? -1}|${from}|${to}`) ?? idx.get(`${route}|-1|${from}|${to}`);
  const fn: SegmentLookup = (route, dir, from, to) => get(route, dir, from, to)?.median;
  fn.dwell = (route, dir, stop) => dwell.get([route, dir ?? -1, stop].join("|"));
  fn.meta = (route, dir, from, to) => get(route, dir, from, to)?.meta;
  return fn;
}

/** ISO weekday (1 = Monday) and hour in New York; mirrors the server's nyHourOfWeek so segment URLs stay stable for the hour. */
export function nyHourOfWeek(d: Date): { dow: number; hour: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(d);
  const wd = parts.find((p) => p.type === "weekday")!.value;
  return { dow: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(wd) + 1, hour: Number(parts.find((p) => p.type === "hour")!.value) };
}
