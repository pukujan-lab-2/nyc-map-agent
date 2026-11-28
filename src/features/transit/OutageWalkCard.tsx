import { useEffect, useMemo, useRef, useState } from "react";
import { Info, Play, Square, Volume2, VolumeX } from "lucide-react";
import { useAppLang } from "@/lib/i18n/appLang";
import { useStepClips } from "@/lib/voice/clips";
import { setWalkFocus } from "./alertFocus";
import { useNoticeWalk } from "./NoticeDiagram";
import { useNoticeLines } from "./noticeLang";
import { outageWalk } from "./outageWalk";
import type { Outage } from "./hooks";
import type { StaticSystem } from "./model";
import type { StepMap } from "./walkMap";

const WORDS = ["Where are you going", "The MTA's words", "Read it to me", "Walk through", "Stop"] as const;

/**
 * An elevator outage, opened from the line panel (plan step 6, `docs/PLAN-notice-walks.md`): what is broken, that
 * stair riders are not affected, then the step-free way for the journey the rider picks, read aloud in the same
 * player as the other notices. The map flies to the broken elevator, then to each part of the detour as its step
 * is said, and frames the whole detour once the walk ends. The MTA's own words sit behind (i).
 */
export default function OutageWalkCard({ outages, sys, auto }: { outages: Outage[]; sys: StaticSystem | undefined; auto: boolean }) {
  const [pick, setPick] = useState<string | null>(null);
  const plan = useMemo(() => (sys ? outageWalk(outages, sys, pick) : null), [outages, sys, pick]);
  const english = useMemo(() => plan?.steps ?? [], [plan]);
  const lang = useAppLang();
  const words = useMemo(() => [...english.map((s) => s.text), ...(plan?.journeys ?? []).map((j) => j.label), ...WORDS], [english, plan]);
  const said = useNoticeLines(words, lang);
  // English is said in its spoken form ("161st Street"); another language is said as translated.
  const spokenEnglish = lang === "en" || said.failed;
  const sayings = useMemo(() => english.map((s, i) => (spokenEnglish ? s.say : said.lines[i] ?? s.text)), [english, said.lines, spokenEnglish]);
  // Each step names its sound made ahead on the server (noticeClips.ts); one not made yet is spoken live.
  const clips = useStepClips(sayings, spokenEnglish ? "en" : lang);
  const steps = useMemo(() => english.map((s, i) => ({ text: said.lines[i] ?? s.text, say: sayings[i], clip: clips.clips[i] })), [english, said.lines, sayings, clips.clips]);
  const t = said.lines.slice(english.length);
  const labels = t.slice(0, plan?.journeys.length ?? 0);
  const [where, mtaLabel, readLabel, walkLabel, stopLabel] = t.slice(plan?.journeys.length ?? 0);
  const walk = useNoticeWalk(steps, auto && said.ready && clips.ready, spokenEnglish ? "en-US" : lang);
  // Picking another journey plays it from the top.
  const replay = useRef(false);
  useEffect(() => { if (replay.current && said.ready && clips.ready) { replay.current = false; walk.play(); } }, [plan, said.ready, clips.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  // The map follows the walk: the step being said, and the whole detour before and after.
  const now = walk.step === null ? null : english[walk.step] ?? null;
  const map: StepMap | null = now?.map ?? plan?.overview ?? null;
  useEffect(() => {
    setWalkFocus(map ? { ids: map.stations, corners: [], bus: (map.bus ?? []).map((b) => b.route), map, ...(now?.entrance ? { entrance: now.entrance } : {}) } : null);
  }, [map, now]);
  useEffect(() => () => setWalkFocus(null), []);
  const [info, setInfo] = useState(false);
  if (!plan) return null;
  const mta = outages.map((o) => [`${o.equipment}: ${o.serving}`, o.alternative].filter(Boolean).join("\n")).join("\n\n");
  const btn = "flex h-9 items-center gap-1.5 rounded-[18px] border border-[rgba(148,163,184,0.3)] px-3 text-[13px] font-semibold text-[#f1f5f9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]";
  const chip = "min-h-8 shrink-0 rounded-lg border px-2.5 text-left text-[12.5px] font-semibold leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]";
  const chipOn = (on: boolean) => (on ? "border-[#60a5fa] bg-[rgba(96,165,250,0.2)] text-white" : "border-[rgba(148,163,184,0.3)] bg-transparent text-[#e2e8f0]");
  const choose = (key: string) => { replay.current = true; setPick(key); };
  return (
    <div data-testid="outage-walk" data-step={walk.step ?? undefined} className="relative flex flex-col gap-2.5 rounded-[14px] border border-[rgba(148,163,184,0.16)] bg-[rgba(15,23,42,0.35)] p-3 text-[#f1f5f9]">
      <button type="button" aria-label={mtaLabel} aria-expanded={info} onClick={() => setInfo((v) => !v)}
        className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full text-[#cbd5e1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]">
        <Info className="h-4 w-4" aria-hidden />
      </button>
      {info ? <p data-testid="outage-mta" className="mr-8 whitespace-pre-line text-[13px] leading-[1.45] text-[#cbd5e1]">{mta}</p> : null}
      {plan.journeys.length > 4 ? (
        // Many ways round (two elevators out): one dropdown, so the sheet stays short and nothing scrolls sideways.
        <label className="mr-8 flex items-center gap-1.5 text-[12px] text-[#a5b4cb]">
          <span className="shrink-0">{where}</span>
          <select data-testid="outage-journey" value={plan.journey ?? ""} onChange={(e) => choose(e.target.value)}
            className="h-8 min-w-0 flex-1 rounded-lg border border-[#60a5fa] bg-[#0f172a] px-2 text-[12.5px] font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]">
            {plan.journeys.map((j, i) => <option key={j.key} value={j.key}>{labels[i] ?? j.label}</option>)}
          </select>
        </label>
      ) : plan.journeys.length > 1 ? (
        <div role="group" aria-label={where} data-testid="outage-journey" className="mr-8 flex flex-wrap items-center gap-1.5">
          {plan.journeys.map((j, i) => (
            <button key={j.key} type="button" aria-pressed={j.key === plan.journey} className={`${chip} ${chipOn(j.key === plan.journey)}`} onClick={() => choose(j.key)}>{labels[i] ?? j.label}</button>
          ))}
        </div>
      ) : null}
      {said.failed ? <p className="text-[12px] text-[#a5b4cb]">Could not translate this notice, so it is in English.</p> : null}
      <ol className="mr-8 flex flex-col gap-1 text-[13px] leading-[1.4]" aria-label="What to do" aria-live="polite">
        {steps.map((s, i) => (
          <li key={i} data-testid="outage-step" className={walk.step === i ? "font-semibold text-white" : walk.playing ? "text-[#a5b4cb]" : "text-[#e2e8f0]"}>{s.text}</li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        {walk.playing ? (
          <button type="button" className={btn} onClick={walk.stop}><Square className="h-3.5 w-3.5" aria-hidden />{stopLabel}</button>
        ) : (
          <button type="button" className={btn} onClick={walk.play}><Play className="h-3.5 w-3.5" aria-hidden />{walk.muted ? walkLabel : readLabel}</button>
        )}
        <button type="button" className={btn} aria-pressed={walk.muted} aria-label={walk.muted ? "Voice off: turn on" : "Voice on: turn off"} onClick={() => walk.setMuted(!walk.muted)}>
          {walk.muted ? <VolumeX className="h-4 w-4" aria-hidden /> : <Volume2 className="h-4 w-4" aria-hidden />}
        </button>
      </div>
    </div>
  );
}
