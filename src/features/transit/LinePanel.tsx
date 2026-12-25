import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useFlag } from "@/lib/flags";
import { Marker, type Map as MaplibreMap } from "maplibre-gl";
import { X } from "lucide-react";
import { lineColor } from "@/lib/transit/bullets";
import { useSharedLocation } from "@/lib/geo/sharedLocation";
import { confirmBoarding } from "@/lib/transit/activeTrip";
import { setSelectedLine, useSelectedLine } from "@/lib/transit/selectedLine";
import { useMapState } from "@/lib/store/MapStateContext";
import { framePadding } from "@/lib/map/mapCover";
import { showView } from "@/lib/map/viewChange";
import { closeSheets, sendScreen, useScreen, useScreenSize } from "@/lib/sheet/sheet";
import { heldTrains } from "@/lib/transit/holds";
import { setAlertFocus, useShuttleFocus } from "./alertFocus";
import { useAlerts, useAlertsBetween, useNow, useTransitData } from "./hooks";
import { setLineDay, useLineDay } from "@/lib/transit/lineDay";
import { PERIODS, inEffect, occurrence, periodAt, periodFor, type PeriodKey } from "@/lib/transit/periods";
import { boardingArrivals, subwayCountdown } from "./model";
import { TONE, allLineNotices, type LineNotice } from "./lineNotices";
import { NoticeIcon, noticeKind } from "./noticeKind";
import { PullSheet } from "@/components/PullSheet";
import { unlockAudio } from "@/lib/voice/audioUnlock";
import { useLineKeys } from "./useLineKeys";
import type { Vehicle } from "./model";
import type { SheetLevel } from "@/components/sheetSwipe";

// Loaded with the first notice opened, so the line panel itself stays small.
const NoticeDiagram = lazy(() => import("./NoticeDiagram"));
const OutageWalkCard = lazy(() => import("./OutageWalkCard"));

const GLASS = "border border-[rgba(148,163,184,0.18)] bg-[rgba(15,23,42,0.6)] backdrop-blur-[10px]";

const SVG = (body: string) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
/** An elevator (a cab with up and down arrows) or an escalator (a rising step line) ahead of an outage tag (owner, 2026-10-27). */
export function tagIcon(label: string): string | null {
  if (/elevator/i.test(label)) return SVG('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 10l3-3 3 3M9 14l3 3 3-3"/>');
  if (/escalator/i.test(label)) return SVG('<path d="M3 19h5l8-12h5"/><path d="M8 19l8-12"/><circle cx="17" cy="4" r="1.2" fill="currentColor"/>');
  return null;
}

/** A skipped stop reads as trouble: red ring, red tag, white words (owner, 2026-10-27: the grey tag was barely visible). */
const SKIP = { color: "#dc2626", glow: "rgba(220,38,38,0.28)" };

/** The ring and label for one affected station, as plain DOM so it matches the design exactly. */
function ringMarker(color: string, glow: string, label: string): HTMLElement {
  const skip = /skipped/i.test(label);
  if (skip) ({ color, glow } = SKIP);
  const el = document.createElement("div");
  // No `position` here: MapLibre's marker class places the element absolutely, which also anchors the label.
  el.style.cssText = "width:34px;height:34px;pointer-events:none";
  const ring = document.createElement("div");
  ring.style.cssText = `width:34px;height:34px;box-sizing:border-box;border-radius:17px;border:3px solid ${color};box-shadow:0 0 0 6px ${glow}`;
  const tag = document.createElement("div");
  const icon = tagIcon(label);
  if (icon) tag.innerHTML = icon;
  tag.append(label);
  tag.style.cssText = `position:absolute;left:39px;top:5px;display:flex;align-items:center;gap:5px;padding:4px 8px;border-radius:8px;background:${color};color:${skip ? "#ffffff" : "#111827"};font:700 12px Inter,system-ui,sans-serif;white-space:nowrap;border:1.5px solid rgba(17,24,39,0.55);box-shadow:0 1px 4px rgba(0,0,0,0.35)`;
  el.append(ring, tag);
  return el;
}

