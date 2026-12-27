import { Accessibility, ArrowRight, Box, ChevronDown, ExternalLink, Footprints } from "lucide-react";
import { Fragment, useState } from "react";
import { matchSchematicEntry, type SchematicIndexEntry } from "@/lib/map/schematicRegistry";
import { unlockAudio } from "@/lib/voice/audioUnlock";
import { openStationSchematic, useSchematicIndex, type StationSchematicOpen } from "@/lib/map/schematicStore";
import { appleMapsUrl, googleMapsUrl } from "./openInMaps";
import { RouteBullet } from "./TripSummary";
import type { Leg, Trip, TripCore } from "./schema";
import { routeOptions, tripSteps } from "./tripOptions";

function isAirportSchematic(entry: SchematicIndexEntry | null): entry is SchematicIndexEntry {
  return Boolean(entry && (entry.id.startsWith("laguardia-terminal-") || entry.id.startsWith("jfk-terminal-")));
}

function simulateTarget(
  entries: readonly SchematicIndexEntry[],
  outOfServiceEquipment: string[],
  leg: Leg,
  nextRide?: Extract<Leg, { kind: "ride" }>,
  prevRide?: Extract<Leg, { kind: "ride" }>,
  prevLeg?: Leg,
  stepFreeTrip?: boolean,
  isLastStep?: boolean,
  tripDest?: string,
): StationSchematicOpen {
  if (!entries.length) return null;
  const playback = { autoPlay: true, outOfServiceEquipment };
  if (leg.kind === "enter") {
    const match = matchSchematicEntry(entries, leg.station.id, leg.station.name);
    if (!match) return null;
    const walkIn = prevLeg?.kind === "walk" && prevLeg.coords.length >= 2 ? prevLeg : undefined;
    return {
      ...playback,
      schematicId: match.id,
      mode: "board",
      nearGeo: [leg.portal.lon, leg.portal.lat],
      approachPath: walkIn?.coords,
      approachDistanceM: walkIn?.distanceM,
      targetRoute: nextRide?.mode === "subway" ? nextRide.route : undefined,
      stepFree: Boolean(leg.portal.stepFree || leg.portal.elevatorOnly),
    };
  }
  if (leg.kind === "exit") {
    const match = matchSchematicEntry(entries, leg.station.id, leg.station.name);
    if (!match) return null;
    return {
      ...playback,
      schematicId: match.id,
      mode: "exit",
      nearGeo: [leg.portal.lon, leg.portal.lat],
      targetRoute: prevRide?.mode === "subway" ? prevRide.route : undefined,
      stepFree: Boolean(leg.portal.stepFree || leg.portal.elevatorOnly),
    };
  }
  if (leg.kind === "ride" && leg.mode === "subway" && leg.fromStop) {
    const match = matchSchematicEntry(entries, null, leg.fromStop);
    if (!match) return null;
    return prevRide?.mode === "subway"
      ? { ...playback, schematicId: match.id, mode: "transfer", fromRoute: prevRide.route, targetRoute: leg.route }
      : { ...playback, schematicId: match.id, mode: "board", targetRoute: leg.route };
  }
  if (leg.kind === "ride" && leg.toStop) {
    const airport = matchSchematicEntry(entries, null, leg.toStop);
    if (isAirportSchematic(airport)) {
      return { ...playback, schematicId: airport.id, mode: "board", stepFree: Boolean(stepFreeTrip) };
    }
  }
  if (leg.kind === "walk" && isLastStep) {
    const airport = matchSchematicEntry(entries, null, leg.label) ?? (tripDest ? matchSchematicEntry(entries, null, tripDest) : null);
    if (isAirportSchematic(airport)) {
      return { ...playback, schematicId: airport.id, mode: "board", stepFree: Boolean(stepFreeTrip) };
    }
  }
  return null;
}

/**
 * Google Maps' transit directions in the trip sheet (owner, 2026-11-29): the route options as rows, line
 * bullets in order with arrows between them, times, minutes, walking and where you change; the picked one
 * highlighted, and its steps under the list. Tapping a row picks that route; tapping a step shows it on the map.
 */
