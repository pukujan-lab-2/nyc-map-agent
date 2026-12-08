/**
 * Shared mobile audio unlock (#378):
 * - A single AudioContext opened and resumed inside user taps (`pointerdown`, `touchend`, `click`, `keydown`),
 *   so live streaming speech does not create a fresh context after an async network wait.
 * - A single HTMLAudioElement primed inside user taps for pre-made notice clips (wrapped as WAV), which plays
 *   through media audio rather than Web Audio's ambient session (so iPhone Silent Mode does not mute notice walks).
 * - `navigator.audioSession.type = "playback"` on Safari 17+ so audio stays audible with the mute switch on.
 */

let ctx: AudioContext | null = null;
let ctxPrimed = false;
let audioEl: HTMLAudioElement | null = null;
let audioPrimed = false;
let clipPlaying = false;

// 1-sample silent 16-bit mono 22050 Hz WAV (46 bytes).
const SILENT_WAV = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQIAAAAAAA==";

/** Ask iOS Safari 17+ for the playback audio session so hardware Silent Mode does not mute speech. */
export function setPlaybackAudioSession(): void {
  try {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession && nav.audioSession.type !== "playback") nav.audioSession.type = "playback";
  } catch {
    /* unsupported or read-only */
  }
}

/** The app's shared AudioContext, or null where Web Audio is absent. */
export function audioContext(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
      ctxPrimed = false;
    } catch {
      return null;
    }
  }
  return ctx;
}

/** The app's shared HTMLAudioElement for notice clips, or null where HTMLAudioElement is absent. */
export function clipAudio(): HTMLAudioElement | null {
  if (typeof Audio === "undefined") return null;
  if (!audioEl) {
    try {
      audioEl = new Audio();
      audioEl.preload = "auto";
      audioPrimed = false;
    } catch {
      return null;
    }
  }
  return audioEl;
}

/** Mark whether `clipAudio()` is actively playing a real clip so `unlockAudio()` never interrupts it. */
export function setClipPlaying(on: boolean): void {
  clipPlaying = on;
}

/**
 * Unlock both the shared AudioContext and shared HTMLAudioElement synchronously inside a user gesture.
 * Safe to call repeatedly on every tap.
 */
export function unlockAudio(): void {
  setPlaybackAudioSession();
  const c = audioContext();
  if (c) {
    if (c.state !== "running") void c.resume().catch(() => undefined);
    if (!ctxPrimed) {
      ctxPrimed = true;
      try {
        const buf = c.createBuffer(1, 1, c.sampleRate || 22050);
        const src = c.createBufferSource();
        src.buffer = buf;
        src.connect(c.destination);
        src.start(0);
      } catch {
        /* ignore priming failure */
      }
    }
  }
  const el = clipAudio();
  if (el && !audioPrimed && !clipPlaying) {
    try {
      el.src = SILENT_WAV;
      void el.play().then(() => {
        if (!clipPlaying) {
          el.pause();
          el.removeAttribute("src");
        }
        audioPrimed = true;
      }).catch(() => {
        audioPrimed = false;
      });
    } catch {
      audioPrimed = false;
    }
  }
}

/** Install app-wide gesture listeners to keep audio unlocked across taps and app switches. */
export function installAudioUnlock(target: Window = window): () => void {
  const onTap = () => unlockAudio();
  const events = ["pointerdown", "touchend", "click", "keydown"] as const;
  for (const e of events) target.addEventListener(e, onTap, { capture: true, passive: true });
  return () => {
    for (const e of events) target.removeEventListener(e, onTap, { capture: true });
  };
}

/** Wrap 16-bit little-endian mono PCM bytes in a 44-byte RIFF/WAVE header. Pure. */
export function pcm16ToWavBytes(pcm: Uint8Array, sampleRate = 24000): Uint8Array {
  const dataLen = pcm.length - (pcm.length % 2);
  const out = new Uint8Array(44 + dataLen);
  const dv = new DataView(out.buffer);
  const writeAscii = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[off + i] = s.charCodeAt(i);
  };
  writeAscii(0, "RIFF");
  dv.setUint32(4, 36 + dataLen, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeAscii(36, "data");
  dv.setUint32(40, dataLen, true);
  out.set(pcm.subarray(0, dataLen), 44);
  return out;
}

/** Wrap 16-bit mono PCM bytes as a `audio/wav` Blob for `<audio>` playback. */
export function pcm16ToWavBlob(pcm: Uint8Array, sampleRate = 24000): Blob {
  const wav = pcm16ToWavBytes(pcm, sampleRate);
  const copy = new Uint8Array(wav.byteLength);
  copy.set(wav);
  return new Blob([copy.buffer], { type: "audio/wav" });
}
