### Summary

A rider opening a station on a phone could not find the next trains. The recording shows an empty F view at Elmhurst Av even though the M panel had shown departure times.

### Identity and Lineage

NYC Map Agent phone review on December 14, 2026. First report for this recording.

### Acceptance Criteria

Open a station on a small phone. The first live train and direction should be visible without dragging. An empty line filter should offer other available lines. A missing feed should be distinguishable from an empty schedule.

### Boundaries and Next Action

Inspect the arrivals list before pulling up the phone panel. Compare the same stop with and without the F filter.

### Symptoms

1. **Missing times.** The F view shows an empty list.
2. **Hidden details.** The collapsed station panel shows just the heading above chat.

### Hypotheses (unverified)

The selected line can hide other live trains, and the collapsed panel can hide the arrival list.

**Status** — unverified. **Would confirm** — Other lines have times behind the empty filter. **Would refute** — The full station feed is empty and the entire list is visible. **Experiment** — Replay a station with live M predictions and no F calls on a 320-pixel phone.

### Counter-signal

The rider could see M times in the line panel.

### Honest Caveat

The recording does not establish which other predictions were present at the precise instant the F panel opened.

### Problems vs Gaps

A rider opening a station on a phone could not find the next trains. The recording shows an empty F view at Elmhurst Av even though the M panel had shown departure times. The recording does not establish which other predictions were present at the precise instant the F panel opened.

### Issue Type

operational

### Lifecycle Status

open

### Filer Origin (who initiated this filing)

human-via-agent

### Filing Authorization Evidence

claimed

### Session, Authorization Evidence, and Instruction Reference

The rider explicitly requested this NYC Map Agent issue in the December 14 phone review. The GitHub actor is Pukujan. No separate account attestation.

### Content Author Account or Runtime Identity

agent:codex/2026-12-14-phone-review

### Directing Human GitHub Account ID

Unknown. The project has no directing account mapping.

### Destination Repository

pukujan-lab-2/nyc-map-agent

### Ontology Versions Used

oio=1.1.0; project=1.0.0

### Project Priority Path

Unassigned

### Project Priority Concept ID

Unassigned

### Affected App, Adopter, Users, or Systems

Phone users of NYC Map Agent subway guidance.

### Observed Consequence and Workaround

Riders could miss a train while searching for times. Opening the M line showed times in this recording.

### Evidence Confidence

supported

### Impact if Unresolved

moderate

### Likelihood

observed

### Exposure

intermittent-production

### Exposure Duration

Reported December 14, 2026. Frequency unknown.

### Recoverability

unknown

### Recovery Evidence

Opening a separate line panel revealed predictions. Recovery on the original screen is unverified.

### Risk if the Observation Remains Unresolved

Riders could miss a train while searching for times.

### Risk Introduced by a Proposed Change

A taller sheet can cover the station. A fallback must preserve skip warnings.

### Product or Release Relevance

affects

### Named Product Outcome and Cost of Delay

Open a station on a small phone. The first live train and direction should be visible without dragging. An empty line filter should offer other available lines. A missing feed should be distinguishable from an empty schedule.

### Cost of Delay

Riders could miss a train while searching for times.

### Smallest Useful Product Slice

Open station details at half height and provide an explicit way back to other lines when one line has no times.

### Provenance and Context

The rider supplied a private phone recording. Private media and addresses are omitted.

### Reproducibility Steps and Evidence

At 0:30 the M line panel shows 8, 18 and 27 minutes. At 0:45–0:50 the Elmhurst Av panel says “Only the F” and “No live arrivals right now.” At 1:20 only the station header is visible above chat. These frames support the filter and panel height hypothesis. Inspect the arrivals list before pulling up the phone panel. Compare the same stop with and without the F filter.

### Issue Relations

related: docs/issue-logs/2026-12-14-trip-selection.md

### Citations and References

The station details component filters arrivals by selected line in [TransitCard](https://github.com/pukujan-lab-2/nyc-map-agent/blob/d86d5fcc/src/features/transit/TransitCard.tsx).

### Non-Binding Proposed Next Actions

**Proposal** *(proposal)* — Open station details at half height and provide an explicit way back to other lines when one line has no times. Local changes are under test. Production verification remains open.
