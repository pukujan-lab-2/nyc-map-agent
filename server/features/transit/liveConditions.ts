/**
 * Lightweight cached live conditions helper (rain/snow + active MTA alerts)
 * so /api/transit-segments and /api/transit-bus-segments select condition-specific
 * learned adjustments without slowing or failing user requests on upstream hiccups.
 */
import { cached, getJson } from "../../lib/ttlCache";
import { noticeRoutes } from "./conditions";
import { loadAlerts } from "./routes";

export type ConditionKey = "normal" | "wet" | "alert" | "wet_alert";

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
  "https://api.open-meteo.com/v1/forecast?latitude=40.75&longitude=-73.98&current=weather_code,precipitation";

export type LiveConditions = {
  wet: boolean;
  alertRoutes: Set<string>;
};

export async function loadLiveConditions(): Promise<LiveConditions> {
  const [wet, alertRoutes] = await Promise.all([
    cached("transit:live-wet", 5 * 60_000, async () => {
      try {
        const data = (await getJson(WEATHER_URL, undefined, 2500)) as {
          current?: { weather_code?: number; precipitation?: number };
        };
        return isWetWeather(data.current?.weather_code, data.current?.precipitation);
      } catch {
        return false;
      }
    }),
    cached("transit:live-alerts", 3 * 60_000, async () => {
      try {
        const res = await loadAlerts();
        return noticeRoutes(res.alerts, Math.floor(Date.now() / 1000));
      } catch {
        return new Set<string>();
      }
    }),
  ]);
  return { wet, alertRoutes };
}
