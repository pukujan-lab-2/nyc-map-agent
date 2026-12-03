import { useEffect, useState } from "react";
import { clipKey, spokenText } from "./clipKey";

/**
 * Which pre-made clip says each step of a notice walk (server/features/agent/noticeClips.ts). The server names the
 * voice it makes clips with (GET /api/tts/voice); the phone keeps that answer so a walk it has heard before still
 * finds its clips with no signal, where the offline worker (public/sw.js) has kept them.
 */
interface VoiceInfo { voice: string; langs: string[] }

const KEY = "nma.voice.clips";
let asked: Promise<VoiceInfo | null> | undefined;

const saved = (): VoiceInfo | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? "null") as VoiceInfo | null; } catch { return null; } };

/** The server's clip voice, asked once a visit; the last answer this phone saved when the server can't be reached. */
const voiceInfo = (): Promise<VoiceInfo | null> =>
  (asked ??= fetch(`${(import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "")}/api/tts/voice`, { signal: AbortSignal.timeout(3000) })
    .then((r) => r.json() as Promise<VoiceInfo>)
    .then((v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private window */ } return v; })
    .catch(saved));

/** Each line's clip key in `lang`, or null where the server makes no clips (another language, clips off). */
export async function stepClips(texts: string[], lang: string, info: VoiceInfo | null): Promise<Array<string | null>> {
  if (!info?.langs.includes(lang)) return texts.map(() => null);
  return Promise.all(texts.map((t) => clipKey(spokenText(t), lang, info.voice)));
}

const NONE: Array<string | null> = [];

/** How long a phone keeps a clip it has heard: the key never changes, so the saved sound always answers. */
const PREFETCH_TIMEOUT_MS = 20_000;

/**
 * Fetch a walk's sounds into the browser's cache before the steps that need them (owner, 2026-12-03). The clips are
 * made ahead on the server, but until now nothing downloaded them until the moment a step spoke, so the first tap
 * on a phone paid a network round trip at exactly the wrong moment. The offline worker (public/sw.js) saves each
 * clip it serves, so this also makes the rest of the walk work with no signal.
 */
export function prefetchClips(clips: Array<string | null>): void {
  if (typeof fetch === "undefined") return;
  const base = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");
  for (const key of new Set(clips)) {
    if (!key) continue;
    void fetch(`${base}/api/tts/clip/${key}`, { signal: AbortSignal.timeout(PREFETCH_TIMEOUT_MS) }).catch(() => undefined);
  }
}

/** `stepClips` for a component: `ready` once the keys are known (none when there are none). */
export function useStepClips(texts: string[], lang: string): { clips: Array<string | null>; ready: boolean } {
  const id = [lang, ...texts].join("\u0000");
  const [got, setGot] = useState<[string, Array<string | null>]>();
  useEffect(() => {
    let alive = true;
    const [l, ...lines] = id.split("\u0000");
    void voiceInfo().then((v) => stepClips(lines, l, v)).catch(() => NONE).then((c) => {
      if (!alive) return;
      // Every step of this walk, not just the one about to speak.
      prefetchClips(c);
      setGot([id, c]);
    });
    return () => { alive = false; };
  }, [id]);
  const ready = got?.[0] === id;
  return { clips: ready ? got[1] : NONE, ready };
}
