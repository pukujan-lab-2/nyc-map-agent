import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Info, RotateCcw } from "lucide-react";
import { useAppLang } from "@/lib/i18n/appLang";
import { unlockAudio } from "@/lib/voice/audioUnlock";
import { useStepClips } from "@/lib/voice/clips";
import { useVoicePrefs } from "@/lib/voice/voicePrefs";
import { say } from "@/lib/voice/say";
import { useNoticeLines } from "../noticeLang";
import { ASK_QUESTIONS, askItem, askReducer, askStart, askTotal, type AskItem, type AskRun } from "./askSequence";

/** A line the walk shows and says. Any other fields (the step's map) come back through `onStep`. */
export interface AskLine { minMs?: number; text: string; say: string }
/**
 * A chip under a question. One with `steps` plays only those (the overview is never said again); one with `side`
 * asks that side's question instead ("Leaving from one of these", "I need step-free").
 */
export type AskChip<S extends AskLine> = {
  key: string;
  label: string;
  /** False for a station's name, which stays as it is in every language. */
  translate?: boolean;
} & ({ steps: S[]; side?: undefined } | { side: string; steps?: undefined });
/**
 * One question and its chips. `question` is in English; the player translates it and waits for a tap. With no
 * `question` the side asks nothing: its chips stay up and play in turn by themselves, until a tap plays only one (a
 * notice's "125 St", "116 St", up from the first second). `again: null` skips "Anywhere else?" after a chip plays
 * and offers only the chips not heard yet (an escalator's "Going in", then "Coming out").
 */
export interface AskSide<S extends AskLine> { key: string; question?: string; chips: AskChip<S>[]; again?: null }
/**
 * One walk that asks (`docs/design/notice-ask-preview.html`): `overview` plays once, then the first side's question
 * with its chips, or its chips in turn. With no sides (or no chips) the overview is the whole walk.
 */
export interface AskPlan<S extends AskLine> {
  overview: S[];
  sides: AskSide<S>[];
}

/**
 * A walk named by its words: the questions, each chip and every line. The line panel rebuilds its notices on every
 * live refresh (every 30 s), so an unchanged walk arrives as a new object; this tells it apart from another walk.
 */
export function askPlanKey<S extends AskLine>(plan: AskPlan<S>): string {
  return JSON.stringify([plan.overview.map((s) => s.text), plan.sides.map((x) => [x.key, x.question, x.again === null, x.chips.map((c) => [c.key, c.label, c.side ?? null, (c.steps ?? []).map((s) => s.text)])])]);
}

/** A side that asks nothing, as the chips the walk plays by itself; undefined for a side that asks. */
const runOf = <S extends AskLine>(side: AskSide<S> | undefined): AskRun[] | undefined =>
  side && side.question === undefined ? side.chips.flatMap((c) => (c.steps?.length ? [{ key: c.key, steps: c.steps.length }] : [])) : undefined;

const WORDS = [ASK_QUESTIONS.again, "Previous step", "Next step", "Replay step", "Tap to hear", "All steps", "Hide steps", "The MTA's words", "Pause", "Resume", "Replay", "All stops", "Follow train"] as const;
/** More chips than this go on one row that swipes, so the sheet stays short. */
const ROW = 5;

export interface AskWalkProps<S extends AskLine> {
  plan: AskPlan<S>;
  summary?: boolean;
  /** Start reading when the walk opens (a tap); false shows the first step and waits. */
  auto: boolean;
  /** Test ids: `${name}-walk`, `-say`, `-ask`, `-mta`. */
  name: string;
  /** The MTA's own words, behind (i). */
  mta?: string;
  /** The step on screen, for the map; while a question is up, the overview's last step. Null when closed. */
  onStep: (step: S | null, kind: AskItem["kind"], playing?: boolean, overview?: boolean) => void;
  /**
   * A chip with steps was tapped. True when it played somewhere else (an alternative that leaves the station plays
   * as a trip, in 3D and Street), so the walk stops here instead of reading the steps.
   */
  onPick?: (key: string, steps: S[]) => boolean;
}

