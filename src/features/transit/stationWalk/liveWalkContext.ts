/**
 * Pure live transit helpers for 3D station walks:
 * 1) Estimates total walk time (street + indoor + stairs/elevators) against live MTA arrivals
 *    so riders know whether they will catch the next train or wait on the platform.
 * 2) Reads live night/weekend MTA alert notices (skipped stops, suspensions, and platform changes)
 *    and resolves an alternate boarding direction (`N` / `S`) when trains switch platforms.
 */
import type { TransitAlert } from "../hooks";
import { stationOf, type StaticSystem } from "../model";
import { routeEnds, stationChanges } from "../alertFocus";
import { sameStation, towardEnd } from "@/lib/transit/serviceChanges";

export type PlatformWaitResult = {
  walkMin: number;
  waitMin: number;
  missedMin: number | null;
  summary: string;
  compactSummary: string;
  shortWait: string;
  arrivalSpeech: string;
};

/** Boarding buffer (seconds) so riders don't miss doors closing as they step onto the platform. */
const BOARDING_BUFFER_S = 15;

export function computePlatformWait(input: {
  route: string;
  streetDistM: number;
  indoorDistM: number;
  elevatorsCount: number;
  stairsCount: number;
  arrivalTimesSec: number[];
  nowSec: number;
}): PlatformWaitResult | null {
  const { route, streetDistM, indoorDistM, elevatorsCount, stairsCount, arrivalTimesSec, nowSec } = input;
  const upcoming = arrivalTimesSec
    .filter((t) => Number.isFinite(t) && t > nowSec)
    .sort((a, b) => a - b);
  if (!upcoming.length) return null;

  const street = Math.max(0, Math.min(3000, streetDistM));
  const indoor = Math.max(0, indoorDistM);
  const walkSec = Math.round(street / 1.25 + indoor / 1.15 + elevatorsCount * 22 + stairsCount * 10);
  const walkMin = Math.max(1, Math.round(walkSec / 60));

  const needed = nowSec + walkSec + BOARDING_BUFFER_S;
  const catchIdx = upcoming.findIndex((t) => t >= needed);
  if (catchIdx === -1) return null;

  const catchSec = upcoming[catchIdx];
  const waitSec = Math.max(0, catchSec - (nowSec + walkSec));
  const waitMin = Math.round(waitSec / 60);
  const missedSec = catchIdx > 0 ? upcoming[0] : null;
  const missedMin = missedSec !== null ? Math.max(1, Math.round((missedSec - nowSec) / 60)) : null;

  const shortWait = waitMin === 0 ? `${route} arriving` : `~${waitMin} min wait for ${route}`;
  const compactSummary =
    missedMin !== null
      ? `Misses ${missedMin}m ${route} · ~${waitMin}m wait`
      : waitMin === 0
        ? `~${walkMin}m walk · ${route} arriving`
        : `~${walkMin}m walk · ~${waitMin}m wait`;
  const summary =
    missedMin !== null
      ? `Misses ${missedMin} min ${route} · ~${waitMin} min wait for next`
      : waitMin === 0
        ? `~${walkMin} min walk · ${route} arrives as you reach platform`
        : `~${walkMin} min walk · ~${waitMin} min wait on platform`;
  const arrivalSpeech =
    waitMin === 0
      ? `You've reached the platform. Your ${route} train is arriving now.`
      : `You've reached the platform. About a ${waitMin} minute wait for the ${route} train.`;

  return { walkMin, waitMin, missedMin, summary, compactSummary, shortWait, arrivalSpeech };
}

export type WalkNoticeResult = {
  skipNotice: string | null;
  platformNotice: string | null;
  effectiveDirection: "N" | "S" | "";
};

function inferPlatformDir(label: string | null | undefined, sys: StaticSystem, route: string): "N" | "S" | null {
  if (!label) return null;
  if (/\buptown\b/i.test(label)) return "N";
  if (/\bdowntown\b/i.test(label)) return "S";
  const ends = routeEnds(sys, route);
  const endIdx = towardEnd(label, ends);
  if (endIdx === 0) return "N";
  if (endIdx === 1) return "S";
  return null;
}

/**
 * Resolves live MTA night/weekend notices for the target station, line, and direction.
 * When a platform-change alert says trains in your direction board from the opposite platform,
 * `effectiveDirection` switches automatically so the 3D walk guides you to the right track.
 */
export function resolveWalkNotices(input: {
  alerts: TransitAlert[];
  stat: StaticSystem | undefined;
  stopIds: string[];
  route: string;
  direction: "N" | "S" | "";
}): WalkNoticeResult {
  const { alerts, stat, stopIds, route, direction } = input;
  if (!stat || !alerts.length || !stopIds.length || !route) {
    return { skipNotice: null, platformNotice: null, effectiveDirection: direction };
  }

  const lineRoot = route.replace(/X$/, "");
  const normalizedIds = [...new Set(stopIds.map((s) => stationOf("subway", s)))];
  const changesByStation = stationChanges(alerts, stat);
  const stationNames = stat.stations.features
    .filter((f) => normalizedIds.includes(f.properties.id))
    .map((f) => f.properties.name);

  let skipNotice: string | null = null;
  let platformNotice: string | null = null;
  let effectiveDirection: "N" | "S" | "" = direction;

  for (const sid of normalizedIds) {
    const ch = changesByStation.get(sid);
    if (!ch) continue;
    for (const sk of ch.skips) {
      if (sk.route.replace(/X$/, "") !== lineRoot) continue;
      const skipDir = inferPlatformDir(sk.toward, stat, lineRoot);
      if (!sk.toward || !direction || skipDir === direction) {
        skipNotice = `MTA notice: ${lineRoot} ${sk.label.toLowerCase()} here`;
        break;
      }
    }
    if (!platformNotice) {
      const plat = ch.platform.find((p) => p.route.replace(/X$/, "") === lineRoot);
      if (plat) platformNotice = `Platform change: ${plat.notice}`;
    }
  }

  // Determine if a structured platform change specifically reroutes `direction` onto the opposite platform.
  for (const alert of alerts) {
    for (const ch of alert.changes ?? []) {
      if (ch.kind !== "platform" || ch.route.replace(/X$/, "") !== lineRoot) continue;
      const hitsStation = ch.names.some((n) => stationNames.some((sn) => sameStation(n, sn)));
      if (!hitsStation) continue;
      if (!platformNotice) platformNotice = `Platform change: ${ch.notice}`;
      const newDir = inferPlatformDir(ch.platform, stat, lineRoot);
      const affectedDir = inferPlatformDir(ch.toward, stat, lineRoot);
      if (newDir && (!affectedDir || !direction || affectedDir === direction)) {
        effectiveDirection = newDir;
      }
    }
  }

  return { skipNotice, platformNotice, effectiveDirection };
}