export function TripRoutes({ trip, onPick, onLeg }: { trip: Trip; onPick?: (t: TripCore) => void; onLeg?: (l: Leg) => void }) {
  const options = routeOptions(trip);
  const steps = tripSteps(trip);
  const schematics = useSchematicIndex();
  const notices = [...(trip.elevators ?? []), ...(trip.impacts ?? []).map((impact) => impact.text)];
  const equipment = [...new Set(notices.join(" ").toUpperCase().match(/\bE[LS]\d+[A-Z]*\b/g) ?? [])];
  const [openIn, setOpenIn] = useState(false);
  const pickedOption = options.find((o) => o.trip.id === trip.id);
  return <div className="flex flex-col gap-3">
    {options.length > 1 ? <div role="radiogroup" aria-label="Routes" data-testid="trip-routes" className="flex flex-col gap-1.5">
      {options.map((o) => {
        const picked = o.trip.id === trip.id;
        const blocked = o.trip.impacts?.some((i) => i.blocks);
        return <button type="button" role="radio" aria-checked={picked} key={o.trip.id} data-testid="trip-route"
          onClick={() => { if (!picked) onPick?.(o.trip); }}
          className={`flex w-full min-w-0 flex-col gap-1 rounded-[14px] border px-3 py-2 text-left ${picked ? "border-sky-400/80 bg-sky-500/15" : "border-slate-500/30 hover:bg-slate-800/60"}`}>
          <span className="flex w-full min-w-0 items-center gap-2">
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1" aria-label={o.rides.length ? o.rides.map((r) => r.route).join(" then ") : "Walk"}>
              {o.rides.length ? o.rides.map((r, i) => <Fragment key={i}>
                {i ? <ArrowRight size={12} className="shrink-0 text-slate-400" aria-hidden /> : null}
                <RouteBullet route={r.route} mode={r.mode} color={r.color} />
              </Fragment>) : <Footprints size={16} aria-hidden />}
            </span>
            <span className="shrink-0 text-[15px] font-bold tabular-nums">{o.minutes} min</span>
          </span>
          <span className="flex w-full min-w-0 flex-wrap items-center gap-x-2 text-[12px] text-slate-300">
            <span className="tabular-nums">{o.departs}–{o.arrives}</span>
            <span className="inline-flex items-center gap-0.5"><Footprints size={12} aria-hidden />{o.walkMinutes} min</span>
            {o.transfers.length ? <span className="min-w-0 truncate">Change at {o.transfers.join(", ")}</span> : null}
          </span>
          {o.fastest || o.stepFree || o.fewerTransfers || blocked ? <span className="flex flex-wrap gap-1 text-[11px] font-semibold">
            {blocked ? <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-red-200">Doesn't work that day</span> : null}
            {o.fastest && options.length > 1 ? <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-emerald-200">Fastest</span> : null}
            {o.fewerTransfers ? <span className="rounded-full bg-slate-500/30 px-2 py-0.5 text-slate-100">Fewer transfers</span> : null}
            {o.stepFree ? <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-500/20 px-2 py-0.5 text-sky-100"><Accessibility size={11} aria-hidden />Step-free</span> : null}
          </span> : null}
        </button>;
      })}
    </div> : null}
    <ol aria-label="Steps" data-testid="trip-steps" className="flex flex-col">
      {steps.map((s, i) => {
        const nextRide = steps.slice(i + 1).find((st) => st.leg.kind === "ride")?.leg as Extract<Leg, { kind: "ride" }> | undefined;
        const prevRide = [...steps.slice(0, i)].reverse().find((st) => st.leg.kind === "ride")?.leg as Extract<Leg, { kind: "ride" }> | undefined;
        const prevLeg = i > 0 ? steps[i - 1]?.leg : undefined;
        const sim = simulateTarget(
          schematics,
          equipment,
          s.leg,
          nextRide,
          prevRide,
          prevLeg,
          pickedOption?.stepFree,
          i === steps.length - 1,
          trip.destination.label,
        );
        return <li key={i} className="min-w-0">
          <div className="flex items-start gap-1">
            <button type="button" data-testid="trip-step-row" disabled={!onLeg} onClick={() => onLeg?.(s.leg)}
              className="flex min-h-11 min-w-0 flex-1 items-start gap-2 rounded-[10px] px-1.5 py-1.5 text-left hover:bg-slate-800/60">
              <span className="mt-0.5 flex w-6 shrink-0 justify-center">
                {s.ride ? <RouteBullet route={s.ride.route} mode={s.ride.mode} color={s.ride.color} /> : <span className="mt-1 h-2 w-2 rounded-full bg-slate-400" aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold leading-snug">{s.text}</span>
                {s.detail ? <span className="block text-[12px] leading-snug text-slate-300">{s.detail}</span> : null}
              </span>
            </button>
            {sim ? (
              <button
                type="button"
                data-testid="trip-simulate-inside"
                onClick={() => { unlockAudio(); openStationSchematic(sim); }}
                className="mt-1.5 inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-sky-400/50 bg-sky-500/15 px-2.5 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/25"
              >
                <Box size={12} aria-hidden />3D
              </button>
            ) : null}
          </div>
        </li>;
      })}
    </ol>
    {/* The same trip in another maps app (owner, 2026-11-29): one small control that opens a short list, never two big buttons. */}
    <div className="flex flex-col items-start gap-1" data-testid="trip-open-in">
      <button type="button" aria-expanded={openIn} onClick={() => setOpenIn((o) => !o)}
        className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[13px] font-semibold text-slate-200 hover:bg-slate-800/60">
        <ExternalLink size={14} aria-hidden />Open in…<ChevronDown size={14} className={`transition-transform ${openIn ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {openIn ? <div role="menu" aria-label="Open in" className="flex flex-col rounded-[12px] border border-slate-500/30 p-1">
        <a role="menuitem" href={googleMapsUrl(trip)} target="_blank" rel="noopener noreferrer" className="flex h-9 items-center rounded-[8px] px-3 text-[13px] text-slate-100 hover:bg-slate-800/60">Google Maps</a>
        <a role="menuitem" href={appleMapsUrl(trip)} target="_blank" rel="noopener noreferrer" className="flex h-9 items-center rounded-[8px] px-3 text-[13px] text-slate-100 hover:bg-slate-800/60">Apple Maps</a>
      </div> : null}
    </div>
  </div>;
}
