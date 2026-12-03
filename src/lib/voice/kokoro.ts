import { audioContext } from "./audioUnlock";
import { mainScript } from "./tts";
/**
 * The answer read aloud by Kokoro through POST /api/tts (#37), instead of the browser's own voice.
 * The server streams 16-bit mono PCM; each piece is queued on a Web Audio clock as it arrives, so
 * speech starts at the first sound. Before any sound has played, a failure calls `onFail` and the
 * caller speaks with the browser voice instead; a server that failed is not asked again for a minute.
 * A `keep` line (the trip preview's steps, #132) is marked for the offline worker (public/sw.js), which
 * saves its sound and plays it back from the phone when the same line is asked for again.
 * A notice walk's step names its `clip`, made ahead on the server: that is fetched first, and only a clip that is
 * not ready (or can't be reached) falls back to POST /api/tts, then to the browser voice.
 */

/** The app's languages Kokoro has a voice for (the server's TTS_LANGS). */
const LANGS = new Set(["en", "es", "fr", "zh"]);
const RETRY_AFTER_MS = 60_000;
let downUntil = 0;

/**
 * How long each wait may last before the next fallback takes over (owner, 2026-12-03). Without these a phone
 * whose clip request or stream never answers stayed silent for as long as the connection did, with the walk
 * frozen on its first step and nothing on screen saying why.
 */
export const STALL_MS = { clip: 2_500, live: 8_000, stream: 10_000 } as const;

/** `work`, or "stalled" once `ms` has passed: a network stack that never answers cannot hold the line. */
async function bounded<T>(work: Promise<T>, ms: number): Promise<T | "stalled"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stall = new Promise<"stalled">((resolve) => { timer = setTimeout(() => resolve("stalled"), ms); });
  try { return await Promise.race([work, stall]); } finally { clearTimeout(timer); }
}

/** The Kokoro language to say `text` in, or null when the browser voice should (another script, or a language Kokoro lacks). Pure. */
export function kokoroLang(text: string, lang?: string | null): string | null {
  // The text's main writing system decides, not one stray word in another (see mainScript).
  const script = mainScript(text);
  if (script) return script.borrow === "zh-CN" ? "zh" : null;
  const base = (lang || (typeof navigator === "undefined" ? "en" : navigator.language) || "en").slice(0, 2).toLowerCase();
  return LANGS.has(base) ? base : null;
}

export const kokoroUp = (now = Date.now()): boolean => now >= downUntil && typeof AudioContext !== "undefined";

/** 16-bit little-endian mono PCM → floats in [-1, 1]. An odd trailing byte is ignored. Pure. */
export function pcm16ToFloat(b: Uint8Array): Float32Array {
  const n = b.length >> 1;
  const out = new Float32Array(n);
  const dv = new DataView(b.buffer, b.byteOffset, n * 2);
  for (let i = 0; i < n; i++) out[i] = dv.getInt16(i * 2, true) / 32768;
  return out;
}

/**
 * The speech for one line: the pre-made clip when there is one and it is ready, else the line made now.
 * Throws when the network is gone and no saved copy answers. Exported for tests.
 */
export async function openSpeech(text: string, lang: string, keep: boolean, clip: string | null | undefined, signal: AbortSignal, f: typeof fetch = fetch): Promise<Response> {
  const base = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");
  if (clip) {
    // A cancel here only means the live request below starts already aborted, which the caller ignores.
    const res = await bounded(f(`${base}/api/tts/clip/${clip}`, { signal }).catch(() => null), STALL_MS.clip);
    if (res && res !== "stalled" && res.ok) return res;
  }
  const live = await bounded(f(`${base}/api/tts`, { method: "POST", headers: { "content-type": "application/json", ...(keep ? { "x-keep": "1" } : {}) }, body: JSON.stringify({ text, lang }), signal }), STALL_MS.live);
  // A stalled request is a failure, not a wait: the caller hands the line to the phone's own voice.
  if (live === "stalled") throw new Error("speech request stalled");
  return live;
}

/** Speaks `text`; returns cancel. `onEnd` fires once (after the last sound, on cancel, or on a failure after sound began). `onFail` fires instead if nothing played. */
export function speakKokoro(text: string, lang: string, onEnd: () => void, onFail: () => void, keep = false, clip?: string | null): () => void {
  const ctrl = new AbortController();
  const sources: AudioBufferSourceNode[] = [];
  let done = false;
  let heard = false;
  // The app's one context, opened and resumed on a tap (audioUnlock.ts). Opening it here instead, after the
  // network had answered, left a phone's notice silent: by then the context is no longer part of a gesture.
  const ctx = audioContext();
  /** Silence this line. The shared context stays open, so the next step can start on the same unlocked one. */
  const hush = () => { for (const s of sources) { try { s.stop(); } catch { /* not started */ } } };
  const finish = () => {
    if (done) return;
    done = true;
    ctrl.abort();
    hush();
    onEnd();
  };
  const fail = () => {
    if (done) return;
    if (heard) return finish();
    done = true;
    downUntil = Date.now() + RETRY_AFTER_MS;
    ctrl.abort();
    hush();
    onFail();
  };
  void (async () => {
    try {
      const res = await openSpeech(text, lang, keep, clip, ctrl.signal);
      if (done) return;
      // A 415 or 429 says this text can't be read now, not that the server is down: the browser voice takes it.
      if (!res.ok || !res.body) {
        if (res.status === 415 || res.status === 429) { done = true; onFail(); return; }
        return fail();
      }
      const rate = Number(res.headers.get("x-sample-rate")) || 24000;
      if (!ctx) return fail();
      if (ctx.state !== "running") await ctx.resume().catch(() => undefined);
      // Still suspended: nothing would sound, so the phone's own voice takes the line rather than silence.
      if (done) return;
      if (ctx.state !== "running") return fail();
      const reader = res.body.getReader();
      let next = 0;
      let carry: Uint8Array = new Uint8Array(0);
      for (;;) {
        const step = await bounded(reader.read(), STALL_MS.stream);
        // A stream that stops mid-line: keep what has played, or hand the line over if nothing has.
        if (step === "stalled") { ctrl.abort(); return heard ? finish() : fail(); }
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
      if (!last) return fail();
      last.onended = finish;
    } catch {
      fail();
    }
  })();
  return () => {
    for (const s of sources) { try { s.stop(); } catch { /* not started */ } }
    finish();
  };
}
