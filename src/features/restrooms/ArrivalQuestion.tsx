import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { RestroomPhoto } from "@/components/RestroomPhoto";
import { hoursLabel, stateAt } from "@/lib/openHours";
import type { RestroomWalkTarget } from "@/lib/store/restroomWalk";
import { floorStep } from "@/lib/restroomFloor";
import { sendAnswer, type Answer } from "./data";

type Key = "paid" | "customersOnly" | "codeNeeded";
const YES_QUESTIONS: Array<[Key, string]> = [
  ["paid", "Did you have to pay or buy something?"],
  ["customersOnly", "Was it customers only?"],
  ["codeNeeded", "Did you need a code or key?"],
];
const PROBLEMS: Array<[NonNullable<Answer["problem"]>, string]> = [
  ["closed", "Closed"],
  ["customers_only", "Customers only"],
  ["out_of_order", "Out of order"],
  ["not_found", "Couldn't find it"],
];

/**
 * When a walk ends at a restroom (#249): "Was the restroom available to use?"
 * Yes asks up to three quick questions, No asks what happened; every one can
 * be skipped. The answer goes once, anonymously, with the restroom id.
 */
export function ArrivalQuestion({ restroom, onSite = true }: { restroom: RestroomWalkTarget; onSite?: boolean }) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [step, setStep] = useState(0);
  const sent = useRef(false);
  const questions = YES_QUESTIONS.filter(([k]) => restroom.business || k !== "customersOnly");
  const total = answer ? (answer.available ? questions.length : 1) : 0;
  const done = answer !== null && step >= total;

  const send = (a: Answer | null) => {
    if (!a || sent.current) return;
    sent.current = true;
    sendAnswer(a);
  };
  // Answered and then closed part-way: what was answered still goes.
  const latest = useRef<Answer | null>(null);
  latest.current = answer;
  useEffect(() => () => send(latest.current), []);
  useEffect(() => {
    if (done) send(answer);
  }, [done, answer]);

  const next = (patch: Partial<Answer>) => {
    if (answer) setAnswer({ ...answer, ...patch });
    setStep(step + 1);
  };

  // A walk ends at the building, so the floor comes first: "Go up one level to Level 2".
  const goTo = floorStep(restroom.floor);
  if (!answer) {
    return (
      <div className="flex flex-col gap-3" data-testid="restroom-arrival">
        {/* What the store looks like, so the rider knows the door in front of them. */}
        <RestroomPhoto lon={restroom.lon} lat={restroom.lat} name={restroom.name} address={restroom.address} placeId={restroom.googlePlaceId} photoId={restroom.business && restroom.googlePlaceId ? restroom.id : null} />
        {goTo ? (
          <div className="rounded-xl bg-primary/10 px-3 py-2.5" data-testid="restroom-floor-step">
            <p className="text-base font-semibold text-foreground">{goTo}</p>
            {restroom.floor?.near ? <p className="text-sm text-muted-foreground">Near {restroom.floor.near}</p> : null}
          </div>
        ) : null}
        <p className="text-base font-semibold text-foreground">Was the restroom available to use?</p>
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" className="h-12 rounded-full text-base" onClick={() => setAnswer({ restroomId: restroom.id, available: true, onSite })}>Yes</Button>
          <Button type="button" variant="secondary" className="h-12 rounded-full text-base" onClick={() => setAnswer({ restroomId: restroom.id, available: false, onSite })}>No</Button>
        </div>
      </div>
    );
  }

  // Answered: the card keeps only what helps at the door (owner, 2026-11-29): its hours or the
  // warning, what the store looks like, and its Google Maps page.
  if (done) {
    const open = stateAt(restroom.open, new Date());
    return (
      <div className="flex flex-col gap-2" data-testid="restroom-arrival-done">
        <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium">
          <span className={open.status === "open" ? "rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-900" : "rounded-full bg-stone-200 px-2 py-0.5 text-stone-800"}>{hoursLabel(open, new Date())}</span>
          <span className={restroom.business ? "rounded-full bg-amber-100 px-2 py-0.5 text-amber-900" : "rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-900"}>{restroom.business ? "May be customers only" : restroom.fee === true ? "Public · fee" : "Public · free"}</span>
        </div>
        <RestroomPhoto lon={restroom.lon} lat={restroom.lat} name={restroom.name} address={restroom.address} placeId={restroom.googlePlaceId} photoId={restroom.business && restroom.googlePlaceId ? restroom.id : null} />
      </div>
    );
  }

  const [question, options] = answer.available
    ? [questions[step][1], [["Yes", { [questions[step][0]]: true }], ["No", { [questions[step][0]]: false }]] as Array<[string, Partial<Answer>]>]
    : ["What happened?", PROBLEMS.map(([problem, label]) => [label, { problem }] as [string, Partial<Answer>])];

  return (
    <div className="flex flex-col gap-3" data-testid="restroom-arrival">
      <p className="text-xs text-muted-foreground">{step + 1} of {total}</p>
      <p className="text-base font-semibold text-foreground">{question}</p>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label={question}>
        {options.map(([label, patch]) => (
          <Button key={label} type="button" variant="secondary" className="h-auto min-h-11 whitespace-normal rounded-xl py-2 text-sm" onClick={() => next(patch)}>{label}</Button>
        ))}
      </div>
      <Button type="button" variant="ghost" className="h-11 rounded-full text-sm" onClick={() => next({})}>Skip</Button>
    </div>
  );
}
