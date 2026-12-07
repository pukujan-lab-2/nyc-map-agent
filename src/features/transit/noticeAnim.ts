import type { StaticSystem } from "./model";
import {
  bearingOf, CHANGE_WORDS, headingAt, LANE, metres, posAtMeasure, resolveNoticeRide, rightOf, round,
  stationOnLine, trainPointProps, type NoticeMapFeatures,
} from "./noticeMap";
import type { StepMap } from "./walkMap";

type Pos = [number, number];
type Props = Record<string, string | number | boolean | number[]>;
type Point = GeoJSON.Feature<GeoJSON.Point, Props>;

const PAUSE_MS = 850;
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const fc = (features: Point[]): GeoJSON.FeatureCollection => (features.length ? { type: "FeatureCollection", features } : EMPTY);
const pt = (coordinates: Pos, properties: Props): Point => ({ type: "Feature", properties, geometry: { type: "Point", coordinates } });
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export interface NoticeAnimFrame {
  train: GeoJSON.FeatureCollection;
  mover: GeoJSON.FeatureCollection;
  flash: GeoJSON.FeatureCollection;
}

export interface NoticeAnimSegment {
  kind: "ride" | "hop" | "bus" | "walk" | "pulse";
  startMs: number;
  dur: number;
  at: (localMs: number) => NoticeAnimFrame;
}

export interface NoticeAnimPlan {
  dur: number;
  pauseMs: number;
  segs: NoticeAnimSegment[];
}

function headingBetween(a: Pos, b: Pos): Pos {
  const k = Math.cos((a[1] * Math.PI) / 180);
  const e = (b[0] - a[0]) * k, n = b[1] - a[1];
  const L = Math.hypot(e, n) || 1;
  return [e / L, n / L];
}

function nearestIndex(pts: Pos[], target: Pos): { idx: number; dist: number } {
  let idx = 0, dist = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = metres(pts[i], target);
    if (d < dist) { dist = d; idx = i; }
  }
  return { idx, dist };
}

/** Clip a bus line polyline to the sub-segment closest to `a` -> `b` when two stops bracket the trip. */
function clipPolyline(lines: Pos[][], a?: Pos, b?: Pos): Pos[] {
  if (!lines.length) return [];
  if (a && b) {
    let best: { score: number; pts: Pos[] } | null = null;
    for (const raw of lines) {
      if (raw.length < 2) continue;
      const n0 = nearestIndex(raw, a), n1 = nearestIndex(raw, b);
      const score = n0.dist + n1.dist;
      const lo = Math.min(n0.idx, n1.idx), hi = Math.max(n0.idx, n1.idx);
      const slice = lo === hi ? raw : raw.slice(lo, hi + 1);
      const oriented = n0.idx <= n1.idx ? slice : [...slice].reverse();
      if (!best || score < best.score) best = { score, pts: oriented };
    }
    if (best) return best.pts;
  }
  return [...lines].sort((x, y) => y.length - x.length)[0] ?? [];
}

function samplePolyline(pts: Pos[], u: number): { pos: Pos; h: Pos } {
  if (pts.length <= 1) return { pos: pts[0] ?? [0, 0], h: [0, 1] };
  const segLens: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = metres(pts[i - 1], pts[i]);
    segLens.push(d);
    total += d;
  }
  if (total <= 0) return { pos: pts[0], h: headingBetween(pts[0], pts[pts.length - 1]) };
  let rem = clamp(u, 0, 1) * total;
  for (let i = 0; i < segLens.length; i++) {
    const d = segLens[i];
    if (rem <= d || i === segLens.length - 1) {
      const f = d > 0 ? clamp(rem / d, 0, 1) : 1;
      const a = pts[i], b = pts[i + 1];
      return {
        pos: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f],
        h: d > 0 ? headingBetween(a, b) : headingBetween(pts[0], pts[pts.length - 1]),
      };
    }
    rem -= d;
  }
  return { pos: pts[pts.length - 1], h: headingBetween(pts[pts.length - 2], pts[pts.length - 1]) };
}

