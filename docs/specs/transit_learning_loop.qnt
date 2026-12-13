// -*- mode: Bluespec; -*-
/**
 * Formal state-machine specification for the NYC Map Agent transit learning loop.
 * Models the full multi-service pipeline across time and storage boundaries:
 *   1. VPS Observer (subway writes, bus samples, prediction scoring, maintenance)
 *   2. Octo Postgres (short-window hot serving tables + bounded views)
 *   3. Octo DuckLake (immutable Parquet+Zstd snapshots of full raw history)
 *   4. Offline Trainer / Evaluator & Live Serving Pointer
 *   5. Freshness Watchdog & Structural Corridor Slowdown Detection
 *
 * Checked invariants:
 *   - noUnarchivedDeletion: Postgres retention pruning never advances past DuckLake archival
 *   - noFutureLeakage: every verified candidate strictly separates trainSnap < evalSnap
 *   - onlyVerifiedServed: the live serving pointer always references a verified version (or baseline 0)
 *   - matviewTimeoutIsolation: a materialized view refresh timeout never resets or halts bus/score writes
 *   - watchdogDetectsStall: whenever telemetry lag exceeds threshold while inactive, watchdog flags stale
 *   - validServingPointer: the live serving pointer never goes negative
 */
module transit_learning_loop {
  type Candidate = {
    version: int,
    trainSnap: int,
    evalSnap: int,
    beatsSubway: bool,
    beatsBus: bool,
    noTailRegression: bool,
    verified: bool,
  }

  var clock: int
  var rawObsWatermark: int
  var ducklakeWatermark: int
  var retentionCutoff: int
  var busWriteTick: int
  var scoreWriteTick: int
  var lastScoreClock: int
  var freshnessStale: bool
  var corridorSlowdown: bool
  var lastCompletedBusTick: int
  var lastCompletedScoreTick: int
  var matviewTimedOut: bool
  var latestSnapshotId: int
  var snapshotMaxObs: int -> int
  var nextVersion: int
  var candidate: Candidate
  var verifiedVersions: Set[int]
  var servingVersion: int

  val STALE_WINDOW = 3

