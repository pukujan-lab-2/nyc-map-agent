import { useSyncExternalStore } from "react";

/**
 * Words for the Ask box, put there by another part of the app for the rider to finish and send: a notice's
 * "Somewhere else" starts a trip with the notice named ("Downtown 1 trains skip 125 Street. Plan a trip to ").
 * The agent overlay takes the draft into the box, focuses it and clears it.
 */
let draft: { text: string; nonce: number } | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function draftAsk(text: string): void {
  draft = { text, nonce: Date.now() };
  emit();
}
export function takeAskDraft(): void {
  if (!draft) return;
  draft = null;
  emit();
}
export function useAskDraft() {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => draft);
}
