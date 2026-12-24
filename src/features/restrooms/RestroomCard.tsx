import { useState } from "react";
import { Footprints } from "lucide-react";
import { DirectionsFromHere } from "@/components/DirectionsFromHere";
import { Button } from "@/components/ui/button";
import { currentOrigin } from "@/lib/geo/directionsFromHere";
import { startSharing } from "@/lib/geo/sharedLocation";
import { useDataView } from "@/lib/store/DataViewContext";
import { usePanel } from "@/lib/store/PanelContext";
import { setWalkTarget } from "./arrival";
import type { RestroomInfo } from "./layers";
import { RestroomPhoto } from "@/components/RestroomPhoto";
import { arrivedNear } from "@/lib/store/restroomWalk";
import { hoursLabel, stateAt } from "@/lib/openHours";
import { floorLine } from "@/lib/restroomFloor";
import { restroomRows, restroomSourceLine } from "./source";

/** A clicked public restroom's details, shown in the map panel. */
export function RestroomDetails({ restroom, distanceLabel }: { restroom: RestroomInfo; distanceLabel?: string | null }) {
  const { beginRestroomTrip } = useDataView();
  const { closePanel } = usePanel();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const rows = restroomRows(restroom);

  const simulate = () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    void (async () => {
      try {
        // The tap is the gesture that may show the browser's location prompt.
        const here = currentOrigin() ?? (await startSharing());
        if (!here) {
          setNote("Location isn't shared. Allow it, or use My location, then try again.");
          return;
        }
        setWalkTarget({
          id: `${restroom.lon.toFixed(5)},${restroom.lat.toFixed(5)}`,
          name: restroom.name,
          lon: restroom.lon,
          lat: restroom.lat,
          business: false,
          floor: restroom.floor ?? null,
          open: restroom.open ?? undefined,
          fee: restroom.fee ?? null,
          preview: true,
        });
        closePanel();
        beginRestroomTrip(here, { lon: restroom.lon, lat: restroom.lat });
      } finally {
        setBusy(false);
      }
    })();
  };

  const open = stateAt(restroom.open, new Date());
  const arrived = arrivedNear(restroom);
  return (
    <div>
      {/* Public · free and its hours, as the restroom pick says them (#249). */}
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
        {/* A card built without the server's open-now (a 3D kiosk tap) shows the hours row below instead. */}
        {restroom.open !== undefined ? <span className={open.status === "open" ? "rounded-full bg-[#006B3F] px-2.5 py-0.5 text-white" : open.status === "closed" ? "rounded-full bg-[#C8102E] px-2.5 py-0.5 text-white" : "rounded-full bg-[#262626] px-2.5 py-0.5 text-[#E5E5E5]"}>{hoursLabel(open, new Date())}</span> : null}
        <span className="rounded-full bg-[#006B3F] px-2.5 py-0.5 text-white">{restroom.fee === true ? "Public · fee" : "Public · free"}</span>
      </div>
      {floorLine(restroom.floor) ? <p className="mb-1 text-xs font-medium text-foreground" data-testid="restroom-floor">{floorLine(restroom.floor)}</p> : null}
      {distanceLabel ? <p className="mb-2 text-xs text-foreground">{distanceLabel}</p> : null}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="whitespace-pre-line text-foreground">{v}</dd>
            </div>
          ))}
      </dl>
      <RestroomPhoto lon={restroom.lon} lat={restroom.lat} name={restroom.name} />
      {/* Just arrived here: no directions to where you stand (owner, 2026-11-29). */}
      {arrived ? null : (
        <>
          <DirectionsFromHere lon={restroom.lon} lat={restroom.lat} />
          <Button
            type="button"
            size="sm"
            className="mt-2 h-8 w-full text-[11px]"
            disabled={busy}
            onClick={simulate}
          >
            <Footprints className="h-3.5 w-3.5" />
            Simulate trip
          </Button>
        </>
      )}
      {note ? <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{note}</p> : null}
      <div className="mt-2 text-[10px] text-muted-foreground">{restroomSourceLine(restroom)}</div>
    </div>
  );
}
