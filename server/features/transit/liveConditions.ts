/**
 * Lightweight cached live conditions helper (5-borough local rain/snow + active
 * FloodNet/NWS flood hazards + active MTA service alerts) so /api/transit-segments
 * and /api/transit-bus-segments select condition-specific learned adjustments
 * without slowing user requests on upstream hiccups.
 */
import { loadActiveHazards } from "../../lib/floodHazards";
import { cached, getJson } from "../../lib/ttlCache";
import { noticeRoutes } from "./conditions";
import { loadAlerts } from "./routes";

export type ConditionKey = "normal" | "wet" | "alert" | "wet_alert";
export type BoroughCode = "MN" | "BK" | "QN" | "BX" | "SI";

export const BOROUGH_CENTROIDS: ReadonlyArray<{ code: BoroughCode; lat: number; lon: number }> = [
  { code: "MN", lat: 40.7831, lon: -73.9712 },
  { code: "BK", lat: 40.6782, lon: -73.9442 },
  { code: "QN", lat: 40.7282, lon: -73.7949 },
  { code: "BX", lat: 40.8448, lon: -73.8648 },
  { code: "SI", lat: 40.5795, lon: -74.1502 },
];

const NWS_ZONE_BOROUGH: Record<string, BoroughCode> = {
  NYZ072: "MN",
  NYZ073: "BX",
  NYZ074: "SI",
  NYZ075: "BK",
  NYZ076: "QN",
  NYZ176: "QN",
  NYZ178: "QN",
};

const SINGLE_BOROUGH_SUBWAY: Record<string, BoroughCode> = {
  SI: "SI",
  SIR: "SI",
  H: "QN",
  SR: "QN",
  FS: "BK",
  SF: "BK",
  GS: "MN",
  S: "MN",
};

export function boroughForCoord(lat: number, lon: number): BoroughCode {
  let best: BoroughCode = "MN";
  let bestDist = Infinity;
  const kx = Math.cos((lat * Math.PI) / 180);
  for (const c of BOROUGH_CENTROIDS) {
    const d = Math.hypot((c.lon - lon) * kx, c.lat - lat);
    if (d < bestDist) {
      bestDist = d;
      best = c.code;
    }
  }
  return best;
}

export function boroughForBusRoute(route: string): BoroughCode | null {
  const r = route.trim().toUpperCase();
  if (!r) return null;
  if (/^(BXM|BX)/.test(r)) return "BX";
  if (/^(QM|Q)/.test(r)) return "QN";
  if (/^(BM|B)/.test(r)) return "BK";
  if (/^(SIM|S|X)/.test(r)) return "SI";
  if (/^M/.test(r)) return "MN";
  return null;
}

export function boroughForSubwayRoute(route: string): BoroughCode | null {
  return SINGLE_BOROUGH_SUBWAY[route.trim().toUpperCase()] ?? null;
}

export function boroughForNwsZone(zoneId: string): BoroughCode | null {
  return NWS_ZONE_BOROUGH[zoneId.trim().toUpperCase()] ?? null;
}

export function conditionKey(wet: boolean, alert: boolean): ConditionKey {
  if (wet && alert) return "wet_alert";
  if (wet) return "wet";
  if (alert) return "alert";
  return "normal";
}

export function isWetWeather(code: number | null | undefined, precipMm: number | null | undefined): boolean {
  if (typeof precipMm === "number" && precipMm > 0.2) return true;
  if (typeof code !== "number") return false;
  return (code >= 51 && code <= 67) || (code >= 71 && code <= 77) || (code >= 80 && code <= 86) || code >= 95;
}

const WEATHER_URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${BOROUGH_CENTROIDS.map((b) => b.lat).join(",")}` +
  `&longitude=${BOROUGH_CENTROIDS.map((b) => b.lon).join(",")}&current=weather_code,precipitation`;

type OpenMeteoCurrent = { current?: { weather_code?: number; precipitation?: number } };

export type LiveConditions = {
  wet: boolean;
  wetBoroughs?: Set<BoroughCode>;
  floodBoroughs?: Set<BoroughCode>;
  floodSensorCount?: number;
  alertRoutes: Set<string>;
};

export async function loadLiveConditions(): Promise<LiveConditions> {
  const [weatherBoroughs, alertRoutes, hazards] = await Promise.all([
    cached("transit:live-wet-boroughs", 5 * 60_000, async () => {
      const wetSet = new Set<BoroughCode>();
      try {
        const raw = (await getJson(WEATHER_URL, undefined, 2500)) as OpenMeteoCurrent[] | OpenMeteoCurrent;
        if (Array.isArray(raw)) {
          raw.forEach((item, idx) => {
            const b = BOROUGH_CENTROIDS[idx];
            if (b && isWetWeather(item.current?.weather_code, item.current?.precipitation)) {
              wetSet.add(b.code);
            }
          });
        } else if (isWetWeather(raw.current?.weather_code, raw.current?.precipitation)) {
          for (const b of BOROUGH_CENTROIDS) wetSet.add(b.code);
        }
      } catch {
        /* keep clear fallback when weather API times out */
      }
      return [...wetSet];
    }),
    cached("transit:live-alerts", 3 * 60_000, async () => {
      try {
        const res = await loadAlerts();
        return [...noticeRoutes(res.alerts, Math.floor(Date.now() / 1000))];
      } catch {
        return [] as string[];
      }
    }),
    cached("transit:live-floods", 5 * 60_000, async () => {
      const floodSet = new Set<BoroughCode>();
      let sensorCount = 0;
      try {
        const h = await loadActiveHazards();
        sensorCount = h.sensors.length;
        for (const s of h.sensors) {
          floodSet.add(boroughForCoord(s.lat, s.lon));
        }
        for (const a of h.alerts) {
          if (!/flood/i.test(a.event)) continue;
          for (const z of a.zones ?? []) {
            const b = boroughForNwsZone(z);
            if (b) floodSet.add(b);
          }
        }
      } catch {
        /* keep empty flood set when hazard API is unavailable */
      }
      return { boroughs: [...floodSet], sensorCount };
    }),
  ]);

  const floodBoroughs = new Set<BoroughCode>(hazards.boroughs);
  const wetBoroughs = new Set<BoroughCode>([...weatherBoroughs, ...floodBoroughs]);
  return {
    wet: wetBoroughs.size > 0,
    wetBoroughs,
    floodBoroughs,
    floodSensorCount: hazards.sensorCount,
    alertRoutes: new Set(alertRoutes),
  };
}
