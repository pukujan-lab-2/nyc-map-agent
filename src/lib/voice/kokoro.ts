import { audioContext, clipAudio, pcm16ToWavBlob, setClipPlaying, setPlaybackAudioSession } from "./audioUnlock";
import { mainScript } from "./tts";
/**
 * The answer read aloud by Kokoro through POST /api/tts (#37), instead of the browser's own voice.
 * Live speech streams 16-bit mono PCM queued on the shared AudioContext clock as it arrives.
 * A notice walk's pre-made clip (`clip`) is fetched first and, on browsers with HTMLAudioElement + ObjectURL,
 * wrapped in a 44-byte WAV header and played through the shared tap-unlocked `<audio>` element so iPhone
 * Silent Mode does not mute it (#378). Before any sound has played, a failure or stall calls `onFail`
 * (with `blocked = true` if autoplay/gesture blocked playback) and the caller falls back to the phone's voice.
 */

/** The app's languages Kokoro has a voice for (the server's TTS_LANGS). */
const LANGS = new Set(["en", "es", "fr", "zh"]);
const RETRY_AFTER_MS = 60_000;
/** Timeouts for the speech steps so an unanswered request never silences a walk indefinitely. */
export const STALL_MS = { clip: 2_500, live: 8_000, stream: 10_000 } as const;
let downUntil = 0;
let clipGen = 0;

/** The Kokoro language to say `text` in, or null when the browser voice should (another script, or a language Kokoro lacks). Pure. */
export function kokoroLang(text: string, lang?: string | null): string | null {
  // The text's main writing system decides, not one stray word in another (see mainScript).
  const script = mainScript(text);
  if (script) return script.borrow === "zh-CN" ? "zh" : null;
  const base = (lang || (typeof navigator === "undefined" ? "en" : navigator.language) || "en").slice(0, 2).toLowerCase();
  return LANGS.has(base) ? base : null;
}

export const kokoroUp = (now = Date.now()): boolean =>
  now >= downUntil && (typeof AudioContext !== "undefined" || typeof HTMLAudioElement !== "undefined");

/** 16-bit little-endian mono PCM → floats in [-1, 1]. An odd trailing byte is ignored. Pure. */
export function pcm16ToFloat(b: Uint8Array): Float32Array {
  const n = b.length >> 1;
  const out = new Float32Array(n);
  const dv = new DataView(b.buffer, b.byteOffset, n * 2);
  for (let i = 0; i < n; i++) out[i] = dv.getInt16(i * 2, true) / 32768;
  return out;
}

/** Race `p` against a timer; cleans up the timer once `p` settles. */
function bounded<T>(p: Promise<T>, ms: number): Promise<T | "stalled"> {
  let id: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p.finally(() => clearTimeout(id)),
    new Promise<"stalled">((r) => { id = setTimeout(() => r("stalled"), ms); }),
  ]);
}

async function openSpeechTagged(
  text: string,
  lang: string,
  keep: boolean,
  clip: string | null | undefined,
  signal: AbortSignal,
  f: typeof fetch = fetch,
): Promise<{ res: Response; fromClip: boolean }> {
  const base = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");
  if (clip) {
    // A cancel here only means the live request below starts already aborted, which the caller ignores.
    const res = await bounded(f(`${base}/api/tts/clip/${clip}`, { signal }).catch(() => null), STALL_MS.clip);
    if (res && res !== "stalled" && res.ok) return { res, fromClip: true };
  }
  const live = await bounded(
    f(`${base}/api/tts`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(keep ? { "x-keep": "1" } : {}) },
      body: JSON.stringify({ text, lang }),
      signal,
    }),
    STALL_MS.live,
  );
  if (live === "stalled") throw new Error("speech request stalled");
  return { res: live, fromClip: false };
}

/**
 * The speech for one line: the pre-made clip when there is one and it is ready, else the line made now.
 * Throws when the network is gone and no saved copy answers. Exported for tests.
 */
export async function openSpeech(text: string, lang: string, keep: boolean, clip: string | null | undefined, signal: AbortSignal, f: typeof fetch = fetch): Promise<Response> {
  return (await openSpeechTagged(text, lang, keep, clip, signal, f)).res;
}

