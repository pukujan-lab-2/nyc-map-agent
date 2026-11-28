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
 * An elevator or escalator outage, opened from the line panel (plan step 6, `docs/PLAN-notice-walks.md`), played as
 * the prototype in `docs/design/notice-ask-preview.html` plays a notice: what is out and where is read aloud, then
 * "Where are you going?", then only the way the rider picks ("To the B or D", "Into the station"), then "Anywhere
 * else?". The map flies to what is out, then to each part as its step is said, and frames the whole walk between
 * parts. The MTA's own words sit behind (i).
 */
export default function OutageWalkCard({ outages, sys, auto }: { outages: Outage[]; sys: StaticSystem | undefined; auto: boolean }) {
  const plan = useMemo(() => (sys ? outageWalk(outages, sys) : null), [outages, sys]);
  // The question being asked: "Do you need an elevator?" first, then "Where are you going, step-free?".
  const [asking, setAsking] = useState<NonNullable<NonNullable<typeof plan>["ask"]> | null>(null);
  const ask = asking ?? plan?.ask ?? null;
  // null: the overview (or the next question) and the ask; a choice's key: that way, then "Anywhere else?".
  const [part, setPart] = useState<string | null>(null);
  const [heard, setHeard] = useState<Set<string>>(() => new Set());
  const choice = ask?.choices.find((c) => c.key === part && c.steps) ?? null;
  const english = useMemo(() => {
    if (!plan) return [];
    if (!ask) return plan.overview;
    if (choice?.steps) return [...choice.steps, plan.again];
    // The overview plays once; a follow-up question is asked on its own.
    return asking ? [ask.say] : [...plan.overview, ask.say];
  }, [plan, ask, asking, choice]);
  const askAt = ask ? english.length - 1 : -1;
  const lang = useAppLang();
  const labels0 = useMemo(() => ask?.choices.map((c) => c.label) ?? [], [ask]);
  const words = useMemo(() => [...english.map((s) => s.text), ...labels0, ...WORDS], [english, labels0]);
  const said = useNoticeLines(words, lang);
  // English is said in its spoken form ("161st Street"); another language is said as translated.
  const spokenEnglish = lang === "en" || said.failed;
  const sayings = useMemo(() => english.map((s, i) => (spokenEnglish ? s.say : said.lines[i] ?? s.text)), [english, said.lines, spokenEnglish]);
  // Each step names its sound made ahead on the server (noticeClips.ts); one not made yet is spoken live.
  const clips = useStepClips(sayings, spokenEnglish ? "en" : lang);
  const steps = useMemo(() => english.map((s, i) => ({ text: said.lines[i] ?? s.text, say: sayings[i], clip: clips.clips[i] })), [english, said.lines, sayings, clips.clips]);
  const t = said.lines.slice(english.length);
  const labels = t.slice(0, labels0.length);
  const [where, mtaLabel, readLabel, walkLabel, stopLabel] = t.slice(labels0.length);
  const walk = useNoticeWalk(steps, auto && said.ready && clips.ready, spokenEnglish ? "en-US" : lang);
  // The choices show once the walk has asked, or straight away when it was opened without playing.
  const [asked, setAsked] = useState(!auto);
  const played = useRef(false);
  useEffect(() => {
    if (walk.playing) played.current = true;
    if ((walk.step !== null && walk.step >= askAt && askAt >= 0) || (!walk.playing && played.current)) setAsked(true);
  }, [walk.step, walk.playing, askAt]);
  // Picking a way plays it from the top.
  const replay = useRef(false);
  useEffect(() => { if (replay.current && said.ready && clips.ready) { replay.current = false; walk.play(); } }, [english, said.ready, clips.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  // The map follows the walk: the step being said, and the whole walk between parts.
  const now = walk.step === null ? null : english[walk.step] ?? null;
  const map: StepMap | null = now?.map ?? plan?.whole ?? null;
  useEffect(() => {
    setWalkFocus(map ? { ids: map.stations, corners: [], bus: (map.bus ?? []).map((b) => b.route), map, ...(now?.entrance ? { entrance: now.entrance } : {}) } : null);
  }, [map, now]);
  useEffect(() => () => setWalkFocus(null), []);
  const [info, setInfo] = useState(false);
  if (!plan) return null;
  const mta = outages.map((o) => [`${o.equipment}: ${o.serving}`, o.alternative].filter(Boolean).join("\n")).join("\n\n");
  const btn = "flex h-9 items-center gap-1.5 rounded-[18px] border border-[rgba(148,163,184,0.3)] px-3 text-[13px] font-semibold text-[#f1f5f9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]";
  const chip = "min-h-8 shrink-0 rounded-lg border px-2.5 text-left text-[12.5px] font-semibold leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]";
  const chipOn = (on: boolean, done: boolean) => (on ? "border-[#60a5fa] bg-[rgba(96,165,250,0.2)] text-white" : done ? "border-[rgba(148,163,184,0.3)] bg-transparent text-[#a5b4cb]" : "border-[rgba(148,163,184,0.3)] bg-transparent text-[#e2e8f0]");
  const pick = (key: string) => {
    replay.current = true;
    const c = ask?.choices.find((x) => x.key === key);
    if (c?.ask) { setAsking(c.ask); setPart(null); return; }
    setPart(key);
    setHeard((h) => new Set(h).add(key));
  };
  return (
    <div data-testid="outage-walk" data-step={walk.step ?? undefined} data-part={part ?? undefined} className="relative flex flex-col gap-2.5 rounded-[14px] border border-[rgba(148,163,184,0.16)] bg-[rgba(15,23,42,0.35)] p-3 text-[#f1f5f9]">
      <button type="button" aria-label={mtaLabel} aria-expanded={info} onClick={() => setInfo((v) => !v)}
        className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full text-[#cbd5e1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]">
        <Info className="h-4 w-4" aria-hidden />
      </button>
      {info ? <p data-testid="outage-mta" className="mr-8 whitespace-pre-line text-[13px] leading-[1.45] text-[#cbd5e1]">{mta}</p> : null}
      {said.failed ? <p className="text-[12px] text-[#a5b4cb]">Could not translate this notice, so it is in English.</p> : null}
      <ol className="mr-8 flex flex-col gap-1 text-[13px] leading-[1.4]" aria-label="What to do" aria-live="polite">
        {steps.map((s, i) => (
          <li key={`${part ?? ""}:${i}`} data-testid="outage-step" className={walk.step === i ? "font-semibold text-white" : walk.playing ? "text-[#a5b4cb]" : "text-[#e2e8f0]"}>{s.text}</li>
        ))}
      </ol>
      {ask && asked ? (
        // "Where are you going?": one chip a way; the ones already heard are dimmed.
        <div role="group" aria-label={where} data-testid="outage-journey" className="flex flex-wrap items-center gap-1.5">
          {ask.choices.map((c, i) => (
            <button key={c.key} type="button" aria-pressed={c.key === part} className={`${chip} ${chipOn(c.key === part, heard.has(c.key))}`} onClick={() => pick(c.key)}>{labels[i] ?? c.label}</button>
          ))}
        </div>
      ) : null}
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
