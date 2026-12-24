import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Camera, Footprints, MapPin } from "lucide-react";
import { RestroomPhoto } from "@/components/RestroomPhoto";
import { Button } from "@/components/ui/button";
import { reverseAddress } from "@/lib/api/geosearch";
import { googleMapsLink } from "@/lib/geo/mapsLink";
import { sharedCoords, startSharing } from "@/lib/geo/sharedLocation";
import { walkEye } from "@/lib/map/walkEye";
import { hoursLabel, stateAt } from "@/lib/openHours";
import type { RestroomWalkTarget } from "@/lib/store/restroomWalk";
import { floorStep } from "@/lib/restroomFloor";
import { arrivalPhotoUrl } from "./arrival";
import { useRestroomGo } from "./go";

/**
 * When a walk or preview ends at a restroom (#249, #417, #425): what helps at the door,
 * and no question (owner, 2026-11-30). After a preview, offers one compact row of
 * Walk, Photo, and Google Maps buttons; on physical arrival, those stay quiet.
 */
export function ArrivalCard({ restroom }: { restroom: RestroomWalkTarget }) {
  const { walk } = useRestroomGo();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const goTo = floorStep(restroom.floor);
  const now = new Date();
  const open = stateAt(restroom.open, now);
  const found = useQuery({
    queryKey: ["restroom-address", restroom.lon.toFixed(5), restroom.lat.toFixed(5)],
    queryFn: () => reverseAddress(restroom.lon, restroom.lat).catch(() => null),
    enabled: Boolean(restroom.preview && !restroom.address && !restroom.googlePlaceId),
    staleTime: Infinity,
    retry: false,
  });
  const googleHref = googleMapsLink({
    name: restroom.name,
    address: restroom.address ?? found.data ?? null,
    lon: restroom.lon,
    lat: restroom.lat,
    placeId: restroom.googlePlaceId,
  });
  const photoHref = arrivalPhotoUrl(restroom, walkEye());
  const startWalking = () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    void (async () => {
      try {
        // Always use real GPS here — never the simulated Street View eye sitting in front of the shop.
        const here = sharedCoords() ?? (await startSharing());
        if (!here) {
          setNote("Turn on location to walk there, or use Google Maps.");
          return;
        }
        walk(restroom, here);
      } finally {
        setBusy(false);
      }
    })();
  };
  return (
    <div className="flex flex-col gap-2.5" data-testid="restroom-arrival">
      {goTo ? (
        <div className="rounded-xl bg-primary/10 px-3 py-2.5" data-testid="restroom-floor-step">
          <p className="text-base font-semibold text-foreground">{goTo}</p>
          {restroom.floor?.near ? <p className="text-sm text-muted-foreground">Near {restroom.floor.near}</p> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium">
        <span className={open.status === "open" ? "rounded-full bg-[#006B3F] px-2.5 py-0.5 text-white" : open.status === "closed" ? "rounded-full bg-[#C8102E] px-2.5 py-0.5 text-white" : "rounded-full bg-[#262626] px-2.5 py-0.5 text-[#E5E5E5]"}>{hoursLabel(open, now)}</span>
        <span className={restroom.business ? "rounded-full bg-[#F7B500] px-2.5 py-0.5 font-semibold text-[#0B0B0B]" : "rounded-full bg-[#006B3F] px-2.5 py-0.5 text-white"}>{restroom.business ? "May be customers only" : restroom.fee === true ? "Public · fee" : "Public · free"}</span>
      </div>
      {restroom.preview ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" className="h-9 gap-1.5 rounded-full px-3.5 text-xs font-semibold" disabled={busy} onClick={startWalking}>
            <Footprints className="h-3.5 w-3.5" aria-hidden="true" />
            Walk
          </Button>
          <a href={photoHref} target="_blank" rel="noreferrer" data-testid="arrival-street-photo"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-semibold text-foreground hover:bg-muted">
            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
            Photo
          </a>
          <a href={googleHref} target="_blank" rel="noreferrer" data-testid="arrival-google-maps"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-semibold text-foreground hover:bg-muted">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            Google Maps
          </a>
        </div>
      ) : null}
      {note ? <p className="text-xs text-[#FFB000]" data-testid="arrival-walk-note">{note}</p> : null}
      <RestroomPhoto
        lon={restroom.lon}
        lat={restroom.lat}
        name={restroom.name}
        address={restroom.address}
        placeId={restroom.googlePlaceId}
        photoId={restroom.business && restroom.googlePlaceId ? restroom.id : null}
        hideMapLink={Boolean(restroom.preview)}
      />
    </div>
  );
}
