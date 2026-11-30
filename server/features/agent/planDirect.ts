/**
 * POST /api/agent/plan: a transit trip planned without the chat (owner, 2026-11-29, as Google and Apple
 * Maps do). The trip sheet's Leave now / Depart at / Arrive by control and the Plan trip form send the
 * two places and the time; the answer is the same trip the agent's transit_plan would draw, with its
 * alternatives. No model is involved, so nothing here can ask a question back.
 */
import { z } from "zod";
import { lngLat, tripWhen, type Trip } from "../../../src/features/agent/schema";
import { planTrip, type PlanDeps } from "./plan";
import { geocode, type Place } from "./services";
import { nyLocalToDate, toNyLocal } from "./trip";
import { scheduleFor } from "./when";
import { rememberTrip } from "./tools";

/** A place: one picked from the suggestions or the rider's position (a label and a point), or words to look up. */
const place = z.union([
  z.object({ label: z.string().trim().min(1).max(120), at: lngLat }),
  z.object({ text: z.string().trim().min(2).max(120) }),
]);
export const planBody = z.object({ from: place, to: place, when: tripWhen, stepFree: z.boolean().optional() });
export type PlanBody = z.infer<typeof planBody>;

/** As far ahead as a trip may be planned: the timetable and planned work are only known a few weeks out. */
const AHEAD_DAYS = 60;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const fail = (status: number, error: string, message: string) => json({ error, message }, status);

export interface PlanDirectDeps extends PlanDeps {
  now?: () => Date;
  geocode?: (text: string) => Promise<Place | null>;
}

/** The New York local time to plan at, or null when the asked time cannot be planned. */
export function planTime(when: PlanBody["when"], now: Date): string | null {
  if (when.kind === "now") return toNyLocal(now);
  if (!when.at) return null;
  const t = nyLocalToDate(when.at).getTime();
  if (!Number.isFinite(t)) return null;
  // A minute or two in the past is the picker's own rounding; further back is not a trip anyone can take.
  if (t < now.getTime() - 10 * 60_000 || t > now.getTime() + AHEAD_DAYS * 86_400_000) return null;
  return toNyLocal(new Date(t));
}

export async function planDirect(request: Request, deps: PlanDirectDeps = {}): Promise<Response> {
  const parsed = planBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(400, "invalid_body", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const { from, to, when, stepFree } = parsed.data;
  const now = deps.now?.() ?? new Date();
  const local = planTime(when, now);
  if (!local) return fail(400, "invalid_time", "Pick a time from now to two months ahead.");
  const find = deps.geocode ?? ((t: string) => geocode(t));
  const lookUp = async (p: z.infer<typeof place>): Promise<Place | null> => ("at" in p ? { label: p.label, at: p.at } : find(p.text));
  const [o, d] = await Promise.all([lookUp(from), lookUp(to)]);
  if (!o || !d) return fail(404, "place_not_found", `Could not find ${!o ? "where you are starting" : "where you are going"} in New York City.`);
  let trip: Trip;
  try {
    trip = await planTrip(o, d, local, when.kind === "arrive", deps, "fastest", { stepFree: !!stepFree });
  } catch {
    return fail(502, "plan_failed", "The trip planner did not answer. Try again in a moment.");
  }
  const t: Trip = {
    ...trip,
    scheduled: scheduleFor(trip.departIso, now),
    alternatives: trip.alternatives.map((a) => ({ ...a, scheduled: scheduleFor(a.departIso, now), when })),
    when: when.kind === "now" ? { kind: "now" } : { kind: when.kind, at: local },
  };
  rememberTrip(t);
  return json(t);
}