/** Ring the picked notice's stations and take the map to them: tapping a notice is asking where it is. */
function useNoticeRings(map: MaplibreMap | undefined, notice: LineNotice | null, panel: HTMLElement | null, sheet: boolean) {
  const { walking } = useMapState();
  const walkingRef = useRef(walking);
  walkingRef.current = walking;
  const bused = Boolean(useShuttleFocus());
  // The notice already taken out of street view: the sheet moving must not take you out again.
  const leftFor = useRef<string | null>(null);
  useEffect(() => {
    if (!notice) leftFor.current = null;
    // A shuttle notice's stops are drawn by the map itself, each named as a bus stop or the place to change.
    if (!map || !notice?.stations.length || bused) return;
    const tone = TONE[notice.tone];
    // A service notice's walk draws its own tracks, skips and labels (NoticeMapLayers); rings are for outages.
    const markers = notice.alert ? [] : notice.stations.map((s) => new Marker({ element: ringMarker(tone.color, tone.glow, s.label) }).setLngLat(s.coord).addTo(map));
    // The ring's tag names each skip and its direction: the station's own "Skipped …-bound" words would print under it.
    const quiet = map.getLayer("transit-skip") ? "transit-skip" : null;
    if (quiet) map.setPaintProperty(quiet, "text-opacity", 0);
    // An alert's own focus already fits the affected stretch (TransitLayer); only outages are framed here.
    if (!notice.alert) {
      // A phone's line sheet is a map cover at the bottom (the map's padding clears it): frame under the quick buttons.
      // The side panel on wider screens sits at the top: frame below it, above the chat bar.
      const top = sheet ? 80 : Math.round((panel?.getBoundingClientRect().bottom ?? 120) + 24);
      const bottom = sheet ? 24 : (parseInt(getComputedStyle(document.documentElement).getPropertyValue("--chat-bar-h"), 10) || 0) + 40;
      const xs = notice.stations.map((s) => s.coord[0]), ys = notice.stations.map((s) => s.coord[1]);
      const bounds: [[number, number], [number, number]] = [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]];
      const padding = framePadding(map, { top, bottom, left: 40, right: sheet ? 72 : 140 });
      // Street view: the flat map framed on it; "Back to street view" resumes the walk.
      if (walkingRef.current) {
        if (leftFor.current !== notice.id) showView("map", null, null, { frame: { bounds, padding, maxZoom: 15 } });
      } else map.fitBounds(bounds, { padding, maxZoom: 15, duration: 700 });
      leftFor.current = notice.id;
    }
    return () => {
      markers.forEach((m) => m.remove());
      if (quiet && map.getLayer(quiet)) map.setPaintProperty(quiet, "text-opacity", 1);
    };
  }, [map, notice, panel, sheet, bused]);
}

/** The time now in ms, a minute at a time: enough to move the picked time button across 6 AM and 9 PM. */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/**
 * The selected subway line (#370): one card headed by the line, its notice count
 * and a close button, listing the line's notices; folded, just the pill.
 * Tapping a notice opens its full text and rings its stations on the map.
 */
