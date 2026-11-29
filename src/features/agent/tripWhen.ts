import { trip as tripSchema, type LngLatTuple, type Trip, type TripWhen } from "./schema";
import { getStepFreePref } from "@/lib/stepFreePref";

/**
 * Leave now, Depart at or Arrive by (owner, 2026-11-29, as Google and Apple Maps do): the words on the trip
 * sheet's time control, the New York times its picker works in, and the request that plans the trip again.
 */

const NY = "America/New_York";
const parts = (d: Date) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: NY, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((p) => [p.type, p.value]));

/** A moment as New York local "YYYY-MM-DDTHH:MM", the form a datetime-local picker and the planner both use. */
export function nyLocal(d: Date): string {
  const p = parts(d);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** "9:05 AM" from a New York local time, without the browser's own time zone in the way. */
function clock(local: string): string {
  const [h, m] = local.slice(11, 16).split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

const DAY_MS = 86_400_000;
/** "" today, "tomorrow", else a short weekday and date ("Thu, Dec 3"). */
function dayOf(local: string, now: Date): string {
  const today = nyLocal(now).slice(0, 10);
  const day = local.slice(0, 10);
  if (day === today) return "";
  if (day === nyLocal(new Date(now.getTime() + DAY_MS)).slice(0, 10)) return "tomorrow";
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}

/** The control's words: "Leave now", "Depart 6:15 PM", "Arrive by 9:00 AM tomorrow". */
export function whenLabel(w: TripWhen | undefined, now: Date = new Date()): string {
  if (!w || w.kind === "now" || !w.at) return "Leave now";
  const day = dayOf(w.at, now);
  return `${w.kind === "arrive" ? "Arrive by" : "Depart"} ${clock(w.at)}${day ? ` ${day}` : ""}`;
}

/** What a trip was planned for; a trip from before trips said so counts as leaving now. */
export const whenOfTrip = (t: Pick<Trip, "when">): TripWhen => t.when ?? { kind: "now" };

/** Where the picker opens for Depart at or Arrive by: the trip's own time, else the next quarter hour. */
export function pickerStart(w: TripWhen, now: Date = new Date()): string {
  if (w.kind !== "now" && w.at) return w.at;
  const q = 15 * 60_000;
  return nyLocal(new Date(Math.ceil(now.getTime() / q) * q));
}

/** A place for the planner: a label and a point, or the words the rider typed. */
export type PlanPlace = { label: string; at: LngLatTuple } | { text: string };

/** Plan the trip on the server, with no chat in between. Elevators only comes from Settings, as for the agent. */
export async function planTrip(req: { from: PlanPlace; to: PlanPlace; when: TripWhen }, signal?: AbortSignal): Promise<Trip> {
  const base = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");
  const body = { ...req, ...(getStepFreePref() ? { stepFree: true } : {}) };
  const res = await fetch(`${base}/api/v1/agent/plan`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  const json = (await res.json().catch(() => null)) as { message?: unknown } | null;
  if (!res.ok) throw new Error(typeof json?.message === "string" ? json.message : "Could not plan that trip. Try again in a moment.");
  return tripSchema.parse(json);
}

/** The same trip again at another time: its two places as they are, so nothing is looked up twice. */
export const replanOf = (t: Pick<Trip, "origin" | "destination">, when: TripWhen) => ({ from: { label: t.origin.label, at: t.origin.at }, to: { label: t.destination.label, at: t.destination.at }, when });
