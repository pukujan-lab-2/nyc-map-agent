import { Check, ChevronDown, Clock, Loader2 } from "lucide-react";
import { useState } from "react";
import type { TripWhen } from "./schema";
import { nyLocal, pickerStart, whenLabel } from "./tripWhen";

const KINDS: Array<{ kind: TripWhen["kind"]; label: string }> = [
  { kind: "now", label: "Leave now" },
  { kind: "depart", label: "Depart at…" },
  { kind: "arrive", label: "Arrive by…" },
];

/**
 * Google and Apple Maps' "Leave now ▾" (owner, 2026-11-29): one small button that opens a short list,
 * Leave now, Depart at… and Arrive by…, with a date and time picker for the last two. Leave now applies
 * at once; a picked time applies with Done.
 */
export function WhenControl({ when, onChange, busy = false, testId = "trip-when" }: { when: TripWhen; onChange: (w: TripWhen) => void; busy?: boolean; testId?: string }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<TripWhen["kind"]>(when.kind);
  const [at, setAt] = useState(() => pickerStart(when));
  const toggle = () => {
    if (!open) { setKind(when.kind); setAt(pickerStart(when)); }
    setOpen((o) => !o);
  };
  const pick = (k: TripWhen["kind"]) => {
    setKind(k);
    if (k === "now") { setOpen(false); if (when.kind !== "now") onChange({ kind: "now" }); }
  };
  const done = () => { setOpen(false); onChange({ kind, at }); };
  return <div className="flex min-w-0 flex-col items-start gap-1.5" data-testid={testId}>
    <button type="button" aria-expanded={open} aria-label={`When: ${whenLabel(when)}`} onClick={toggle} disabled={busy}
      className="inline-flex h-8 max-w-full items-center gap-1 rounded-full border border-slate-500/40 px-2.5 text-[13px] font-semibold text-slate-100 hover:bg-slate-800/60">
      {busy ? <Loader2 size={14} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden /> : <Clock size={14} className="shrink-0" aria-hidden />}
      <span className="truncate">{whenLabel(when)}</span>
      <ChevronDown size={14} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
    </button>
    {open ? <div className="flex w-full min-w-0 flex-col gap-1 rounded-[12px] border border-slate-500/30 p-1" data-testid={`${testId}-menu`}>
      <div role="radiogroup" aria-label="When" className="flex flex-col">
        {KINDS.map((k) => <button type="button" role="radio" aria-checked={kind === k.kind} key={k.kind} onClick={() => pick(k.kind)}
          className="flex h-9 items-center gap-2 rounded-[8px] px-2.5 text-left text-[13px] text-slate-100 hover:bg-slate-800/60">
          <span className="flex w-4 shrink-0 justify-center">{kind === k.kind ? <Check size={14} aria-hidden /> : null}</span>{k.label}
        </button>)}
      </div>
      {kind !== "now" ? <div className="flex min-w-0 items-center gap-2 px-1 pb-1">
        <label className="sr-only" htmlFor={`${testId}-at`}>{kind === "arrive" ? "Arrive by" : "Depart at"}</label>
        <input id={`${testId}-at`} type="datetime-local" value={at} min={nyLocal(new Date())} onChange={(e) => { if (e.target.value) setAt(e.target.value.slice(0, 16)); }}
          className="h-11 min-w-0 flex-1 rounded-[8px] border border-slate-500/40 bg-transparent px-2 text-[13px] text-slate-100 [color-scheme:dark]" />
        <button type="button" onClick={done} className="task-action h-9 shrink-0 px-3 text-[13px]">Done</button>
      </div> : null}
    </div> : null}
  </div>;
}
