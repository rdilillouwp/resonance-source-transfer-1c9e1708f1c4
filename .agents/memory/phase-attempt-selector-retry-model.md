---
name: Phase-attempt selector vs. actual retry model
description: Why selectCanonicalPhaseResult's supersession cases are latent, and the two real defects in the 2447 selector work
---

The provider retry loop (`executeWithRetry`) runs ENTIRELY inside one `executePhase` call in phase-executor.ts, under a single minted `phaseAttemptId`+`executionRunId`. So one `executePhase` invocation = one attempt = one `phase_passed` row.

**Consequence:** multiple `phase_passed` rows for the same phaseId only arise from (a) cache-hit row + live row, or (b) session re-run/resume — in BOTH cases the two rows have different `executionRunId`s, so `selectCanonicalPhaseResult` resolves them via **Case 6 (cross-run → newest run wins)**, which is the correct dedup. The supersession cases (2/3/5, driven by `supersedesAttemptId`) are **latent infrastructure**: production never writes per-attempt lineage rows because retries don't emit separate rows. They only activate if a future task changes the retry model to write per-attempt `phase_passed` rows with explicit `supersedesAttemptId`.

**Why:** threading `supersedesAttemptId`/real `attemptOrdinal` from the retry path would require a session-execution-loop rewrite for scenarios that don't exist in the current architecture — speculative, and against the no-opportunistic-change rule.

**Two real defect classes (both in phase-artifact-validity.ts):**
1. Moving per-phaseId dedup INTO `collectPhasePassedCandidates` broke `selectLatestEligiblePhaseCandidate` (walks backward expecting chronological order + can fall back to an older-eligible attempt when newest is ineligible). Fix: split out pure `extractPhasePassedCandidates` (non-deduped, chronological) — selectLatest uses it; collect layers dedup on top and re-sorts canonical by createdAt. Additionally, the selector has an eligibility prefilter: in a MIXED eligible/ineligible group the ineligible competitors are dropped first (`ineligible_competing_candidate`), so a newer ineligible run can never displace an older eligible one; all-eligible/all-ineligible groups keep full lineage resolution.
2. Case 6 (the production-active cross-run path) emitted NO `emitAudit` event — zero observability. Fix: emit `phase_candidate_newest_run_selected` (payload: candidate IDs/run IDs/createdAts/eligibility, selected IDs, selectionReason `newest_eligible_execution_run`, selectorVersion) whenever a group had cross-run competition or dropped an ineligible competitor. The earlier `phase_attempt_cross_run_rejected` event was replaced by this.

**How to apply:** if a reviewer flags "supersession cases are dead in prod," the answer is: correct, by architecture — retries are internal to executePhase. Don't refactor the execution loop to force them live unless the task explicitly changes the retry-row model.
