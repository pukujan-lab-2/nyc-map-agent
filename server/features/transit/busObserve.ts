/**
 * Turns successive bus GTFS-rt vehicle positions into observed stop-to-stop
 * travel times. A bus reports the stop it is heading to; when that changes from
 * A to B the bus has just left A (taken as the midpoint of the two reports).
 * Two consecutive departures give one travel time, which includes normal dwell
 * at the later stop (the estimator subtracts its dwell estimate when turning
 * travel into cruise speed).
 *
 * We intentionally do not emit kind="dwell" from ~30s GPS polls: short 10-25s
 * stops finish between polls and are dropped, censoring the sample to only
 * slow stops (~53s median vs ~16s typical) and systematically over-predicting
 * arrival times when added back per stop.
 */
export type BusPos = { id: string; route: string; dir: number | null; lon: number; lat: number; next: string | null; t: number };
export type BusObs = { at: number; route: string; dir: number | null; from: string; to: string; kind: "travel" | "dwell"; seconds: number };

type St = { route: string; dir: number | null; next: string; t: number; left?: { stop: string; at: number } };

const MAX_GAP_S = 120, MIN_TRAVEL_S = 10, MAX_TRAVEL_S = 20 * 60;

export class BusObserver {
  private s = new Map<string, St>();

  ingest(buses: BusPos[]): BusObs[] {
    const out: BusObs[] = [];
    for (const b of buses) {
      if (!b.next || !b.route) continue;
      const p = this.s.get(b.id);
      if (!p || p.route !== b.route || p.dir !== b.dir || b.t - p.t > MAX_GAP_S) {
        this.s.set(b.id, { route: b.route, dir: b.dir, next: b.next, t: b.t });
        continue;
      }
      if (b.t <= p.t) continue;
      if (b.next !== p.next) {
        const at = (p.t + b.t) / 2;
        if (p.left) {
          const travel = at - p.left.at;
          if (travel >= MIN_TRAVEL_S && travel <= MAX_TRAVEL_S) out.push({ at, route: b.route, dir: b.dir, from: p.left.stop, to: p.next, kind: "travel", seconds: travel });
        }
        p.left = { stop: p.next, at };
        p.next = b.next;
      }
      p.t = b.t;
    }
    const newest = buses.reduce((m, b) => Math.max(m, b.t), 0);
    for (const [id, st] of this.s) if (newest - st.t > 900) this.s.delete(id);
    return out;
  }
}

/** One sample per segment and New York hour of week: the median of a run's observations. */
export function runMedians(obs: BusObs[], hourOfWeek: (at: number) => { dow: number; hour: number }) {
  const groups = new Map<string, { route: string; dir: number; from: string; to: string; kind: BusObs["kind"]; dow: number; hour: number; xs: number[] }>();
  for (const o of obs) {
    const { dow, hour } = hourOfWeek(o.at);
    const k = [o.route, o.dir ?? -1, o.from, o.to, o.kind, dow, hour].join("|");
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { route: o.route, dir: o.dir ?? -1, from: o.from, to: o.to, kind: o.kind, dow, hour, xs: [] }));
    g.xs.push(o.seconds);
  }
  return [...groups.values()].map(({ xs, ...g }) => {
    xs.sort((a, b) => a - b);
    const m = xs.length >> 1;
    return { ...g, n: xs.length, median: xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2 };
  });
}
