import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { sendAnswer, type Answer } from "./data";
import type { Visit } from "./visit";

/** The first tap is a whole answer. */
const FIRST: Array<[string, Partial<Answer>]> = [
  ["Used it", { available: true }],
  ["Customers only", { available: false, problem: "customers_only" }],
  ["No restroom", { available: false, problem: "no_restroom" }],
];
/** After "Used it", anything else they want to add; each one is optional. */
const MORE: Array<[string, (a: Answer) => boolean, (a: Answer) => Partial<Answer>]> = [
  ["Free", (a) => a.paid === false, (a) => ({ paid: a.paid === false ? null : false })],
  ["Had to buy", (a) => a.paid === true, (a) => ({ paid: a.paid === true ? null : true })],
  ["Needed a code", (a) => a.codeNeeded === true, (a) => ({ codeNeeded: a.codeNeeded ? null : true })],
  ["Staff let me in", (a) => a.staffLetIn === true, (a) => ({ staffLetIn: a.staffLetIn ? null : true })],
];
/** The answer goes this long after the last tap, or when the card closes or the app goes away, whichever is first. */
const SEND_AFTER_MS = 8_000;

/**
 * The reminder after a restroom walk (owner, 2026-11-30): one tap answers it; after "Used it" a few optional chips;
 * close it at any point. The answer goes once, anonymously, with the restroom id.
 */
export function VisitQuestion({ visit }: { visit: Visit }) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const latest = useRef<Answer | null>(null);
  const sent = useRef(false);
  latest.current = answer;

  const send = useCallback(() => {
    if (sent.current || !latest.current) return;
    sent.current = true;
    sendAnswer(latest.current);
  }, []);
  // Closed, or the app put away: what was tapped still goes.
  useEffect(() => {
    const away = () => {
      if (document.visibilityState === "hidden") send();
    };
    document.addEventListener("visibilitychange", away);
    window.addEventListener("pagehide", send);
    return () => {
      document.removeEventListener("visibilitychange", away);
      window.removeEventListener("pagehide", send);
      send();
    };
  }, [send]);
  // A "No" answer has nothing more to add; a "Used it" one waits a little for the chips.
  useEffect(() => {
    if (!answer) return;
    if (!answer.available) return send();
    const t = window.setTimeout(send, SEND_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [answer, send]);

  if (!answer) {
    return (
      <div className="grid grid-cols-3 gap-2" role="group" aria-label={`Did you get to use the restroom at ${visit.name}?`} data-testid="restroom-visit">
        {FIRST.map(([label, patch]) => (
          <Button key={label} type="button" variant={label === "Used it" ? "default" : "secondary"} className="h-auto min-h-11 whitespace-normal rounded-xl px-2 py-2 text-sm" onClick={() => setAnswer({ restroomId: visit.id, onSite: true, ...patch } as Answer)}>
            {label}
          </Button>
        ))}
      </div>
    );
  }
  if (!answer.available) {
    return <p className="text-sm text-muted-foreground" data-testid="restroom-visit">Thanks.</p>;
  }
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Anything else? Optional" data-testid="restroom-visit">
      {MORE.map(([label, on, toggle]) => (
        <Button
          key={label}
          type="button"
          variant={on(answer) ? "default" : "secondary"}
          aria-pressed={on(answer)}
          className="h-auto min-h-10 rounded-full px-3 py-1.5 text-sm"
          onClick={() => {
            if (sent.current) return;
            setAnswer({ ...answer, ...toggle(answer) });
          }}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}