function polylineLength(pts: Pos[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += metres(pts[i - 1], pts[i]);
  return total;
}

/** Build the ordered timeline for one notice walk step (`ride` -> `hop` -> `bus` -> `walk`, or warning `pulse`). */
export function buildNoticeAnim(
  step: StepMap,
  sys: StaticSystem,
  fx: NoticeMapFeatures,
  opts: { color: (line: string) => string },
): NoticeAnimPlan | null {
  const byId = new Map(sys.stations.features.map((f) => [f.properties.id, f]));
  const at = (id: string) => byId.get(id)?.geometry.coordinates as Pos | undefined;
  const onLine = (id: string, line: string) => stationOnLine(sys, byId, id, line);
  const segs: NoticeAnimSegment[] = [];
  let cursor = 0;
  const add = (kind: NoticeAnimSegment["kind"], dur: number, atFn: (lt: number) => NoticeAnimFrame) => {
    segs.push({ kind, startMs: cursor, dur, at: atFn });
    cursor += dur;
  };

  // 1. Train ride (either explicit `step.ride` or single-direction `step.tracks` overview).
  const r = resolveNoticeRide(step, sys, byId);
  if (r) {
    const color = opts.color(r.line);
    const hasRider = Boolean(step.you || step.change?.length || step.bus?.length || step.walk?.length || step.ride);
    const skipIds = new Set<string>();
    for (const f of fx.trackStops.features) {
      if (f.properties?.state === "skip" && f.properties?.id) {
        const raw = String(f.properties.id);
        skipIds.add(raw);
        skipIds.add(onLine(raw, r.track));
      }
    }
    const sm = sys.stopM[r.track] ?? {};
    const passTimes: Array<{ pos: Pos; offset: Pos; atMs: number }> = [];
    const parts: Array<{ t0: number; t1: number; m0: number; m1: number }> = [];
    let dur = 0;

    if (r.onTrack && sys.shapes[r.track]?.c.length) {
      const dir = r.m1 >= r.m0 ? 1 : -1;
      const dist = Math.abs(r.m1 - r.m0);
      const travelMs = clamp(Math.round((dist / 2400) * 1000), 1800, 5000);
      const mids = Object.keys(sm)
        .filter((id) => (sm[id] - r.m0) * dir > 5 && (r.m1 - sm[id]) * dir > 5)
        .sort((a, b) => (sm[a] - sm[b]) * dir);
      parts.push({ t0: 0, t1: 400, m0: r.m0, m1: r.m0 });
      let t = 400, prevM = r.m0;
      for (const id of [...mids, r.to]) {
        const mm = sm[id];
        const hopMs = dist > 0 ? Math.max(80, (Math.abs(mm - prevM) / dist) * travelMs) : travelMs;
        parts.push({ t0: t, t1: t + hopMs, m0: prevM, m1: mm });
        t += hopMs;
        prevM = mm;
        if (id !== r.to && skipIds.has(id)) {
          const sp = posAtMeasure(sys, r.track, mm) ?? at(id);
          if (sp) passTimes.push({ pos: sp, offset: rightOf(headingAt(sys, r.track, mm, r.up), LANE), atMs: t });
        } else {
          const dwell = id === r.to ? 550 : 260;
          parts.push({ t0: t, t1: t + dwell, m0: mm, m1: mm });
          t += dwell;
        }
      }
      dur = t;
    } else {
      const dist = metres(r.fromPos, r.toPos);
      const travelMs = clamp(Math.round((dist / 2400) * 1000), 1800, 5000);
      parts.push({ t0: 0, t1: 400, m0: 0, m1: 0 });
      parts.push({ t0: 400, t1: 400 + travelMs, m0: 0, m1: 1 });
      parts.push({ t0: 400 + travelMs, t1: 950 + travelMs, m0: 1, m1: 1 });
      dur = 950 + travelMs;
    }

    add("ride", dur, (lt) => {
      const p = parts.find((q) => lt >= q.t0 && lt <= q.t1) ?? parts[parts.length - 1];
      const f = p.t1 > p.t0 ? clamp((lt - p.t0) / (p.t1 - p.t0), 0, 1) : 1;
      const val = p.m0 + (p.m1 - p.m0) * f;
      const pos = r.onTrack
        ? (posAtMeasure(sys, r.track, val) ?? r.fromPos)
        : ([r.fromPos[0] + (r.toPos[0] - r.fromPos[0]) * val, r.fromPos[1] + (r.toPos[1] - r.fromPos[1]) * val] as Pos);
      const h = r.onTrack ? headingAt(sys, r.track, val, r.up) : headingBetween(r.fromPos, r.toPos);
      const o = r.onTrack ? rightOf(h, LANE) : ([0, 0] as Pos);
      const flash: Point[] = [];
      for (const q of passTimes) {
        const dt = lt - q.atMs;
        if (dt >= -150 && dt <= 650) {
          const u = (dt + 150) / 800;
          flash.push(pt(q.pos, { radius: round(8 + 8 * u), opacity: round(0.9 - 0.75 * u), offset: q.offset }));
        }
      }
      return {
        train: fc([pt(pos, trainPointProps(r.line, color, r.toward, h, o))]),
        mover: hasRider ? fc([pt(pos, { kind: "rider", offset: o })]) : EMPTY,
        flash: fc(flash),
      };
    });
  }

  // 2. Transfer / platform hop callouts.
  for (const c of step.change ?? []) {
    const p = at(c.at);
    if (!p) continue;
    const label = c.kind === "line" && c.to?.length ? `Change to the ${c.to.join(", ")}` : CHANGE_WORDS[c.kind];
    let crossTrack: { line: string; m: number; up: boolean } | null = null;
    if (c.kind === "cross") {
      if (r?.onTrack && sys.stopM[r.track]?.[onLine(c.at, r.track)] !== undefined) {
        crossTrack = { line: r.track, m: sys.stopM[r.track][onLine(c.at, r.track)], up: r.up };
      } else {
        for (const t of step.tracks ?? []) {
          const id = onLine(c.at, t.line);
          const m = sys.stopM[t.line]?.[id];
          if (m !== undefined) { crossTrack = { line: t.line, m, up: true }; break; }
        }
      }
    }
    const crossH = crossTrack ? headingAt(sys, crossTrack.line, crossTrack.m, crossTrack.up) : null;
    const o0 = crossH ? rightOf(crossH, LANE) : ([0, 0] as Pos);
    const o1 = crossH ? rightOf([-crossH[0], -crossH[1]], LANE) : ([0, 0] as Pos);
    const hopDur = 1100;
    add("hop", hopDur, (lt) => {
      const u = clamp(lt / hopDur, 0, 1);
      const offset: Pos = crossH ? [round(o0[0] + (o1[0] - o0[0]) * u), round(o0[1] + (o1[1] - o0[1]) * u)] : [0, 0];
      const pulse = Math.sin(Math.PI * u);
      return {
        train: EMPTY,
        mover: fc([
          pt(p, { kind: "hop", label, radius: round(10 + 5 * pulse), opacity: round(0.85 - 0.35 * pulse) }),
          pt(p, { kind: "rider", offset }),
        ]),
        flash: EMPTY,
      };
    });
  }

  // 3. Bus / shuttle ride legs.
  for (const b of step.bus ?? []) {
    const lines = fx.buses.features
      .filter((f) => f.properties?.route === b.route && f.geometry.type === "LineString")
      .map((f) => (f.geometry as GeoJSON.LineString).coordinates as Pos[]);
    const startPos = b.stops[0]?.station ? at(b.stops[0].station) : undefined;
    const endPos = b.stops.length > 1 ? at(b.stops[b.stops.length - 1].station) : undefined;
    const pts = clipPolyline(lines, startPos, endPos);
    if (pts.length < 2) continue;
    const L = polylineLength(pts);
    const dur = clamp(Math.round((L / 18) * 1000) + 1200, 2000, 4200);
    const hold = 300;
    const label = b.shuttle ? (/^shuttle$/i.test(b.route) ? "Shuttle" : b.route) : b.route;
    const icon = b.shuttle ? "notice-shuttle-badge" : "notice-bus-badge";
    add("bus", dur, (lt) => {
      const u = dur > hold * 2 ? clamp((lt - hold) / (dur - hold * 2), 0, 1) : 1;
      const { pos, h } = samplePolyline(pts, u);
      return {
        train: EMPTY,
        mover: fc([pt(pos, { kind: "bus", shuttle: b.shuttle, icon, label, bearing: round(bearingOf(h)) })]),
        flash: EMPTY,
      };
    });
  }

  // 4. Walking legs.
  for (const w of fx.walks.features) {
    if (w.geometry.type !== "LineString") continue;
    const pts = w.geometry.coordinates as Pos[];
    if (pts.length < 2) continue;
    const L = polylineLength(pts);
    const dur = clamp(Math.round((L / 4) * 1000) + 1200, 1800, 3600);
    const hold = 250;
    add("walk", dur, (lt) => {
      const u = dur > hold * 2 ? clamp((lt - hold) / (dur - hold * 2), 0, 1) : 1;
      const { pos, h } = samplePolyline(pts, u);
      return {
        train: EMPTY,
        mover: fc([pt(pos, { kind: "walk", icon: "notice-walk", bearing: round(bearingOf(h)) })]),
        flash: EMPTY,
      };
    });
  }

  // 5. Fallback warning pulse on static skip/outage steps so riders see live attention markers.
  if (!segs.length) {
    const spots: Array<{ pos: Pos; offset: Pos }> = [];
    for (const f of fx.trackStops.features) {
      if (f.properties?.state === "skip" && f.geometry.type === "Point") {
        const off = Array.isArray(f.properties.offset) ? (f.properties.offset as Pos) : ([0, 0] as Pos);
        spots.push({ pos: f.geometry.coordinates as Pos, offset: off });
      }
    }
    for (const f of fx.entrances.features) {
      if (f.properties?.state === "closed" && f.geometry.type === "Point") {
        spots.push({ pos: f.geometry.coordinates as Pos, offset: [0, 0] });
      }
    }
    if (!spots.length) return null;
    const pulseDur = 1800;
    add("pulse", pulseDur, (lt) => {
      const u = 0.5 - 0.5 * Math.cos((2 * Math.PI * lt) / pulseDur);
      return {
        train: fx.train,
        mover: EMPTY,
        flash: fc(spots.map((s) => pt(s.pos, { radius: round(9 + 7 * u), opacity: round(0.25 + 0.65 * u), offset: s.offset }))),
      };
    });
  }

  return { dur: cursor, pauseMs: PAUSE_MS, segs };
}

/** Sample the step animation at `elapsedMs` (loops smoothly after an end-of-cycle pause). */
export function sampleNoticeAnim(plan: NoticeAnimPlan, elapsedMs: number): NoticeAnimFrame {
  const cycle = plan.dur + plan.pauseMs;
  const tt = cycle > 0 ? Math.min(plan.dur, Math.max(0, elapsedMs) % cycle) : 0;
  let seg = plan.segs[0];
  for (let i = plan.segs.length - 1; i >= 0; i--) {
    if (tt >= plan.segs[i].startMs) { seg = plan.segs[i]; break; }
  }
  return seg ? seg.at(clamp(tt - seg.startMs, 0, seg.dur)) : { train: EMPTY, mover: EMPTY, flash: EMPTY };
}
