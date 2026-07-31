---
name: benchmark-429-concurrency-synthesis-degradation
description: Root cause, failure chain, and three-fix map for the 429-under-concurrency → synthesis degradation → unwarranted runtime_failure chain. All three fixes applied and committed.
---

## Root Cause (FIXED — all three fixes applied)

`benchmark-official-part1` ran with 3+ concurrent controlled sessions sharing the Replit
managed OpenAI key, triggering cascading 429s → synthesis degraded → CPA saw zero
candidates + stale `synthesisStatus="succeeded"` stamp → `_synthTerminatedAbnormally=true`
→ Step 6 fires → `runtime_failure/failed`. Fix A+B+C resolved the full chain.

**Failure chain (7 steps — historical reference):**

1. Concurrent sessions hit managed-key 429 simultaneously.
2. `retry-manager.ts`: 60 s backoff floor; does NOT enter Anthropic failover gate.
3. Re-attempts fire inside the same 60 s window → second 429.
4. `applySynthesisCandidateContract` zeroes `synthesizedOutput`; stamps `synthesisFailureClass="candidate_generation_empty"`.
5. `phase-controller.ts` stamped `synthesisAttempted=true`, `synthesisStatus="succeeded"` (pre-Fix-B).
6. `synthResult.artifactGraph` null → `verifiedPhaseArtifactIds=[]` in CPA evidence (pre-Fix-C).
7. CPA Step 6: `_synthTerminatedAbnormally=true` → `runtime_failure/failed`.

## Fixes Applied

### Fix A (DONE) — Concurrency default 5 → 1
`scripts/benchmarks/competitive/collect-control-pairs.ts` line ~138.
Sequential by default; caller must pass `--concurrency N` or multi-code pool for parallel.

### Fix B (DONE) — synthesisStatus stamp "succeeded" → "completed"
`server/lib/runtime/phase-controller.ts` line ~5456.
CPA Step 6 guard is `synthesisStatus !== "completed"`. Old "succeeded" stamp
triggered false `_synthTerminatedAbnormally`. Now stamps "completed" → Step 6 skips.

**Also fixed downstream consumers** that only checked `"succeeded"`:
- `server/lib/runtime/finalization-gate.ts` `_guardSynthSucceeded`: now accepts both
  `"succeeded" || "completed"` (backward compat with legacy AI-blob data).
- `server/lib/benchmark/evidence-strength.ts` `primarySynthesisCompleted`: same.

### Fix C (DONE) — phaseOut_ stamp + CPA advisory recovery
Two-part implementation:
1. `server/lib/runtime/audit-logger.ts` (`logPhaseExecution`): fire-and-forget
   `storage.updateSessionAdaptiveIntelligence` stamps `phaseOut_{phaseId}` with body +
   safety metadata after every `phase_passed` event. Per-phase key avoids concurrent overwrite.
2. `server/lib/runtime/terminal-outcome/canonical-publication-decision.ts`
   (`buildTerminalDecisionEvidenceFromSession`): scans `phaseOut_*` keys, filters out
   canned/boilerplate/unsafe/short (<100 chars) entries, injects survivors as
   `source:"phase_output"` candidates → `verifiedPhaseArtifactIds`. CPA Step 4 then fires
   (bounded advisory) instead of Step 6 (runtime_failure).

**Sanitization** (DONE):
- `persistCanonicalPublicationDecision` now applies `cleanOutputTail` to `finalAnswer`
  before writing to storage. Normal synthesis already runs this in phase-controller; the
  CPA recovery path writes directly to `persistTerminalTruthAtomic` and must sanitize here.

**Advisory-only guarantee:**
- phaseOut_ candidates carry `semanticClass:"phase_output"` → CPA Step 2 always returns
  `"advisory"`, never `"certified"`.

## Regression Test Coverage

`tests/unit/runtime/benchmark-synthesis-degradation.test.ts` (15 tests across 8 scenarios):
- S1: verifiedPhaseArtifactIds → Step 4 bounded advisory (Fix C invariant)
- S2: boundedAnswerPossible=true → Step 4 bounded advisory
- S3a: synthesisStatus="failed" → Step 6 runtime_failure (expected)
- S3b: synthesisStatus="completed" → _synthTerminatedAbnormally=false (Fix B invariant)
- S4: providerAvailable=false → Step 6 runtime_failure
- S5: isGenuineKnowledgeGap requires non-empty missingCriticalInputs
- S6: legacy "succeeded" + no phaseOut_ candidates → Step 6 runtime_failure (legacy regression guard)
- S7/S8: CONCURRENCY formula invariants (Fix A)

## Invariants to Maintain

1. **phase-controller stamps `"completed"`, never `"succeeded"`.** Any new synthesis-result
   path must use `synthesisStatus: "completed"` for success and `"failed"` for failure.
2. **CPA never certifies phaseOut_ candidates.** `semanticClass:"phase_output"` is the guard.
3. **cleanOutputTail must run on all CPA recovery bodies** before `persistTerminalTruthAtomic`.
4. **Concurrency ≤ 1 by default.** Multi-invite-code pool auto-sets concurrency; explicit
   `--concurrency` overrides only when pool size = 1.
5. **phaseOut_ entries must be session-scoped.** The stamp is in the session's own AI blob —
   never cross-session. Canned-envelope and short-body filters prevent boilerplate delivery.
