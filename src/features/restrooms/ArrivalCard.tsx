import { RestroomPhoto } from "@/components/RestroomPhoto";
import { hoursLabel, stateAt } from "@/lib/openHours";
import type { RestroomWalkTarget } from "@/lib/store/restroomWalk";
import { floorStep } from "@/lib/restroomFloor";

/**
 * When a walk ends at a restroom (#249): what helps at the door, and no question (owner, 2026-11-30: nobody knows at
 * the door whether they will get to use it; one reminder asks later, see ./visit.ts). The floor comes first, since a
 * walk ends at the building ("Go up one level to Level 2"), then its hours or warning, and what the store looks like
 * with its Google Maps page.
 */
export function ArrivalCard({ restroom }: { restroom: RestroomWalkTarget }) {
  const goTo = floorStep(restroom.floor);
  const now = new Date();
  const open = stateAt(restroom.open, now);
  return (
    <div className="flex flex-col gap-3" data-testid="restroom-arrival">
      {goTo ? (
        <div className="rounded-xl bg-primary/10 px-3 py-2.5" data-testid="restroom-floor-step">
          <p className="text-base font-semibold text-foreground">{goTo}</p>
          {restroom.floor?.near ? <p className="text-sm text-muted-foreground">Near {restroom.floor.near}</p> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium">
        <span className={open.status === "open" ? "rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-900" : "rounded-full bg-stone-200 px-2 py-0.5 text-stone-800"}>{hoursLabel(open, now)}</span>
        <span className={restroom.business ? "rounded-full bg-amber-100 px-2 py-0.5 text-amber-900" : "rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-900"}>{restroom.business ? "May be customers only" : restroom.fee === true ? "Public · fee" : "Public · free"}</span>
      </div>
      <RestroomPhoto lon={restroom.lon} lat={restroom.lat} name={restroom.name} address={restroom.address} placeId={restroom.googlePlaceId} photoId={restroom.business && restroom.googlePlaceId ? restroom.id : null} />
    </div>
  );
}