/** Speaks `text`; returns cancel. `onEnd` fires once (after the last sound, on cancel, or on a failure after sound began). `onFail` fires instead if nothing played. */
export function speakKokoro(
  text: string,
  lang: string,
  onEnd: () => void,
  onFail: (blocked?: boolean) => void,
  keep = false,
  clip?: string | null,
): () => void {
  const ctrl = new AbortController();
  const sources: AudioBufferSourceNode[] = [];
  const ctx = audioContext();
  let done = false;
  let heard = false;
  let stopClip: () => void = () => undefined;
  const hush = () => {
    stopClip();
    for (const s of sources) { try { s.stop(); } catch { /* not started */ } }
  };
  const finish = () => {
    if (done) return;
    done = true;
    ctrl.abort();
    hush();
    onEnd();
  };
  const fail = (blocked = false) => {
    if (done) return;
    if (heard) return finish();
    done = true;
    if (!blocked) downUntil = Date.now() + RETRY_AFTER_MS;
    ctrl.abort();
    hush();
    onFail(blocked);
  };
  void (async () => {
    try {
      const { res, fromClip } = await openSpeechTagged(text, lang, keep, clip, ctrl.signal);
      if (done) return;
      // A 415 or 429 says this text can't be read now, not that the server is down: the browser voice takes it.
      if (!res.ok || !res.body) {
        if (res.status === 415 || res.status === 429) { done = true; onFail(false); return; }
        return fail(false);
      }
      const rate = Number(res.headers.get("x-sample-rate")) || 24000;
      const el = fromClip ? clipAudio() : null;
      if (fromClip && el && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const buf = await bounded(res.arrayBuffer(), STALL_MS.stream);
        if (done) return;
        if (buf === "stalled") { ctrl.abort(); return fail(false); }
        const pcm = new Uint8Array(buf);
        if (pcm.length < 2) return fail(false);
        const myGen = ++clipGen;
        const url = URL.createObjectURL(pcm16ToWavBlob(pcm, rate));
        const cleanup = () => {
          if (clipGen === myGen) setClipPlaying(false);
          el.onended = null;
          el.onerror = null;
          try { URL.revokeObjectURL(url); } catch { /* ignore */ }
        };
        stopClip = () => {
          if (clipGen !== myGen) return;
          try { el.pause(); el.removeAttribute("src"); } catch { /* ignore */ }
          cleanup();
        };
        setPlaybackAudioSession();
        setClipPlaying(true);
        el.onended = () => { if (clipGen === myGen && !done) { cleanup(); finish(); } };
        el.onerror = () => { if (clipGen === myGen && !done) { cleanup(); fail(false); } };
        el.src = url;
        try {
          await el.play();
          if (done || clipGen !== myGen) { cleanup(); return; }
          heard = true;
          return;
        } catch (err) {
          cleanup();
          const blocked = err instanceof Error && err.name === "NotAllowedError";
          return fail(blocked);
        }
      }
      if (!ctx) return fail(false);
      if (ctx.state !== "running") await ctx.resume().catch(() => undefined);
      if (done) return;
      if (ctx.state !== "running") return fail(true);
      const reader = res.body.getReader();
      let next = 0;
      let carry: Uint8Array = new Uint8Array(0);
      for (;;) {
        const step = await bounded(reader.read(), STALL_MS.stream);
        if (step === "stalled") { ctrl.abort(); return heard ? finish() : fail(false); }
        const { done: end, value } = step;
        if (done) return;
        if (value) {
          const joined = new Uint8Array(carry.length + value.length);
          joined.set(carry);
          joined.set(value, carry.length);
          const even = joined.length - (joined.length % 2);
          carry = joined.slice(even);
          const f = pcm16ToFloat(joined.subarray(0, even));
          if (f.length) {
            const buf = ctx.createBuffer(1, f.length, rate);
            buf.getChannelData(0).set(f);
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.connect(ctx.destination);
            const at = Math.max(next, ctx.currentTime + 0.05);
            src.start(at);
            next = at + buf.duration;
            sources.push(src);
            heard = true;
          }
        }
        if (end) break;
      }
      const last = sources.at(-1);
      if (!last) return fail(false);
      last.onended = finish;
    } catch {
      fail(false);
    }
  })();
  return () => finish();
}