/**
 * The player for a walk that asks: it reads by itself, one step at a time, with back and next arrows and no play
 * button. The voice follows "Speak answers" in Settings; with it off the steps move on paced for reading.
 * Shared by service notices and elevator outages.
 */
export function AskWalk<S extends AskLine>({ plan: given, auto, name, mta, onStep, onPick, summary }: AskWalkProps<S>) {
  // The overview plays once per opening (owner, 2026-11-29): the same walk handed over again keeps the one already
  // open, so nothing below sees a change and nothing starts over.
  const walk = useMemo(() => askPlanKey(given), [given]);
  const steady = useRef({ walk, plan: given });
  if (steady.current.walk !== walk) steady.current = { walk, plan: given };
  const plan = steady.current.plan;
  const lang = useAppLang();
  const muted = !useVoicePrefs().speak;
  const sides = useMemo(() => plan.sides.filter((x) => x.chips.length), [plan]);
  const asks = sides.length > 0;
  const chipsAll = useMemo(() => sides.flatMap((x) => x.chips), [sides]);

  // Every line the walk can say, translated together, once: the overview, each chip's steps, the questions, the
  // chips' words and the player's own words.
  const flat = useMemo(() => [...plan.overview, ...chipsAll.flatMap((c) => c.steps ?? [])], [plan, chipsAll]);
  const offset = useMemo(() => {
    const m = new Map<AskChip<S>, number>();
    let k = plan.overview.length;
    for (const c of chipsAll) { m.set(c, k); k += c.steps?.length ?? 0; }
    return m;
  }, [plan, chipsAll]);
  const labels = useMemo(() => chipsAll.filter((c) => c.translate !== false).map((c) => c.label), [chipsAll]);
  const words = useMemo(() => [...flat.map((s) => s.text), ...sides.map((x) => x.question ?? ""), ...labels, ...WORDS], [flat, sides, labels]);
  const said = useNoticeLines(words, lang);
  const spokenEnglish = lang === "en" || said.failed;
  const qAt = flat.length, lAt = qAt + sides.length, wAt = lAt + labels.length;
  const t = (k: (typeof WORDS)[number]) => said.lines[wAt + WORDS.indexOf(k)] ?? k;
  const questionOf = (side: string, again: boolean) => {
    const i = Math.max(0, sides.findIndex((x) => x.key === side));
    if (sides[i]?.question === undefined) return "";
    if (again) return sides[i]?.again === null ? "" : t(ASK_QUESTIONS.again);
    return said.lines[qAt + i] ?? sides[i]?.question ?? "";
  };
  const labelOf = useMemo(() => {
    const m = new Map<AskChip<S>, string>();
    let k = lAt;
    for (const c of chipsAll) m.set(c, c.translate === false ? c.label : said.lines[k++] ?? c.label);
    return m;
  }, [chipsAll, lAt, said.lines]);
  // What the voice says: each step, then each question, then "Anywhere else?".
  const sayings = useMemo(() => [
    ...flat.map((s, i) => (spokenEnglish ? s.say : said.lines[i] ?? s.text)),
    ...sides.map((x, i) => (x.question === undefined ? "" : said.lines[qAt + i] ?? x.question)),
    said.lines[wAt] ?? ASK_QUESTIONS.again,
  ], [flat, sides, said.lines, spokenEnglish, qAt, wAt]);
  const clips = useStepClips(sayings, spokenEnglish ? "en" : lang);
  const ready = said.ready && clips.ready;

  const first = sides[0]?.key ?? "";
  const run = useMemo(() => runOf(sides[0]), [sides]);
  const [s, send] = useReducer(askReducer, undefined, () => askStart(plan.overview.length, asks, false, first));
  // A new plan (another notice) starts again; a tap starts it reading once its words are ready.
  const started = useRef<object | null>(null);
  useEffect(() => {
    if (!ready || started.current === plan) return;
    started.current = plan;
    send({ type: "open", overview: plan.overview.length, asks, play: auto, side: first, walk, ...(run ? { run } : {}) });
  }, [ready, plan, asks, auto, first, walk, run]);

  const side = sides.find((x) => x.key === s.side) ?? sides[0];
  // A side that is not asked again offers only what has not been heard ("Coming out" after "Going in").
  const chips = (side?.chips ?? []).filter((c) => !(side?.again === null && s.again && s.heard.includes(c.key)));
  const picked = chips.find((c) => c.key === s.picked && c.steps) ?? null;
  const item = askItem(s);
  const flatIndex = item.kind === "overview" ? item.i : item.kind === "alt" && picked ? offset.get(picked)! + item.i : null;
  const step: S | null = flatIndex !== null ? flat[flatIndex] ?? null : plan.overview[plan.overview.length - 1] ?? null;
  const line = item.kind === "ask" ? questionOf(item.side, item.again) : flatIndex !== null ? said.lines[flatIndex] ?? step?.text ?? "" : "";
  const sayIndex = item.kind === "ask" ? (item.again ? sayings.length - 1 : flat.length + Math.max(0, sides.findIndex((x) => x.key === item.side))) : flatIndex;

  // The map follows the step on screen.
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;
  const [overview, setOverview] = useState(false);
  const playing = summary ? s.playing : undefined;
  useEffect(() => { onStepRef.current(step, item.kind, playing, overview); }, [step, item.kind, playing, overview]);
  useEffect(() => () => onStepRef.current(null, "overview"), []);

  const [audioBlocked, setAudioBlocked] = useState(false);

  // Say the step, then move on: spoken, once the voice ends and it has been up a moment; muted, paced for reading.
  useEffect(() => {
    if (!s.playing || !ready || sayIndex === null) return;
    // Nothing to say (a side not asked again): the chips are already up.
    if (item.kind === "ask" && !line) { send({ type: "ended" }); return; }
    setAudioBlocked(false);
    let spoke = muted, dwelt = false, alive = true;
    const next = () => { if (alive && spoke && dwelt) send({ type: "ended" }); };
    // The voice already gates advancement. Estimate reading time only in silent mode.
    const dwell = summary
      ? Math.max(step?.minMs ?? 2400, muted ? 950 + line.split(/\s+/).length * 350 : 0)
      : muted ? 1500 + line.length * 45 : 900;
    const timer = setTimeout(() => { dwelt = true; next(); }, dwell);
    const hush = muted
      ? () => undefined
      : say(
        sayings[sayIndex] ?? "",
        spokenEnglish ? "en-US" : lang,
        () => { spoke = true; next(); },
        false,
        undefined,
        clips.clips[sayIndex],
        () => { if (alive) { setAudioBlocked(true); send({ type: "stop" }); } },
      );
    return () => { alive = false; clearTimeout(timer); hush(); };
  }, [s.turn, s.playing, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const [info, setInfo] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const total = askTotal(s);
  const chipCount = chips.length;
  const chip = "h-9 shrink-0 rounded-lg border px-2.5 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]";
  const plain = "border-[rgba(148,163,184,0.3)] text-[#e2e8f0]";
  const arrow = "flex h-9 w-9 items-center justify-center rounded-lg border border-[rgba(148,163,184,0.3)] text-[#f1f5f9] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]";
  // Scannable step list for the active section when it has 2+ steps (#379).
  const sectionSteps = item.kind === "overview"
    ? plan.overview.map((st, k) => ({ text: said.lines[k] ?? st.text, goTo: k, active: item.i === k }))
    : item.kind === "alt" && picked?.steps?.length
      ? picked.steps.map((st, k) => ({
        text: said.lines[(offset.get(picked) ?? 0) + k] ?? st.text,
        goTo: s.overview + (s.asks && !s.quiet ? 1 : 0) + k,
        active: item.i === k,
      }))
      : [];
  const replay = () => { unlockAudio(); setAudioBlocked(false); send({ type: "go", to: s.at }); };
  const [paused, setPaused] = useState(false);
  if (summary) {
    const finished = !s.playing && !paused && !audioBlocked && s.at === total - 1;
    const toggle = () => {
      unlockAudio();
      setAudioBlocked(false);
      setPaused(s.playing);
      if (s.playing) send({ type: "stop" });
      else send({ type: "go", to: finished ? 0 : s.at });
    };
    return (
      <div data-testid={`${name}-walk`} data-step={s.at} data-playing={s.playing || undefined} className="flex flex-col gap-2 text-[#f1f5f9] [@media(max-height:700px)]:gap-1">
        {info && <p data-testid={`${name}-mta`} className="whitespace-pre-line text-sm">{mta}</p>}
        {said.failed && <p className="text-xs">Could not translate this notice, so it is in English.</p>}
        <p data-testid={`${name}-say`} aria-live="polite" className="text-[16px] leading-snug [@media(max-height:700px)]:text-sm">{line}</p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={toggle} className={`${chip} ${plain}`}>
            {audioBlocked ? t("Tap to hear") : s.playing ? t("Pause") : finished ? t("Replay") : t("Resume")}
          </button>
          <div aria-hidden className="flex flex-1 gap-1">
            {plan.overview.map((_, i) => <i key={i} className={`h-1 flex-1 rounded-full ${i <= s.at ? "bg-sky-300" : "bg-slate-600"}`} />)}
          </div>
          {step?.minMs && <button type="button" className={`${chip} ${plain}`} onClick={() => setOverview(v => !v)}>
            {overview ? t("Follow train") : t("All stops")}
          </button>}
          {mta && <button type="button" aria-label={t("The MTA's words")} aria-expanded={info}
            onClick={() => setInfo(v => !v)} className={arrow}><Info size={17} /></button>}
        </div>
      </div>
    );
  }
  return (
    <div data-testid={`${name}-walk`} data-step={s.at} data-side={s.side || undefined} data-ask={item.kind === "ask" || undefined} data-playing={s.playing || undefined}
      className="relative flex flex-col gap-2.5 text-[#f1f5f9]">
      {mta ? (
        <button type="button" aria-label={t("The MTA's words")} aria-expanded={info} onClick={() => setInfo((v) => !v)}
          className="absolute -top-1 right-0 flex h-8 w-8 items-center justify-center rounded-full text-[#cbd5e1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa]">
          <Info className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
      {info && mta ? <p data-testid={`${name}-mta`} className="mr-9 whitespace-pre-line text-[13px] leading-[1.45] text-[#cbd5e1]">{mta}</p> : null}
      <div aria-hidden className={`flex gap-1 ${mta ? "mr-9" : ""} pt-1.5`}>
        {Array.from({ length: total }, (_, k) => (
          <i key={k} className="h-1 flex-1 rounded-sm" style={{ background: k === s.at ? "#f1f5f9" : k < s.at ? "#94a3b8" : "rgba(148,163,184,0.25)" }} />
        ))}
      </div>
      {said.failed ? <p className="text-[12px] text-[#a5b4cb]">Could not translate this notice, so it is in English.</p> : null}
      <p data-testid={`${name}-say`} aria-live="polite" className="min-h-11 text-[16px] font-medium leading-[1.4]">{line}</p>
      {showSteps && sectionSteps.length > 1 ? (
        <ol data-testid={`${name}-steps`} className="max-h-24 space-y-1 overflow-y-auto overscroll-contain pr-1 text-[12.5px] leading-[1.35]">
          {sectionSteps.map((st, k) => (
            <li key={k}>
              <button type="button" aria-current={st.active ? "step" : undefined}
                onClick={() => { unlockAudio(); setAudioBlocked(false); send({ type: "go", to: st.goTo }); }}
                className={`flex min-h-[26px] w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60a5fa] ${st.active ? "bg-[rgba(37,99,235,0.28)] font-semibold text-white" : "text-[#cbd5e1] hover:bg-white/5"}`}>
                <span className="shrink-0 tabular-nums text-[#94a3b8]">{k + 1}.</span>
                <span className="min-w-0 truncate">{st.text}</span>
              </button>
            </li>
          ))}
        </ol>
      ) : null}
      {/* A side that asks nothing shows its chips from the first second, so a stop can be tapped any time
          (owner, 2026-11-29); a question's chips wait for the question. */}
      {asks && (item.kind !== "overview" || side?.question === undefined) ? (
        <div role="group" data-testid={`${name}-ask`} aria-label={questionOf(s.side, s.again) || questionOf(s.side, false) || undefined}
          className={`flex gap-1.5 ${chipCount > ROW ? "flex-nowrap overflow-x-auto overflow-y-hidden pb-0.5 [scrollbar-width:none]" : "flex-wrap"}`}>
          {chips.map((c) => {
            if (c.side !== undefined) {
              const to = c.side;
              const toRun = runOf(sides.find((x) => x.key === to));
              return <button key={c.key} type="button" onClick={() => { unlockAudio(); setAudioBlocked(false); send({ type: "side", to, ...(toRun ? { run: toRun } : {}) }); }} className={`${chip} ${plain}`}>{labelOf.get(c)}</button>;
            }
            const on = c.key === s.picked;
            const heard = s.heard.includes(c.key) && !on;
            const n = c.steps.length;
            // Anything else left to pick once this plays, on a side that asks? Without, the walk ends after it.
            const more = chips.some((o) => o.key !== c.key && !(side?.again === null && s.heard.includes(o.key)));
            return (
              <button key={c.key} type="button" aria-pressed={on} data-heard={heard || undefined} onClick={() => { unlockAudio(); setAudioBlocked(false); if (onPick?.(c.key, c.steps)) send({ type: "stop" }); else send({ type: "pick", key: c.key, steps: n, more }); }}
                className={`${chip} ${on ? "border-[#60a5fa] bg-[rgba(37,99,235,0.24)] text-white" : heard ? "border-[rgba(148,163,184,0.22)] text-[#94a3b8]" : plain}`}>
                {labelOf.get(c)}
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" aria-label={t("Previous step")} disabled={s.at <= 0} onClick={() => { unlockAudio(); setAudioBlocked(false); send({ type: "go", to: s.at - 1 }); }} className={arrow}><ChevronLeft className="h-4 w-4" aria-hidden /></button>
        <button type="button" aria-label={t("Next step")} disabled={s.at >= total - 1} onClick={() => { unlockAudio(); setAudioBlocked(false); send({ type: "go", to: s.at + 1 }); }} className={arrow}><ChevronRight className="h-4 w-4" aria-hidden /></button>
        <button type="button" aria-label={t("Replay step")} onClick={replay} className={arrow}><RotateCcw className="h-4 w-4" aria-hidden /></button>
        {sectionSteps.length > 1 ? (
          <button type="button" aria-expanded={showSteps} onClick={() => setShowSteps((v) => !v)}
            className={`${chip} ${showSteps ? "border-[#60a5fa] bg-[rgba(37,99,235,0.24)] text-white" : plain}`}>
            {showSteps ? t("Hide steps") : `${t("All steps")} (${sectionSteps.length})`}
          </button>
        ) : null}
        {audioBlocked && !muted ? (
          <button type="button" onClick={replay} className={`${chip} border-[#60a5fa] bg-[rgba(37,99,235,0.24)] text-white`}>
            {t("Tap to hear")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