export function LinePanel({ map, route, onFollow, trains = () => [] }: { map: MaplibreMap | undefined; route: string; onFollow: (key?: string) => void; trains?: () => Vehicle[] }) {
  const data = useTransitData(["subway"]);
  const nowAlerts = useAlerts(true).data;
  // Four time buttons (docs/PLAN-notice-walks.md, step 5): the one for the New York time now is picked on open,
  // or the one an answer asked about ("this weekend"). The clock moves the picked button across 6 AM and 9 PM.
  const asked = useLineDay();
  const clock = useMinuteClock();
  const current = periodAt(clock);
  const [chosen, setChosen] = useState<PeriodKey | null>(() => (asked ? periodFor(asked) : null));
  useEffect(() => { if (asked) setChosen(periodFor(asked)); }, [asked]);
  const period = chosen ?? current;
  // The period under way shows what is running now; another asks for its next occurrence's planned work.
  const isNow = period === current;
  // Periods change on the hour: working it out once an hour keeps the notices (and their map rings) steady between.
  const hour = Math.floor(clock / 3_600_000);
  const occ = useMemo(() => occurrence(period, hour * 3_600_000), [period, hour]);
  const ahead = useAlertsBetween(isNow ? null : occ);
  const alerts = isNow ? nowAlerts : ahead.data;
  const sys = data.subway?.stat;
  const live = data.subway?.live;
  // Held trains first: they are happening now, on this line (src/lib/transit/holds.ts). Not part of another period.
  // Another period lists only what is in effect in its own hours: a Saturday-night skip is not on Weekend day.
  const notices = useMemo(() => {
    const list = alerts?.alerts ?? [], outs = alerts?.outages ?? [];
    return isNow
      ? allLineNotices(route, heldTrains(live).values(), list, outs, sys)
      : allLineNotices(route, [], list.filter((a) => inEffect(a.windows?.length ? a.windows : [[a.start ?? 0, a.end ?? 0]], occ.spans)), outs.filter((o) => inEffect([[o.from ?? 0, o.to ?? 0]], occ.spans)), sys);
  }, [route, alerts, sys, live, isNow, occ]);
  // Preload notice walk chunks when a line opens so tapping a notice does not spend user activation on a chunk download (#378).
  useEffect(() => {
    void import("./NoticeDiagram");
    void import("./OutageWalkCard");
  }, []);
  // The day goes with the line: closing it (or another line) starts again from now.
  useEffect(() => () => setLineDay(null), []);
  const [picked, setPicked] = useState<string | null>(null);
  // The notice opened by a tap, which starts its spoken walk; one opened for an answer stays quiet.
  const [tapped, setTapped] = useState<string | null>(null);
  // A new line starts with every notice closed; opened from an answer about its trouble, with that trouble open.
  const trouble = useSelectedLine()?.trouble ?? false;
  const troubleNotice = trouble ? notices.find((n) => n.alert && n.tone !== "access" && n.stations.length) ?? notices.find((n) => n.alert && n.tone !== "access") : undefined;
  useEffect(() => { setPicked(null); setTapped(null); }, [route]);
  useEffect(() => { if (troubleNotice) setPicked(troubleNotice.id); }, [route, troubleNotice?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelEl, setPanelEl] = useState<HTMLElement | null>(null);
  const wide = useScreenSize() === "wide";
  // On a phone a picked line opens as a sheet over the chat, one step up; swipe down for just its line.
  const [level, setLevel] = useState<SheetLevel>(1);
  useEffect(() => setLevel(1), [route]);
  const pickedNotice = notices.find((n) => n.id === picked) ?? null;
  // The line is a view of the one sheet at every size: the phone's bottom sheet, the left card from 640 px.
  const home = useFlag("agentHome");
  useNoticeRings(map, pickedNotice, panelEl, home || !wide);
  // The picked alert draws its affected stretch, skipped stops and detour on the map, the rest dimmed.
  const pickedAlert = pickedNotice?.alert ?? null;
  useEffect(() => {
    if (!pickedAlert) return;
    setAlertFocus(pickedAlert);
    return () => setAlertFocus(null);
  }, [pickedAlert]);
  const ride = useSelectedLine()?.ride;
  const now = useNow(Boolean(ride));
  const location = useSharedLocation();
  const locationReady = location.status === "on" && !location.error && (location.accuracy ?? Infinity) <= 45 &&
    location.fixAt != null && now * 1000 - location.fixAt <= 15000;
  const board = ride && sys ? boardingArrivals(sys, data.subway?.live, route, ride.from, ride.to, now) : null;
  const { walking } = useMapState();
  // Arrows step along the line, train or station, and across to another line; Escape leaves it.
  useLineKeys(map, route, useSelectedLine()?.train ?? null, sys, trains, walking);
  const info = sys?.routes[route];
  const color = info?.color ?? lineColor(route);
  const text = info?.text ?? "#ffffff";
  const count = notices.length;
  const name = info?.name && info.name !== route ? info.name : "";
  // On a phone the open answer or orb wins: the panel folds to its pill, and tapping the pill opens it again (src/lib/sheet/sheetMachine.ts).
  useEffect(() => { sendScreen({ type: "LINE", on: true }); return () => sendScreen({ type: "LINE", on: false }); }, []);
  // The classic layout (agentHome off) keeps the right-hand panel on wide screens, folding to its pill under an answer.
  const folded = useScreen((v) => v.line === "pill");
  const sheet = home || (!wide && !folded);
  useEffect(() => setPanelEl(panelRef.current), [sheet, level, folded]);
  const pillLabel = (
    <>
      <span className="flex h-8 w-8 items-center justify-center rounded-full text-[16px] font-bold" style={{ background: color, color: text }} aria-hidden>
        {info?.short ?? route}
      </span>
      <span className="pr-1.5 text-[14px] font-semibold">
        <span className="sr-only">{route} line, </span>
        {name ? <span className="mr-1.5 inline-block max-w-[150px] truncate align-bottom lg:max-w-[200px]">{name}</span> : null}
        <span className={name ? "font-medium text-[#cbd5e1]" : ""}>{count === 1 ? "1 notice" : `${count} notices`}</span>
      </span>
    </>
  );

  const boardEl = board ? (
          <div data-testid="line-board" className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5 text-[14px]">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">Next {route} at {board.name}</div>
              {board.toward ? <div className="truncate text-[13px] text-neutral-300">Toward {board.toward}</div> : null}
              {board.times.length ? null : <div className="mt-1 text-[13px] text-neutral-300">No live times for this stop right now.</div>}
            </div>
            {/* The next trains stack at the right, soonest on top. */}
            {board.times.length ? (
              <div data-testid="line-times" className="flex shrink-0 flex-col items-end gap-1" aria-live="polite">
                {board.times.map((t) => {
                  return <span key={t} className="rounded-full bg-[#F7B500]/20 px-2.5 py-0.5 text-[13px] font-semibold text-[#F7B500]">{subwayCountdown(t, now)}</span>;
                })}
              </div>
            ) : null}
          </div>
        ) : null;
  // An alert, or an elevator or escalator outage (plan step 6), opens as a walk that reads itself out (owner, 2026-11-07).
  const walksOf = (n: LineNotice) => Boolean(n.alert) || Boolean(n.outages?.length);
  const walkEl = (n: LineNotice) => (
    <Suspense fallback={null}>
      {n.alert ? <NoticeDiagram alert={n.alert} sys={sys} route={route} auto={tapped === n.id} /> : n.outages ? <OutageWalkCard outages={n.outages} sys={sys} auto={tapped === n.id} /> : null}
    </Suspense>
  );
  // On a phone the open notice is a smaller view at the sheet's first height, so the map keeps its room
  // (docs/design/notice-ask-preview.html); Back returns to the line and its notices.
  const [noticeLevel, setNoticeLevel] = useState<SheetLevel>(1);
  useEffect(() => setNoticeLevel(1), [picked]);
  // Only a tap opens it: a notice picked for an answer ("how is the 2?") stays open in the list, under its line.
  const openWalk = pickedNotice && walksOf(pickedNotice) && tapped === pickedNotice.id ? pickedNotice : null;
  const noticeSheet = openWalk ? (
    <PullSheet key={`notice:${openWalk.id}`} tag={`notice:${openWalk.id}`} testId="notice-sheet" label={openWalk.title} level={noticeLevel} onLevel={setNoticeLevel}
      onClose={() => { setPicked(null); setTapped(null); }}
      header={<div className="flex min-h-11 min-w-0 items-center gap-2.5">
        <NoticeIcon kind={noticeKind(`${openWalk.title} ${openWalk.body}`, { kind: openWalk.alert?.kind ?? (openWalk.tone === "delay" ? "delay" : undefined), reroute: openWalk.alert?.reroute })} color={TONE[openWalk.tone].dot} className="h-4 w-4 shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[15px] font-semibold">{openWalk.title}</span>
          {openWalk.meta ? <span className="truncate text-[12.5px] text-[#cbd5e1]">{openWalk.meta}</span> : null}
        </span>
      </div>}>
      <div data-testid="notice-body" className="pull-sheet-body mt-2 text-[#f1f5f9]">{walkEl(openWalk)}</div>
    </PullSheet>
  ) : null;
  const noticesEl = (inSheet: boolean) => count ? (
          <ul className={`line-notices flex ${inSheet ? "" : picked ? "max-h-[min(380px,45dvh)]" : "max-h-[150px]"} min-h-0 flex-col gap-2 ${inSheet ? "" : "overflow-y-auto overscroll-contain pr-1.5"}`} aria-label={`${route} line notices`}>
            {notices.map((n) => {
              const open = n.id === picked;
              const tone = TONE[n.tone];
              const walks = walksOf(n);
              return (
                <li key={n.id} className="flex flex-col gap-1.5">
                  <button type="button" aria-expanded={open} data-notice={n.id} onClick={(e) => {
                      unlockAudio();
                      // In the sheet, a notice picked for an answer opens its walk on the first tap.
                      const shut = open && !(inSheet && walks && tapped !== n.id);
                      setPicked(shut ? null : n.id);
                      setTapped(shut ? null : n.id);
                      // An alert opens as its diagram under the title: bring both into the sheet's view.
                      const row = e.currentTarget.parentElement;
                      if (!open && walks) requestAnimationFrame(() => row?.scrollIntoView({ block: "start", behavior: "smooth" }));
                    }}
                    className={`flex w-full items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left text-[14px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500] ${open ? "border-[#F7B500]/55 bg-[#F7B500]/15" : "border-white/10 bg-white/[0.06] hover:bg-white/[0.10]"}`}>
                    <NoticeIcon kind={noticeKind(`${n.title} ${n.body}`, { kind: n.alert?.kind ?? (n.tone === "delay" ? "delay" : undefined), reroute: n.alert?.reroute })} color={tone.dot} className="mt-[2px] h-4 w-4 shrink-0" />
                    <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                      {/* Closed: one line each; the full text opens on tap. An open alert keeps its one-line label: its card says it all, the dates too (#198). */}
                      <span className={`font-semibold ${open && !n.alert ? "" : "truncate"}`}>{n.title}</span>
                      {n.meta && !(open && n.alert?.period) ? <span className={`text-[13px] text-neutral-300 ${open ? "" : "truncate"}`}>{n.meta}</span> : null}
                      {open && !walks && n.body !== n.title ? <span className="mt-1 whitespace-pre-line text-[13px] leading-[1.45] text-neutral-200">{n.body}</span> : null}
                    </span>
                    <span aria-hidden className="mt-0.5 text-neutral-400 transition-transform" style={{ transform: `rotate(${open ? 180 : 0}deg)` }}>⌄</span>
                  </button>
                  {/* In the sheet a walk opens as its own smaller view over the line (noticeSheet); the old card opens it here. */}
                  {open && walks && !inSheet ? <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-3">{walkEl(n)}</div> : null}
                </li>
              );
            })}
          </ul>
        ) : null;
  // Four small buttons on one row, as the approved preview draws them (docs/design/notice-walks-preview.html).
  const dayEl = (
    <div className="flex flex-col gap-1">
      <div role="group" aria-label="Show notices for" data-testid="line-day" className="flex gap-1">
        {PERIODS.map(([k, name]) => (
          <button key={k} type="button" aria-pressed={k === period} data-period={k}
            onClick={() => { setChosen(k === current ? null : k); setLineDay(null); setPicked(null); setTapped(null); }}
            className={`min-h-8 whitespace-nowrap rounded-full border px-2 text-[11px] font-semibold leading-tight transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500] sm:px-2.5 sm:text-[12px] ${k === period ? "border-transparent bg-white text-[#0B0B0B]" : "border-white/15 bg-white/[0.06] text-neutral-200 hover:bg-white/[0.12]"}`}>
            {k === current ? <span aria-hidden className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-green-500 align-[1px]" /> : null}
            {name}
          </button>
        ))}
      </div>
      <p data-testid="line-period" className="text-[12px] text-neutral-400">
        {occ.label}{!isNow && ahead.isLoading ? <span aria-live="polite"> · Checking…</span> : null}
      </p>
    </div>
  );
  const noneEl = !isNow && !ahead.isLoading && !count
    ? <p className="text-[13px] text-neutral-300" data-testid="line-day-none">No changes on the {route} then. Trains run as scheduled.</p> : null;
  // No "Other ways" here: trips are asked in the chat (owner, 2026-11-07).
  const [boardError, setBoardError] = useState(false);
  const actionsEl = (
    <div className="flex w-full flex-wrap gap-1">
    {ride && !locationReady && <button type="button" className="task-action flex-1 whitespace-nowrap" onClick={() => {
      if (confirmBoarding(route)) setSelectedLine(null);
      else setBoardError(true);
    }}>I’m on the {route}</button>}
    <button type="button" disabled={!!ride && !board?.nextKey} onClick={() => onFollow(board?.nextKey ?? undefined)}
      className="h-10 flex-1 whitespace-nowrap rounded-full disabled:opacity-50 border border-white/15 bg-white/[0.08] text-[13px] font-semibold text-white transition hover:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7B500]">
      {ride ? "Follow next train" : "Follow a train"}
    </button>
    {ride && boardError && <span role="status" className="w-full text-xs">Trip stops unavailable. Try again.</span>}
    </div>
  );

  if (sheet) {
    return (
      <>
      {/* A new line is a new view: it comes to the top of the sheet even when another line was under a station. */}
      <PullSheet key={route} tag={`line:${route}`} testId="line-panel" label={`${route} line`} level={level} onLevel={setLevel} onClose={() => setSelectedLine(null)}
        header={<div className="flex items-center gap-2">
          <button type="button" data-testid="line-pill" aria-expanded={level > 0} aria-label={`Show the ${route} line`} onClick={() => setLevel((l) => (l === 0 ? 1 : l))}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]">{pillLabel}</button>
          {/* Close empties the one phone sheet (a station under the line too); Back, drawn by the sheet, returns to it. */}
          <button type="button" aria-label="Close line" onClick={closeSheets} className="task-action task-close"><X className="h-[18px] w-[18px]" strokeWidth={2.5} aria-hidden /></button>
        </div>}>
        <div ref={panelRef} data-testid="line-body" className="pull-sheet-body mt-2 flex flex-col gap-2.5 text-[#f1f5f9]">
          {actionsEl}
          {boardEl}
          {dayEl}
          {noticesEl(true)}
          {noneEl}
        </div>
      </PullSheet>
      {noticeSheet}
      </>
    );
  }
  const card = (
    // One card: the line and its close button head it, then the board, the notices and the actions,
    // all on the same left edge (owner, 2026-10-27).
    <div className="pointer-events-auto flex min-h-0 flex-col rounded-[22px] border border-[#263449] bg-[rgba(15,23,42,0.92)] shadow-[0_10px_30px_rgba(0,0,0,0.4)] backdrop-blur-[14px]">
      <div className="flex items-center gap-2 py-2 pl-2.5 pr-2">
        <div data-testid="line-pill" className="flex min-w-0 flex-1 items-center gap-2.5">{pillLabel}</div>
        <button type="button" aria-label="Close line" onClick={() => setSelectedLine(null)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#cbd5e1] hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]">
          <X className="h-[18px] w-[18px]" strokeWidth={2.5} aria-hidden />
        </button>
      </div>
      <div ref={panelRef} data-testid="line-body" className="flex min-h-0 flex-col gap-2.5 border-t border-[rgba(148,163,184,0.16)] p-2.5">
        {boardEl}
        {dayEl}
        {noticesEl(false)}
        {noneEl}
        {actionsEl}
      </div>
    </div>
  );
  return (
    <div
      data-testid="line-panel"
      data-map-cover
      className="pointer-events-none absolute left-4 right-4 z-[44] flex flex-col gap-3 font-[Inter,system-ui,sans-serif] text-[#f1f5f9] sm:left-auto sm:w-[360px] md:w-[380px] lg:w-[400px]"
      // The old layout keeps its Layers button at the top right: the card starts below it.
      style={{ top: `calc(env(safe-area-inset-top) + ${home ? 16 : 64}px)`, maxHeight: `calc(100% - env(safe-area-inset-top) - var(--chat-bar-h, 0px) - ${home ? 32 : 80}px)` }}
    >
      {folded ? (
        <div className="flex items-center justify-between">
          <button type="button" aria-expanded={false} aria-label={`Show the ${route} line`} data-testid="line-pill" onClick={() => sendScreen({ type: "SHOW_LINE" })}
            className={`pointer-events-auto flex h-11 items-center gap-2.5 rounded-[22px] pl-1.5 pr-2 ${GLASS} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]`}>
            {pillLabel}
          </button>
          <button type="button" aria-label="Close line" onClick={() => setSelectedLine(null)}
            className={`pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full ${GLASS} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]`}>
            <X className="h-[18px] w-[18px]" strokeWidth={2.5} aria-hidden />
          </button>
        </div>
      ) : (
        card
      )}
    </div>
  );
}
