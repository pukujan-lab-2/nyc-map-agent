import { useState } from "react";
import { ExternalLink, Footprints } from "lucide-react";
import { RestroomPhoto } from "@/components/RestroomPhoto";
import { Button } from "@/components/ui/button";
import { currentOrigin } from "@/lib/geo/directionsFromHere";
import { walkingMapsUrl } from "@/lib/geo/openInMaps";
import { startSharing } from "@/lib/geo/sharedLocation";
import { hoursLabel, stateAt } from "@/lib/openHours";
import type { RestroomWalkTarget } from "@/lib/store/restroomWalk";
import { floorStep } from "@/lib/restroomFloor";
import { useRestroomGo } from "./go";

/**
 * When a walk or preview ends at a restroom (#249, #417): what helps at the door,
 * and no question (owner, 2026-11-30). After a preview, offers Walk me there and
 * a quiet Open in Maps handoff; on physical arrival, those stay hidden.
 */
export function ArrivalCard({ restroom }: { restroom: RestroomWalkTarget }) {
  const { walk } = useRestroomGo();
  const [busy, setBusy] = useState(false);
  const goTo = floorStep(restroom.floor);
  const now = new Date();
  const open = stateAt(restroom.open, now);
  const origin = currentOrigin();
  const startWalking = () => {
    if (busy) return;
    setBusy(true);
    void (async () => {
      try {
        const here = currentOrigin() ?? (await startSharing());
        if (here) walk(restroom, here);
      } finally {
        setBusy(false);
      }
    })();
  };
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
      {restroom.preview ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" className="h-11 flex-1 gap-1.5 whitespace-nowrap rounded-full text-sm" disabled={busy} onClick={startWalking}>
            <Footprints className="h-4 w-4" aria-hidden="true" />
            Walk me there
          </Button>
          <a href={walkingMapsUrl(origin, { lon: restroom.lon, lat: restroom.lat })} target="_blank" rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border px-3 text-xs font-semibold text-foreground hover:bg-muted">
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Open in Maps
          </a>
        </div>
      ) : null}
      <RestroomPhoto lon={restroom.lon} lat={restroom.lat} name={restroom.name} address={restroom.address} placeId={restroom.googlePlaceId} photoId={restroom.business && restroom.googlePlaceId ? restroom.id : null} />
    </div>
  );
}
