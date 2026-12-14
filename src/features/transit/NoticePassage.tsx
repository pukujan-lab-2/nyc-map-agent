import { useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { Accessibility, PersonStanding } from "lucide-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useAppLang } from "@/lib/i18n/appLang";
import { measureCover } from "@/lib/map/mapCover";
import { lineColor } from "@/lib/transit/bullets";
import type { StaticSystem } from "./model";
import { useNoticeLines } from "./noticeLang";
import { headingAt, LANE, posAtMeasure, rightOf } from "./noticeMap";
import type { StepMap } from "./walkMap";

const words = ["Doesn’t stop", "Change platforms", "Get off here", "Get on here", "Accessible station"];
const actions = { pass: 0, change: 1, exit: 2, board: 3 };
const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** Follow the actual line geometry. The walking figure illustrates a change of
 * platforms, never an inferred street exit or a specific path through a station. */
export function NoticePassage({ map, sys, step }: { map: MapLibreMap; sys: StaticSystem; step: StepMap }) {
  const cue = step.passage!;
  const { action, first, count, duration, path } = cue;
  const change = action === "change";
  const color = change ? "#1963c8" : action === "pass" ? "#b91c32" : "#007654";
  const line = step.tracks![0].line;
  const measures = sys.stopM[line];
  const stations = useMemo(() => new Map(sys.stations.features.map(f => [f.properties.id, f.properties.name])), [sys]);
  const label = useRef<HTMLDivElement>(null), name = useRef<HTMLSpanElement>(null);
  const access = useRef<HTMLSpanElement>(null);
  const rider = useRef<HTMLDivElement>(null), train = useRef<HTMLDivElement>(null);
  const { lines } = useNoticeLines(words, useAppLang());
  const elapsed = useRef(0);
  useEffect(() => { elapsed.current = 0; }, [path, first, action]);
  useEffect(() => {
    if (!measures || path.some(id => measures[id] == null)) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now() - elapsed.current;
    const up = measures[path[0]] < measures[path.at(-1)!];
    let raf = 0;
    let framed = -1;
    const follow = !cue.overview && !reduced;
    // Only the playback clock starts a glide. The move listener below
    // reprojects markers without starting a second camera animation.
    const frame = (index: number) => {
      if (!follow || framed === index) return;
      const center = posAtMeasure(sys, line, measures[path[first + index]]);
      if (!center) return;
      const padding = measureCover(map);
      const height = map.getContainer().clientHeight - padding.top - padding.bottom;
      const zoom = change ? 15.8 : Math.max(13.4, Math.min(14.8, 14.4 + Math.log2(Math.max(180, height) / 500)));
      map.easeTo({ center, zoom, padding, bearing: 0, pitch: 0,
        duration: framed < 0 ? 550 : action === "pass" ? 950 : 490 });
      framed = index;
    };
    const progressAt = (time: number) => clamp((time - 550) / (duration - 550)) * count;
    const indexAt = (progress: number) => Math.min(count - 1, Math.floor(progress));
    const render = () => {
      const time = elapsed.current;
      const progress = progressAt(time);
      const index = indexAt(progress);
      const u = progress - index;
      const i = first + index;
      const id = path[i], m = measures[id], prev = measures[path[i - 1]], next = measures[path[i + 1]] ?? m;
      const station = posAtMeasure(sys, line, m);
      if (!station || !label.current || !name.current || !train.current) return;
      const p = map.project(station);
      const lane = change ? 29 : LANE;
      const offset = rightOf(headingAt(sys, line, m, up), lane);
      const cross = clamp((u - .26) / .52);
      const pass = u < .5 ? m + (prev - m) * (.5 - u) : m + (next - m) * (u - .5);
      const along = action === "pass" ? pass : change ? m : prev + (m - prev) * clamp(u / .38);
      const point = map.project(posAtMeasure(sys, line, along) ?? station);
      const side = change && cross === 1 ? -1 : 1;
      train.current.style.transform = `translate(${point.x + side * offset[0]}px,${point.y + side * offset[1]}px) translate(-50%,-50%)`;
      const stationName = String(stations.get(id) ?? id);
      if (name.current.textContent !== stationName) name.current.textContent = stationName;
      if (access.current) access.current.style.display = index === 0 ? "flex" : "none";
      const width = label.current.offsetWidth / 2 + 6;
      // Leave the rail clear as the train passes the callout.
      const below = p.y < 125;
      const shift = action === "pass" && follow ? Math.sign(offset[0] * offset[1]) * (below ? 1 : -1) * width : 0;
      const x = Math.max(width, Math.min(map.getContainer().clientWidth - width, p.x + shift));
      const arrival = action === "exit" || action === "board" ? .37 : 0;
      const bounce = reduced ? 0 : 7 * Math.sin(Math.PI * clamp((u - arrival) * 5));
      label.current.style.transform = `translate(${x}px,${p.y + (below ? 48 : -50) - bounce}px) translate(-50%,${below ? 0 : -100}%)`;
      label.current.style.visibility = time < 530 || u < arrival ? "hidden" : "visible";
      if (rider.current) {
        const f = action === "board" ? 1 - clamp((u - .4) / .45) : clamp((u - .4) / .45);
        const distance = change ? 1 - 2 * cross : 1 + f * 5;
        const arc = change ? 36 * Math.sin(Math.PI * cross) : 0;
        rider.current.style.transform = `translate(${p.x + distance * offset[0]}px,${p.y + distance * offset[1] + arc}px) translate(-50%,-50%)`;
        rider.current.style.visibility = (change ? cross > 0 && cross < 1 : f > .1) && time > 530 ? "visible" : "hidden";
      }
    };
    const tick = () => {
      if (cue.playing) elapsed.current = Math.min(duration, performance.now() - start);
      frame(indexAt(progressAt(elapsed.current)));
      render();
      if (cue.playing && elapsed.current < duration) raf = requestAnimationFrame(tick);
    };
    // Let the sheet and the previous step's camera settle before taking control.
    const resize = () => { framed = -1; frame(indexAt(progressAt(elapsed.current))); };
    raf = requestAnimationFrame(tick);
    map.on("resize", resize);
    map.on("move", render);
    return () => { cancelAnimationFrame(raf); map.off("resize", resize); map.off("move", render); if (follow && map.isMoving()) map.stop(); };
  }, [map, sys, cue.playing, cue.overview, action, change, count, duration, first, line, measures, path, stations]);
  return createPortal(
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <div ref={train} className="absolute left-0 top-0 grid h-7 w-7 place-items-center rounded-full border-2 border-white text-base font-bold text-white shadow-lg motion-reduce:hidden" style={{ background: lineColor(line) }}>{line}</div>
      {action !== "pass" && <div ref={rider} className="absolute left-0 top-0 rounded-full bg-amber-300 p-0.5 text-slate-950 shadow-lg motion-reduce:hidden"><PersonStanding size={23} strokeWidth={2.7} /></div>}
      <div ref={label} data-testid="notice-passage" data-action={action} style={{ background: color, visibility: "hidden" }}
        className="absolute left-0 top-0 max-w-[184px] rounded-xl border border-white/75 px-3 py-1.5 text-center text-sm font-bold leading-tight text-white shadow-lg">
        <span ref={name} className="block text-xs font-medium" />
        {lines[actions[action]]}
        {cue.accessible && <span ref={access} className="mt-1 flex items-center gap-1 border-t border-white/40 pt-1 text-xs font-medium"><Accessibility className="shrink-0" size={17} />{lines[4]}</span>}
      </div>
    </div>, map.getCanvasContainer());
}
