/**
 * The app's one AudioContext (owner, 2026-12-03). A phone only starts sound in a context it saw running during a
 * tap, so this one is opened and resumed on the first tap anywhere in the app, long before a line is asked for.
 * `speakKokoro` then speaks on it instead of opening one after the network has answered, which is the case that
 * left a notice silent on the owner's phone: the context was created after an await, so the gesture was spent.
 */

let ctx: AudioContext | null = null;

/** The shared context, or null where the browser has no Web Audio. */
export function audioContext(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  if (!ctx) { try { ctx = new AudioContext(); } catch { return null; } }
  return ctx;
}

/** Resume the shared context. A phone may suspend it on a call, a locked screen or a long stay in the background. */
export function unlockAudio(): void {
  const c = audioContext();
  if (c && c.state !== "running") void c.resume().catch(() => undefined);
}

/**
 * Resume the shared context on every tap and key press, so whichever one a rider uses to open a notice is the one
 * that unlocks its sound. Returns the removal; the app installs this once (`main.tsx`).
 */
export function installAudioUnlock(target: Window = window): () => void {
  const onTap = () => unlockAudio();
  const events = ["pointerdown", "keydown", "touchstart"] as const;
  for (const e of events) target.addEventListener(e, onTap, { capture: true, passive: true });
  return () => { for (const e of events) target.removeEventListener(e, onTap, { capture: true }); };
}
