import { Loader2, LocateFixed, MapPin, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PullSheet } from "@/components/PullSheet";
import { type SheetLevel } from "@/components/sheetSwipe";
import { useAddressSuggestions } from "@/lib/api/geosearch";
import { sharedCoords, startSharing } from "@/lib/geo/sharedLocation";
import { useT } from "@/lib/i18n/appLang";
import type { TripWhen } from "./schema";
import type { PlanPlace } from "./tripWhen";
import { WhenControl } from "./WhenControl";

/** What a field holds: the rider's own position, a picked suggestion, or what they typed. */
type Field = { mine: true } | { label: string; at: [number, number] } | { text: string };

const fieldText = (f: Field) => ("mine" in f ? "" : "text" in f ? f.text : f.label);

/** A place box with the address search's suggestions under it; typed words that match none go to the server as they are. */
function PlaceBox({ id, label, value, onChange, focusFirst }: { id: string; label: string; value: Field; onChange: (f: Field) => void; focusFirst?: boolean }) {
  const text = fieldText(value);
  const box = useRef<HTMLInputElement>(null);
  // Opened from a tap on Plan trip or Change: the box that tap was for takes the typing.
  useEffect(() => { if (focusFirst) box.current?.focus(); }, [focusFirst]);
  const [debounced, setDebounced] = useState(text);
  const [focused, setFocused] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setDebounced(text), 250); return () => window.clearTimeout(t); }, [text]);
  const { data } = useAddressSuggestions(debounced);
  // Suggestions only while typing; a picked one is done.
  const hits = focused && "text" in value && text.trim().length >= 3 ? (data ?? []).slice(0, 4) : [];
  return <div className="flex min-w-0 flex-col gap-1">
    <label htmlFor={id} className="text-[12px] font-semibold text-slate-300">{label}</label>
    <input ref={box} id={id} value={text} autoComplete="off" placeholder="A street, a station or a place"
      onFocus={() => setFocused(true)} onBlur={() => window.setTimeout(() => setFocused(false), 150)}
      onChange={(e) => onChange({ text: e.target.value })}
      className="h-11 w-full min-w-0 rounded-[10px] border border-slate-500/40 bg-transparent px-3 text-[15px] text-slate-100 placeholder:text-slate-400" />
    {hits.length ? <ul role="listbox" aria-label={`${label} suggestions`} className="flex flex-col rounded-[10px] border border-slate-500/30 p-1">
      {hits.map((h) => <li key={h.id} role="option" aria-selected={false}>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange({ label: h.label, at: [h.lon, h.lat] }); setFocused(false); }}
          className="flex min-h-10 w-full items-center gap-2 rounded-[8px] px-2 text-left text-[13px] text-slate-100 hover:bg-slate-800/60">
          <MapPin size={14} className="shrink-0 text-slate-400" aria-hidden /><span className="min-w-0 truncate">{h.label}</span>
        </button>
      </li>)}
    </ul> : null}
  </div>;
}

/**
 * Plan trip, as Google and Apple Maps ask for one (owner, 2026-11-29): To, From (your location, which you
 * can change) and When, in the sheet rather than the chat. Get routes plans it and opens the trip's route
 * options.
 */
export function TripForm({ onPlan, onClose }: { onPlan: (req: { from: PlanPlace; to: PlanPlace; when: TripWhen }) => Promise<void>; onClose: () => void }) {
  const t = useT();
  const [to, setTo] = useState<Field>({ text: "" });
  const [from, setFrom] = useState<Field>({ mine: true });
  const [when, setWhen] = useState<TripWhen>({ kind: "now" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState<SheetLevel>(2);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const place = (f: Exclude<Field, { mine: true }>): PlanPlace => ("text" in f ? { text: f.text.trim() } : { label: f.label, at: f.at });
  const ready = fieldText(to).trim().length >= 2 && ("mine" in from || fieldText(from).trim().length >= 2);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy || "mine" in to) return;
    setBusy(true);
    setError(null);
    try {
      let start: PlanPlace;
      if ("mine" in from) {
        // The tap on Get routes is what may show the browser's location prompt.
        const me = sharedCoords() ?? (await startSharing());
        if (!me) { setError(t("locationBlocked")); return; }
        start = { label: "your location", at: [me.lon, me.lat] };
      } else start = place(from);
      await onPlan({ from: start, to: place(to), when });
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : "Could not plan that trip.");
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const header = <div className="flex items-center gap-2">
    <h2 className="min-w-0 flex-1 truncate text-[17px] font-bold">{t("planTrip")}</h2>
    <button type="button" className="task-action task-close" aria-label="Close" onClick={onClose}><X size={18} /></button>
  </div>;
  return <PullSheet testId="plan-form" label={t("planTrip")} level={level} onLevel={setLevel} onClose={onClose} header={header}>
    <form className="pull-sheet-body mt-2 flex flex-col gap-3" onSubmit={(e) => void submit(e)} aria-label={t("planTrip")}>
      <PlaceBox id="plan-to" label="To" value={to} onChange={setTo} focusFirst />
      {"mine" in from ? <div className="flex min-w-0 flex-col gap-1">
        <span className="text-[12px] font-semibold text-slate-300">From</span>
        <button type="button" data-testid="plan-from-mine" onClick={() => setFrom({ text: "" })}
          className="flex h-11 w-full min-w-0 items-center gap-2 rounded-[10px] border border-slate-500/40 px-3 text-left text-[15px] text-slate-100 hover:bg-slate-800/60">
          <LocateFixed size={16} className="shrink-0 text-sky-300" aria-hidden /><span className="min-w-0 flex-1 truncate">My location</span><span className="shrink-0 text-[12px] text-slate-400">Change</span>
        </button>
      </div> : <div className="flex min-w-0 flex-col gap-1">
        <PlaceBox id="plan-from" label="From" value={from} onChange={setFrom} focusFirst />
        <button type="button" onClick={() => setFrom({ mine: true })} className="inline-flex h-8 items-center gap-1 self-start rounded-full px-2 text-[13px] font-semibold text-sky-200 hover:bg-slate-800/60">
          <LocateFixed size={14} aria-hidden />{t("useMyLocation")}
        </button>
      </div>}
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-[12px] font-semibold text-slate-300">When</span>
        <WhenControl when={when} onChange={setWhen} testId="plan-when" />
      </div>
      {error ? <p role="alert" className="text-[13px] text-red-200">{error}</p> : null}
      <button type="submit" disabled={!ready || busy} data-testid="plan-submit" className="task-action flex items-center justify-center gap-1.5 disabled:opacity-50">
        {busy ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}Get routes
      </button>
    </form>
  </PullSheet>;
}
