import { useSyncExternalStore } from "react";

/** The Lines button lives with the view controls; the transit layer registers what it opens. */
let openLines: (() => void) | null = null;
/** A My train tap that came before the transit layer's lazy chunk registered (#249). */
let pending = false;
const subs = new Set<() => void>();

export function setLinesControl(fn: (() => void) | null): void {
  openLines = fn;
  subs.forEach((f) => f());
  if (fn && pending) {
    pending = false;
    fn();
  }
}

export function useLinesControl(): (() => void) | null {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => openLines, () => null);
}

/**
 * Open the lines list now, or as soon as the transit layer registers it. On a slow
 * phone My train can be tapped before that chunk has loaded; the tap used to fall
 * back to asking the agent instead of showing the lines.
 */
export function openLinesWhenReady(): void {
  if (openLines) openLines();
  else pending = true;
}