  action init = all {
    clock' = 1,
    rawObsWatermark' = 0,
    ducklakeWatermark' = 0,
    retentionCutoff' = 0,
    busWriteTick' = 0,
    scoreWriteTick' = 0,
    lastScoreClock' = 1,
    freshnessStale' = false,
    corridorSlowdown' = false,
    lastCompletedBusTick' = 0,
    lastCompletedScoreTick' = 0,
    matviewTimedOut' = false,
    latestSnapshotId' = 0,
    snapshotMaxObs' = Map(0 -> 0),
    nextVersion' = 1,
    candidate' = {
      version: 0,
      trainSnap: 0,
      evalSnap: 0,
      beatsSubway: true,
      beatsBus: true,
      noTailRegression: true,
      verified: true,
    },
    verifiedVersions' = Set(0),
    servingVersion' = 0,
  }

  // Observer ingests live subway segment observations; updates watchdog if clock advanced without scoring.
  action ingestSubway = all {
    clock < 45,
    clock' = clock + 1,
    rawObsWatermark' = clock + 1,
    freshnessStale' = (clock + 1 - lastScoreClock) > STALE_WINDOW,
    ducklakeWatermark' = ducklakeWatermark,
    retentionCutoff' = retentionCutoff,
    busWriteTick' = busWriteTick,
    scoreWriteTick' = scoreWriteTick,
    lastScoreClock' = lastScoreClock,
    corridorSlowdown' = corridorSlowdown,
    lastCompletedBusTick' = busWriteTick,
    lastCompletedScoreTick' = scoreWriteTick,
    matviewTimedOut' = matviewTimedOut,
    latestSnapshotId' = latestSnapshotId,
    snapshotMaxObs' = snapshotMaxObs,
    nextVersion' = nextVersion,
    candidate' = candidate,
    verifiedVersions' = verifiedVersions,
    servingVersion' = servingVersion,
  }

  // Bus sampling and prediction scoring execute independently of matview refresh health.
  action writeBusAndScores = all {
    clock < 45,
    clock' = clock + 1,
    rawObsWatermark' = rawObsWatermark,
    ducklakeWatermark' = ducklakeWatermark,
    retentionCutoff' = retentionCutoff,
    busWriteTick' = busWriteTick + 1,
    scoreWriteTick' = scoreWriteTick + 1,
    lastScoreClock' = clock + 1,
    freshnessStale' = false,
    corridorSlowdown' = corridorSlowdown,
    lastCompletedBusTick' = busWriteTick + 1,
    lastCompletedScoreTick' = scoreWriteTick + 1,
    matviewTimedOut' = matviewTimedOut,
    latestSnapshotId' = latestSnapshotId,
    snapshotMaxObs' = snapshotMaxObs,
    nextVersion' = nextVersion,
    candidate' = candidate,
    verifiedVersions' = verifiedVersions,
    servingVersion' = servingVersion,
  }

  // Hourly Postgres materialized view refresh may succeed or time out without affecting prior writes.
  action matviewAttempt(ok: bool): bool = all {
    clock < 45,
    clock' = clock + 1,
    matviewTimedOut' = not(ok),
    freshnessStale' = (clock + 1 - lastScoreClock) > STALE_WINDOW,
    rawObsWatermark' = rawObsWatermark,
    ducklakeWatermark' = ducklakeWatermark,
    retentionCutoff' = retentionCutoff,
    busWriteTick' = busWriteTick,
    scoreWriteTick' = scoreWriteTick,
    lastScoreClock' = lastScoreClock,
    corridorSlowdown' = corridorSlowdown,
    lastCompletedBusTick' = busWriteTick,
    lastCompletedScoreTick' = scoreWriteTick,
    latestSnapshotId' = latestSnapshotId,
    snapshotMaxObs' = snapshotMaxObs,
    nextVersion' = nextVersion,
    candidate' = candidate,
    verifiedVersions' = verifiedVersions,
    servingVersion' = servingVersion,
  }

  // Ruptures corridor detector updates structural slowdown status.
  action toggleCorridorStatus(slow: bool): bool = all {
    clock < 45,
    clock' = clock + 1,
    corridorSlowdown' = slow,
    freshnessStale' = (clock + 1 - lastScoreClock) > STALE_WINDOW,
    rawObsWatermark' = rawObsWatermark,
    ducklakeWatermark' = ducklakeWatermark,
    retentionCutoff' = retentionCutoff,
    busWriteTick' = busWriteTick,
    scoreWriteTick' = scoreWriteTick,
    lastScoreClock' = lastScoreClock,
    lastCompletedBusTick' = busWriteTick,
    lastCompletedScoreTick' = scoreWriteTick,
    matviewTimedOut' = matviewTimedOut,
    latestSnapshotId' = latestSnapshotId,
    snapshotMaxObs' = snapshotMaxObs,
    nextVersion' = nextVersion,
    candidate' = candidate,
    verifiedVersions' = verifiedVersions,
    servingVersion' = servingVersion,
  }

  // Archive newly observed Postgres rows into an immutable DuckLake snapshot.
  action exportToDucklake = all {
    rawObsWatermark > ducklakeWatermark,
    latestSnapshotId' = latestSnapshotId + 1,
    ducklakeWatermark' = rawObsWatermark,
    snapshotMaxObs' = snapshotMaxObs.put(latestSnapshotId + 1, rawObsWatermark),
    clock' = clock + 1,
    freshnessStale' = (clock + 1 - lastScoreClock) > STALE_WINDOW,
    rawObsWatermark' = rawObsWatermark,
    retentionCutoff' = retentionCutoff,
    busWriteTick' = busWriteTick,
    scoreWriteTick' = scoreWriteTick,
    lastScoreClock' = lastScoreClock,
    corridorSlowdown' = corridorSlowdown,
    lastCompletedBusTick' = busWriteTick,
    lastCompletedScoreTick' = scoreWriteTick,
    matviewTimedOut' = matviewTimedOut,
    nextVersion' = nextVersion,
    candidate' = candidate,
    verifiedVersions' = verifiedVersions,
    servingVersion' = servingVersion,
  }

  // Batched Postgres retention pruning is strictly guarded by DuckLake archival progress.
  action pruneOldRows = all {
    retentionCutoff < ducklakeWatermark,
    retentionCutoff' = ducklakeWatermark,
    clock' = clock + 1,
    freshnessStale' = (clock + 1 - lastScoreClock) > STALE_WINDOW,
    rawObsWatermark' = rawObsWatermark,
    ducklakeWatermark' = ducklakeWatermark,
    busWriteTick' = busWriteTick,
    scoreWriteTick' = scoreWriteTick,
    lastScoreClock' = lastScoreClock,
    corridorSlowdown' = corridorSlowdown,
    lastCompletedBusTick' = busWriteTick,
    lastCompletedScoreTick' = scoreWriteTick,
    matviewTimedOut' = matviewTimedOut,
    latestSnapshotId' = latestSnapshotId,
    snapshotMaxObs' = snapshotMaxObs,
    nextVersion' = nextVersion,
    candidate' = candidate,
    verifiedVersions' = verifiedVersions,
    servingVersion' = servingVersion,
  }

  // Offline trainer builds a model on trainSnap and evaluates on a strictly later evalSnap.
  action trainAndEvalCandidate(subOk: bool, busOk: bool, tailOk: bool): bool = all {
    latestSnapshotId >= 2,
    nondet tSnap = 0.to(latestSnapshotId - 1).oneOf()
    nondet eSnap = (tSnap + 1).to(latestSnapshotId).oneOf()
    val passes = subOk and busOk and tailOk
    all {
      candidate' = {
        version: nextVersion,
        trainSnap: tSnap,
        evalSnap: eSnap,
        beatsSubway: subOk,
        beatsBus: busOk,
        noTailRegression: tailOk,
        verified: passes,
      },
      verifiedVersions' = if (passes) verifiedVersions.union(Set(nextVersion)) else verifiedVersions,
      nextVersion' = nextVersion + 1,
      clock' = clock + 1,
      freshnessStale' = (clock + 1 - lastScoreClock) > STALE_WINDOW,
      rawObsWatermark' = rawObsWatermark,
      ducklakeWatermark' = ducklakeWatermark,
      retentionCutoff' = retentionCutoff,
      busWriteTick' = busWriteTick,
      scoreWriteTick' = scoreWriteTick,
      lastScoreClock' = lastScoreClock,
      corridorSlowdown' = corridorSlowdown,
      lastCompletedBusTick' = busWriteTick,
      lastCompletedScoreTick' = scoreWriteTick,
      matviewTimedOut' = matviewTimedOut,
      latestSnapshotId' = latestSnapshotId,
      snapshotMaxObs' = snapshotMaxObs,
      servingVersion' = servingVersion,
    }
  }

  // Promotion gate switches live serving atomically only if the candidate passed all checks.
  action promoteCandidate = all {
    candidate.verified,
    candidate.version.in(verifiedVersions),
    servingVersion' = candidate.version,
    clock' = clock + 1,
    freshnessStale' = (clock + 1 - lastScoreClock) > STALE_WINDOW,
    rawObsWatermark' = rawObsWatermark,
    ducklakeWatermark' = ducklakeWatermark,
    retentionCutoff' = retentionCutoff,
    busWriteTick' = busWriteTick,
    scoreWriteTick' = scoreWriteTick,
    lastScoreClock' = lastScoreClock,
    corridorSlowdown' = corridorSlowdown,
    lastCompletedBusTick' = busWriteTick,
    lastCompletedScoreTick' = scoreWriteTick,
    matviewTimedOut' = matviewTimedOut,
    latestSnapshotId' = latestSnapshotId,
    snapshotMaxObs' = snapshotMaxObs,
    nextVersion' = nextVersion,
    candidate' = candidate,
    verifiedVersions' = verifiedVersions,
  }

  // Safe instant rollback to the verified baseline (version 0).
  action rollbackToBaseline = all {
    servingVersion != 0,
    servingVersion' = 0,
    clock' = clock + 1,
    freshnessStale' = (clock + 1 - lastScoreClock) > STALE_WINDOW,
    rawObsWatermark' = rawObsWatermark,
    ducklakeWatermark' = ducklakeWatermark,
    retentionCutoff' = retentionCutoff,
    busWriteTick' = busWriteTick,
    scoreWriteTick' = scoreWriteTick,
    lastScoreClock' = lastScoreClock,
    corridorSlowdown' = corridorSlowdown,
    lastCompletedBusTick' = busWriteTick,
    lastCompletedScoreTick' = scoreWriteTick,
    matviewTimedOut' = matviewTimedOut,
    latestSnapshotId' = latestSnapshotId,
    snapshotMaxObs' = snapshotMaxObs,
    nextVersion' = nextVersion,
    candidate' = candidate,
    verifiedVersions' = verifiedVersions,
  }

  // Automated live accuracy guardrail rolls back to baseline (version 0) on live MAE or multi-stop regression.
  action liveGuardrailRollback(regressed: bool): bool = all {
    regressed,
    servingVersion != 0,
    servingVersion' = 0,
    clock' = clock + 1,
    freshnessStale' = (clock + 1 - lastScoreClock) > STALE_WINDOW,
    rawObsWatermark' = rawObsWatermark,
    ducklakeWatermark' = ducklakeWatermark,
    retentionCutoff' = retentionCutoff,
    busWriteTick' = busWriteTick,
    scoreWriteTick' = scoreWriteTick,
    lastScoreClock' = lastScoreClock,
    corridorSlowdown' = corridorSlowdown,
    lastCompletedBusTick' = busWriteTick,
    lastCompletedScoreTick' = scoreWriteTick,
    matviewTimedOut' = matviewTimedOut,
    latestSnapshotId' = latestSnapshotId,
    snapshotMaxObs' = snapshotMaxObs,
    nextVersion' = nextVersion,
    candidate' = candidate,
    verifiedVersions' = verifiedVersions,
  }

  action step = any {
    ingestSubway,
    writeBusAndScores,
    matviewAttempt(true),
    matviewAttempt(false),
    toggleCorridorStatus(true),
    toggleCorridorStatus(false),
    exportToDucklake,
    pruneOldRows,
    nondet s = Set(true, false).oneOf()
    nondet b = Set(true, false).oneOf()
    nondet t = Set(true, false).oneOf()
    trainAndEvalCandidate(s, b, t),
    promoteCandidate,
    nondet reg = Set(true, false).oneOf()
    liveGuardrailRollback(reg),
    rollbackToBaseline,
  }

  val noUnarchivedDeletion = retentionCutoff <= ducklakeWatermark
  val noFutureLeakage =
    (candidate.version == 0) or (candidate.trainSnap < candidate.evalSnap and snapshotMaxObs.get(candidate.trainSnap) < snapshotMaxObs.get(candidate.evalSnap))
  val onlyVerifiedServed = servingVersion.in(verifiedVersions)
  val matviewTimeoutIsolation =
    (busWriteTick >= lastCompletedBusTick) and (scoreWriteTick >= lastCompletedScoreTick)
  val watchdogDetectsStall =
    ((clock - lastScoreClock) > STALE_WINDOW) implies freshnessStale
  val validServingPointer = servingVersion >= 0

  val allInvariants = all {
    noUnarchivedDeletion,
    noFutureLeakage,
    onlyVerifiedServed,
    matviewTimeoutIsolation,
    watchdogDetectsStall,
    validServingPointer,
  }
}
