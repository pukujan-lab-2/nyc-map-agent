### Summary

A rider trying to keep one route to Metropolitan Avenue in Brooklyn saw conflicting transfer instructions. The map pointed to Jackson Heights while the underground trip panel listed Queens Plaza.

### Identity and Lineage

NYC Map Agent phone review on December 14, 2026. First report for this recording.

### Acceptance Criteria

Select a route with a different transfer from the default. Verify that the highlighted option, map, follow banner and underground stop choices agree after the station prompt and after returning to the trip. After Go, the first subway ride should start automatically when location and speed show sustained travel away from the boarding station along the chosen route. Waiting on a platform or losing signal must not start the ride. Keep manual recovery for missing location data. Follow must respect the chosen stops. Moving the camera must preserve the confirmed ride.

### Boundaries and Next Action

Compare a default R to G trip with an M to E to G alternative. Open underground guidance while the alternative is on the map.

### Symptoms

1. **Conflicting transfers.** The map and underground panel name different transfer stations.
2. **Slow response.** The server took over 18 seconds to issue the route command.
3. **Follow drops out.** The M follow banner disappears twice while the trip remains visible.
4. **Boarding is unclear.** The rider reported being aboard the M with no clear way to tell the app.

### Hypotheses (unverified)

Underground guidance may still use the original route after the map switches to an alternative.

**Status** — unverified. **Would confirm** — The same selection produces different route identifiers in the two views. **Would refute** — Both views use the selected itinerary and show its transfer. **Experiment** — Replay the same three route types with location updates paused and compare the active trip identifiers in both views.

The camera may have released the train during a map gesture. **Status** — unverified. **Would confirm** — a drag event coincides with loss of the vehicle key. **Would refute** — the key disappears on an untouched map during a feed refresh. **Experiment** — compare an idle phone with a deliberate pan using the same train reports.

### Counter-signal

The server successfully produced three options. The map shows the alternative transfer.

### Honest Caveat

The recording begins after the initial choice. It cannot show which button the rider tapped or whether following the M changed the selected itinerary.

### Problems vs Gaps

A rider trying to keep one route to Metropolitan Avenue in Brooklyn saw conflicting transfer instructions. The map pointed to Jackson Heights while the underground trip panel listed Queens Plaza. The recording begins after the initial choice. It cannot show which button the rider tapped or whether following the M changed the selected itinerary.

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

Riders could change at the wrong station. No reliable workaround was demonstrated.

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

No recovery is visible in the recording. On the local branch, simulated movement starts the first subway ride from both walking guidance and the line panel. The manual fallback works without location. All three cases passed at four screen sizes. A real underground ride remains unverified.

### Risk if the Observation Remains Unresolved

Riders could change at the wrong station.

### Risk Introduced by a Proposed Change

Changing route state could discard a deliberately saved offline trip.

### Product or Release Relevance

affects

### Named Product Outcome and Cost of Delay

Select a route with a different transfer from the default. Verify that the highlighted option, map, follow banner and underground stop choices agree after the station prompt and after returning to the trip.

### Cost of Delay

Riders could change at the wrong station.

### Smallest Useful Product Slice

Keep the selected itinerary consistent across the map, train following and underground guidance.

### Provenance and Context

The private planning trace shows three options. Planning took 12.9 seconds. The server issued the map command after 18.4 seconds and finished after 20.1 seconds. The trace does not record later phone taps or screen render times. Private media and addresses are omitted.

### Reproducibility Steps and Evidence

At 0:04 the app follows an M toward a transfer at Jackson Heights. At 0:57 it asks whether the rider is in that station. At 1:00 the saved trip estimates Elmhurst Av to Queens Plaza. At 1:30 the map still labels the change to the E at Jackson Heights. These frames support the route disagreement hypothesis. Compare a default R to G trip with an M to E to G alternative. Open underground guidance while the alternative is on the map.

At 0:15 the rider sees “Following your M”. At 0:17 the M line panel offers “Follow a train”. Follow returns around 0:21 and the line panel is back at 0:22. The recording has no touch indicators to establish what triggered either change.

In the [map code](https://github.com/pukujan-lab-2/nyc-map-agent/blob/d86d5fcc/src/features/transit/TransitLayer.tsx), a drag clears Follow. With no train selected, Follow chooses the closest marker on that line to the map center. It can pick a train headed the other way. This supports investigating selection separately from camera movement.

### Issue Relations

related: docs/issue-logs/2026-12-14-phone-arrivals.md

### Citations and References

The [trip overlay](https://github.com/pukujan-lab-2/nyc-map-agent/blob/d86d5fcc/src/features/agent/AgentOverlay.tsx) publishes the active trip. [Underground guidance](https://github.com/pukujan-lab-2/nyc-map-agent/blob/d86d5fcc/src/features/underground/Underground.tsx) derives its progress from a stop list.

### Non-Binding Proposed Next Actions

**Proposal** *(proposal)* — Preserve the selected ride through the walk to the station and separate boarding from camera tracking. A local branch adds boarding confirmation and checks the transfer before following a train. The local branch now estimates boarding from speed and route progress. The camera release and performance on a real underground ride still need verification.
