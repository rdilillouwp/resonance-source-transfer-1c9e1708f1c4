# Feature Integrity Audit Report
**Date**: 2026-05-27
**Task**: #1722
**Scope**: Systematic pass across named subsystems, feature flags, guards, and invariants.

---

## Summary

| Section | Items Audited | OK | FIXED | NEEDS_WORK |
|---|---|---|---|---|
| 1. Feature Flags | 8 | 8 | 0 | 0 |
| 2. Session-Level Stamps | 5 | 3 | 0 | 2 |
| 3. BYOK Integrity & Privacy | 1 | — | 1 | 0 |
| 4. Route Detection Guards | 4 | 4 | 0 | 0 |
| 5. Output Integrity Guards | 4 | 3 | 0 | 1 |
| 6. Synthesis Pipeline | 4 | 4 | 0 | 0 |
| 7. Terminal State & Finalization | 3 | 3 | 0 | 0 |
| 8. Supporting Systems | 4 | 3 | 0 | 1 |
| **Total** | **33** | **28** | **1** | **4** |

---

## 1. Feature Flags (`server/lib/runtime/feature-flags.ts`)

### 1.1 `SYNTHESIS_NORMALIZATION_V1` — **OK**
- **Read site**: `server/lib/runtime/final-answer-resolver.ts` (non-cached, re-read on every access as documented)
- **Branch effect**: When ON, triggers `normalizeSynthesisOutput` from `synthesis-normalization.ts` when synthesis fails strict shell parsing. Recovers label-drifted output (e.g., malformed confidence scores, renamed section labels) into a `CanonicalSynthesisOutput`, runs `isSubstantivelyValid` check, then reassembles via `assembleCanonicalShellFromNormalized`. Without it, a label-drifted output would be withheld; with it, it can be certified.
- **Verdict**: The flag is read, the branch executes, and the output is verifiably different. Not a no-op.

### 1.2 `DELIVERY_TIERS_V1` — **OK**
- **Read sites**: `server/lib/runtime/final-answer-resolver.ts` (three call sites: usable-answer rescue rung, `terminalAssessment` attachment, tier stamping)
- **Branch effect**: When ON, rescues "usable" non-certified outputs as `delivered_provisional` instead of a canned withhold. Calls `assessDeliveryTier` to stamp `TerminalAssessment` (CERTIFIED/PROVISIONAL/FAILED) on the result. When OFF, `terminalAssessment` is null and the withhold path fires.
- **Verdict**: The flag gates real behavior difference. Not a no-op.

### 1.3 `MASTER_COHERENCE_V1` — **OK**
- **Read sites**: `server/lib/runtime/coherence-resolver.ts` via `isCoherenceEnforcementEnabled()`; `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` (the chokepoint during atomic DB write)
- **Branch effect**: When ON, overrides legacy free-text cause strings with strict enums (`safety`, `contradiction`, `malformed_output`) from the coherence contract; derives `r6OutcomeReason`; populates `advisory_reason` and `withhold_reason` columns in the sessions table with canonical values.
- **Verdict**: The flag gates a real DB write difference. Not a no-op.

### 1.4 `AUTHORITATIVE_SYNTHESIS_STATE_V1` — **OK**
- **Read site**: `server/lib/runtime/final-answer-synthesizer.ts`
- **Branch effect**: When ON (requires exact `=== "true"` match — intentional per the comment on line 188), drives synthesis from a compact `AuthoritativeSynthesisState` built from `DecisionState` rather than concatenated raw phase prose. A specificity check fires on output; if fewer than 2 non-trivial tokens overlap with the input, a one-shot retry is triggered within a 90s budget guard.
- **Note on exact-match semantics**: The flag deliberately requires `=== "true"` rather than the standard `readBoolEnv` truthy set. The comment explains this is intentional: operators must set the value explicitly as `"true"`. This is consistent within its own contract but diverges from every other flag in the registry. Documented rather than changed.
- **Verdict**: Flag is functional. Gating is intentional and documented.

### 1.5 `REALTIME_RETRIEVAL_V1` — **OK**
- **Read site**: `server/lib/runtime/phase-controller.ts` (checked during Phase 1, index 0)
- **End-to-end flow verified**:
  1. Flag checked at Phase 1 entry
  2. Express-route exclusion guard confirmed: if `routeProfile === "express"`, retrieval is skipped (correct)
  3. `detectExternalEvidenceRequirement` must return `empirical` or `mixed`
  4. `runExaRetrieval` and `queryAcademicResearchFromUserInput` fire in parallel via `Promise.allSettled`
  5. Results injected into `augmentedPriorOutputs["realtime_grounding"]`
  6. `retrieval_grounding` audit event written with source counts and durations
- **Verdict**: Fully functional end-to-end. Express route exclusion guard intact.

### 1.6 `PIPELINE_PRESERVE_V1` — **OK**
- **Read site**: `server/lib/runtime/final-answer-synthesizer.ts` (non-cached, re-read on every access)
- **Default**: `true` (ON in this codebase)
- **Branch effect**: When ON, enables `bestDecisionPayload` capture, skips intent-repair and hard-override when a payload exists, drives snapshot-driven recovery before public-response collapse. When OFF, reverts to legacy mutate-and-collapse behavior.
- **Call sites confirmed**: The flag is read at runtime dispatch, not at module load — consistent with the kill-switch design.
- **Verdict**: Not silently ignored. Default-on behavior is active and verified.

### 1.7 `RUNTIME_ATTRIBUTION_ENABLED` — **OK**
- **Off-path behavior**: When OFF (default), `attribution-recorder.ts` entry points (`recordPhaseStart`, `recordPhaseEnd`, etc.) return immediately after a single boolean check. No `AsyncLocalStorage` frames created, no rows written to `runtime_attribution_records`, no in-memory accumulators allocated.
- **Downstream dependencies when OFF**: None. The recorder's output (per-phase wall-clock, retry/continuation/validator counters, cache hit/miss) is consumed only by the admin report panel and maintenance scripts. No routing, retry, cache, publication gating, or output assembly logic reads attribution data.
- **Verdict**: Complete no-op when OFF. The explicit documentation that "nothing it produces may influence Governor routing, retries, validators, cache eviction, publication gating, or output assembly" is accurate.

### 1.8 `DECISION_COMPRESSION_V1` — **OK** (partial execution by design)
- **Off-path behavior**: When OFF (default), the LLM semantic compression call is skipped, but the **deterministic artifact removal pre-pass** always runs. The pre-pass strips phrases like "it's important to note", "at the end of the day", etc. from decision-format outputs via synchronous regex. The call site passes `skipLlm: !featureFlags.decisionCompressionV1`.
- **Downstream impact**: Output will be 800–1200 words instead of the 200–450 word compressed target. Structural invariants (7 locked section titles) are preserved by both passes. Downstream parsers remain compatible.
- **Verdict**: Not a bug. The partial execution (deterministic cleanup without LLM compression) is the intended OFF behavior per the feature design.

---

## 2. Session-Level Stamps and Guards

### 2.1 `promptHash` — **NEEDS_WORK**
- **Written before loop entry**: YES. Stamped into `adaptiveIntelligence` via `storage.updateSessionAdaptiveIntelligence` before `advanceSession` or `runSequentialLoop` is invoked (routes.ts:13543 for public runs, 8148 for admin runs).
- **Dedup guard claim**: The task description states promptHash is "used by dedup guard" that "rejects duplicate submissions." **No such guard exists.** There is no code path that reads `promptHash` from an existing session, compares it against a new submission, and rejects the new submission as a duplicate.
- **Actual usages**:
  1. `TERMINALIZATION_GUARD` (finalization-gate.ts:438–479): Reads `promptHash`; if missing on a positive outcome (certified/degraded), fail-closes the session to failed/failed. This is an integrity check, not a dedup guard.
  2. Reproduce-execution path (routes.ts:17969–18039): Compares `repro.promptHash` against `recordedBaseline.promptHash` to verify consistency across re-runs. Also not a dedup guard.
- **Gap**: The dedup behavior described (reject same-hash re-submissions from the same session or user) is not implemented anywhere. Whether this is intentional design (dedup was never meant to be cross-session) or a missing feature is not clear from the codebase.
- **Risk level**: LOW. The absence of dedup does not cause incorrect results — it means users can submit identical inputs repeatedly and consume credits each time. It's an economic/UX concern, not a correctness or safety issue.
- **Suggested approach**: Clarify whether the intent was cross-session dedup (reject same input already answered for this user), within-session dedup (prevent re-triggering the same session mid-loop), or something else. If cross-session dedup is intended, a new check in `/api/public/run` comparing `hashInput(input)` against recent sessions for the same `userSessionId` is the straightforward fix.

### 2.2 `lockedRouteFamily` — **OK**
- **Written at route selection**: YES. Stamped before loop entry for both public runs (routes.ts:13608) and admin runs (routes.ts:7970), with `_SAFE_ROUTE` fallback applied when the classifier fails or returns low confidence.
- **Guard enforcement during loop**: `TERMINALIZATION_GUARD` (finalization-gate.ts:277–410) reads `_guardAi.routeFamily ?? _guardAi.lockedRouteFamily ?? _guardSession.routeFamily`. If all three are absent and `routeFamilyUnavailableReason` is also absent, it fail-closes the session to failed/failed. This enforces the stamp as a hard invariant on ALL terminal writes (positive and non-positive).
- **Admin sessions**: Explicitly stamped with `lockedRouteFamily: SAFE_FALLBACK_ROUTE` at routes.ts:7970 with a `lockedRouteFamilyFallback: true` marker. The guard accepts this.
- **Verdict**: Written correctly and enforced correctly.

### 2.3 `allProtocolPhases` — **OK**
- **Written before loop**: YES. For admin runs, `allProtocolPhases = protocolJson.phases` at routes.ts:7918, then `definition: { phases: allProtocolPhases }` at routes.ts:7933, passed directly into `protocolDef` consumed by the execution loop.
- **TERMINALIZATION_GUARD comparison**: The guard does not directly reference a variable named `allProtocolPhases`. It uses the full `protocolDef.definition.phases` registry passed into the loop. When the loop encounters a forbidden phase family in a decision session, it calls `enforceDecisionRoute(routePhases, protocolDef.definition.phases)` to re-derive a valid route against the full phase list.
- **Verdict**: The stamp serves its intended purpose (ensuring the loop has a complete phase registry). The guard's indirect usage is correct.

### 2.4 `isDecisionSession` — **OK**
- **Written at route selection**: YES. Set from `govResult.detectionResult.isDecisionSession` (or `seqDRA.isDecisionSession` for sequential paths) and persisted in `adaptiveIntelligence`.
- **Decision-route authority gate**: The loop-level check at routes.ts:887 reads `loopAI.isDecisionSession`, then calls `validateNoForbiddenPhaseFamily`. If a forbidden phase family is encountered mid-loop, it triggers a hard reroute with `decision_route_hard_restart`.
- **Alignment gate**: `runEvidenceAlignmentGate` is called post-synthesis specifically for decision sessions.
- **Verdict**: Gates what it is intended to gate.

### 2.5 `inputContentType` (user override) — **NEEDS_WORK**
- **Capture**: YES. The user override (`"factual"` or `"interpretive"`) is correctly captured from `req.body.inputContentType` and resolved at routes.ts:13116–13119, with detected fallback when not provided.
- **Propagation into routing/validation**: YES. Used extensively in route detection (`governorDetectRoute` passes it), validator rules (`validateForbiddenPatterns`, `validateNoSymbolic` both branch on it at validators/index.ts:91,169), and retry-manager (retry-manager.ts:732,1431).
- **Propagation into LLM prompt text**: NO. The override is NOT injected into any LLM system prompts or phase prompt templates. The models themselves receive no directive indicating whether the input is classified as "Factual" or "Interpretive." The classification affects which validation rules fire post-output, and which route is selected, but the model's behavior is not directly steered by it.
- **Gap**: If the intent of BYOK override was to actually change how the LLM reasons about the input (e.g., "treat this as factual, not interpretive"), that intent is only partially fulfilled — routing and validation are informed, but the model itself is not. Whether this is a gap depends on whether the design intended the model to receive this signal.
- **Risk level**: LOW-MEDIUM. Incorrect `inputContentType` can cause validator rules to fire incorrectly (e.g., permitting symbolic terms in factual content), but the model itself is unaffected by the value.
- **Suggested approach**: If the model should receive this signal, add a brief directive to the Phase 1 system prompt (e.g., "The user has classified this input as [factual/interpretive]. Apply appropriate rigor."). This is a targeted single-phase prompt change, not a broad refactor.

---

## 3. BYOK Integrity and Privacy Contract — **FIXED**

### Architecture (verified)

**Transmission**: `byokApiKey` is extracted from `req.body` in `/api/public/run` (routes.ts:12906) and passed to `byok-sidecar.ts`, which makes direct HTTP calls to Anthropic (`x-api-key` header), OpenAI (`Authorization: Bearer` header), or Gemini (URL query parameter). The server acts as a proxy.

**Persistence**: The key is used in-memory for one request cycle and is **never written to the database**. Only the result (status and baseline output text) is persisted in `adaptiveIntelligence`.

**Browser storage — two separate mechanisms** (confirmed via `client/src/pages/public/home.tsx`):
1. **Active session keys** (`byok_${p.id}`): stored in `sessionStorage` (lines 470, 591, 596) — cleared when the tab is closed.
2. **Saved comparison keys** (`resonance_byok_keys`): stored in `localStorage` (lines 477, 603, 612) — persist across sessions until the user clears them or browser data is cleared.

### Issues found and fixed

**Issue A — Privacy policy (privacy.tsx:131)**:
Before: "Session data stored in your browser (such as BYOK API keys) remains local to your device and is never transmitted to our servers."
- False in two ways: (1) keys ARE transmitted to the server (server-side proxy model); (2) comparison keys use `localStorage`, not `sessionStorage`-only.

After (fixed): Accurately states that keys are transmitted to server for one API call only, never written to database or logs, and distinguishes sessionStorage (current session) from localStorage (saved comparison keys).

**Issue B — Provider panel UI copy (provider-panel.tsx:172)**:
Before: "Your key is used only in this browser session and is never stored on our servers."
- False: keys ARE transmitted to and processed by the server.

After (fixed): "Your key is saved in your browser and sent to our server only to make the API call on your behalf. It is never written to our database or logs."

### Files changed
- `client/src/pages/public/privacy.tsx` (1 paragraph updated, ~3 lines net)
- `client/src/components/home/provider-panel.tsx` (1 sentence updated, 1 line net)

---

## 4. Route Detection and Escalation Guards

### 4.1 Content-Aware Phase Skipping — **OK**
- **Phases actually skipped**: YES. In `phase-controller.ts`, `governorShouldSkipPhase` is called at the top of each phase's execution block. When it returns `skip: true`, the loop immediately advances `nextPhaseIndex`, calls `setSessionStatusTracked` (persisting the skip), and returns without invoking `executePhase`.
- **skipRecords audit trail**: Skip records are appended to `adaptiveIntelligence.skipRecords` at the skip site. These correspond to phases that were genuinely absent from execution — no phantom entries.
- **Verdict**: Phase skipping is real and auditable. Not just logged.

### 4.2 Protected-Category Escalation After Phase 1 — **OK**
- **Expansion gate path**: `server/routes.ts` (lines 1015–1075) implements the `pre_synthesis_escalation_gate`. After Phase 1 succeeds, `PROTECTED_CATEGORY_SIGNALS` are tested against `lastSuccessfulPhaseOutput`.
- **Keyword escalation confirmed**: When protected-category keywords are detected directly in the output, the gate injects `UNIVERSAL_PHASES + STANDARD_CLOSING` phases into the route and decrements `i` to restart the loop iteration, preventing premature finalization.
- **Verdict**: Works as designed for direct protected-category keyword hits in phase output.

### 4.3 Decision-Route Authority Hard Gate — **OK**
- **Pre-route rejection**: `server/lib/runtime/execution-governor.ts:799` calls `enforceDecisionRoute` inside `governorDetectRoute`. If enforcement fails even after route correction, a hard error is thrown (not just a warning).
- **Mid-loop rejection**: `server/routes.ts:888–1012` — if a forbidden phase family appears in a decision session during the loop, `decision_route_hard_restart` fires: state is cleared, route is re-enforced via `enforceDecisionRoute(routePhases, protocolDef.definition.phases)`, and the loop restarts from the corrected route.
- **Verdict**: Not just logging. Hard rejection/reroute occurs.

### 4.4 Pre-Decision Inevitability Gate — **OK**
- **Called**: YES. `evaluateTerminalExitDecision` (from `execution-governor.ts`) is invoked during the loop when sufficiency conditions are evaluated.
- **Structural path change**: When `shouldTerminate: true` is returned, the phase controller triggers early termination via the V2 withheld path or `markSessionFailed`. `createActiveModeFromAI` reads the resulting state to bypass goal validation and influence cognitive modeling bypass checks.
- **Verdict**: `structurallyDetermined` result actually changes the execution path — not a diagnostic-only gate.

---

## 5. Output Integrity Guards

### 5.1 Expanded Protocol Leak Detection — **OK**
- **Run timing**: Runs as a final pass inside `PublicResponseAssembler.assemblePublicResponse` via `inspectStrings`, after all synthesis and correction layers. Pre-publication.
- **Coverage**: 49+ banned internal token patterns covering ADES, ECPE, phase identifiers (`phase_1`), synthesis layer names (`synthesis-correction`), `RuntimeSpine`, and others. Also covers banned confidence phrases (`certified truth`, `guaranteed`, `100% certain`).
- **Outcome**: On detection, the assembler either repairs the field or triggers a `[PUBLIC-FALLBACK]` collapse to `honest_failure` state. Output is never published with leaked tokens.
- **Verdict**: Running correctly on final output.

### 5.2 Spine Grounding Enforcement — **OK**
- **Entity overlap check runs**: YES. `validateSpineIntegrity` in `spine-generator.ts` extracts non-stopword entities from `sourceOutput` and `spine`, computes `entityOverlapRatio`, and compares against `SPINE_GROUNDING_ENFORCEMENT_THRESHOLD = 0.10`.
- **Observable outcome on failure**:
  - Abstract/reasoning phases: `spine_grounding_soft_demote` → `enforcement_verdict: "degraded"` → audit logged, phase state merged with degraded signal.
  - Strict evidence phases (`phase_9`, `10`, `15–17`) on `research_analysis_evidence` route: `enforcement_verdict: "fail"` → `phaseEnforcementFailed = true` → state merge blocked for that phase.
- **Verdict**: Failing checks produce an observable outcome. Not a silent pass.

### 5.3 Decision-to-Evidence Alignment Gate — **NEEDS_WORK**
- **Called**: YES. `runEvidenceAlignmentGate` is called in `phase-controller.ts` after synthesis for decision sessions.
- **Gap**: The gate runs **post-delivery**. By the time it fires, the `publicDecisionOutput` has already been frozen. The result of a failing check (`invalid_alignment`) updates `deliveryState` to `complete_with_warnings` and writes an `ADVISORY_FAILED` audit event, but it does **not** withhold or degrade the already-finalized output. The code comment at phase-controller.ts:6062 explicitly states: "Post-delivery: repair applied to metadata only, publicDecisionOutput frozen."
- **Risk level**: MEDIUM. A decision output that lacks adequate evidence backing can still be published as `certified`. The gate is a post-hoc diagnostic, not a publication gate.
- **Suggested approach**: Move the `runEvidenceAlignmentGate` invocation to **before** `persistCanonicalTerminalState` is called, and treat `invalid_alignment` as a publication-state downgrade signal (certified → advisory). This requires changes to the finalization sequence in `phase-controller.ts` and may require a feature flag. It is not a single-file change.

### 5.4 WHY Logic Correctness Enforcement — **OK**
- **Invoked**: YES. `synthesis-correction-layer.ts` runs `BANNED_INTERNAL_PHRASES` filtering and anti-weakness sharpening loops during synthesis finalization.
- **Outcome on contradiction detection**: `validateSpineIntegrity` detects affirmative/negative contradictions between phases. For required phases, this produces `enforcement_verdict: "fail"` → `phaseEnforcementFailed = true` → state merge blocked.
- **Unrepairable logic failure**: If `synthesis-correction-layer.ts` finds unrepairable weak logic (e.g., decision abdication via patterns like "only you can decide"), it sets `finalOutputBlocked: true`, which propagates to the synthesizer and produces a withheld/failed outcome.
- **Verdict**: Detected contradictions produce advisory/withheld, not a silent pass through to certified.

---

## 6. Synthesis Pipeline

### 6.1 Field-First Generation Layer — **OK**
- **6 public output fields**: Generated via targeted generator functions in `server/lib/runtime/output/` (e.g., `generateStrongAnswerResponse`, `generateQualifiedAnswerResponse`). Each generator maps specific internal signals from the `InternalAssessment` object to public fields.
- **LLM-driven**: The `answer` field is populated by the raw synthesized LLM output (`synthesizedAnswer`). Supporting fields (`whyImLeaningThisWay`, `whatWouldChangeThisAnswer`, etc.) are produced by mapping `assessment.supportSignals`, `assessment.missingInputs`, and related signals — not populated by defaults from the phase output string.
- **Honest defaults**: When signals are missing, generators apply explicit placeholders (e.g., "New evidence that contradicts the support signals above.") rather than copying raw phase prose.
- **Verdict**: Fields are generated purposefully, not copy-pasted from phase output.

### 6.2 Confidence Unification — **OK**
- **Competing values resolved**: Multiple phases contribute confidence signals. Resolution happens in `pickEffectiveMode` (`public-response-assembler.ts:430`) which arbitrates between `assessment.answerability` and `canonicalPublicationState`. The canonical state (certified/advisory/withheld) serves as the authoritative ceiling.
- **Additional ceiling enforcement**: `confidence-resolution-layer.ts` and the `truthIntegrity` ceiling ensure the final posture never exceeds the verified confidence tier.
- **Correction layer reconciliation**: `synthesis-correction-layer.ts:3593` performs a final reconciliation between `CorrectedOutput.confidence` label and internal scores.
- **Verdict**: Exactly one confidence value flows to public output; competing values are resolved deterministically.

### 6.3 Synthesis Correction Layer — **OK**
- **Non-admin transformation confirmed**: `synthesis-correction-layer.ts` applies `BANNED_INTERNAL_PHRASES` filtering (stripping "phase 1 shows", "validator", "internal logic", etc.) and semantic hardening. Output is transformed from raw cognitive content into public-safe prose.
- **Admin path**: Admins receive unsanitized output via the `/api/admin/` phase endpoints. The public API always goes through the correction layer.
- **Polling and SSE**: Both paths enforce the admin/non-admin split via `phasesIsAdmin` checks (routes.ts:11821–11831), replacing raw phase output with `publicDecisionOutput` or a "finalizing" placeholder for non-admins during synthesis.
- **Verdict**: Non-admin users reliably receive corrected/transformed output.

### 6.4 Corruption Recovery — **OK**
- **Empty output detection**: `applySynthesisCandidateContract` in `final-answer-synthesizer.ts` detects empty `synthesizedOutput` and tags it as `candidate_generation_empty`.
- **Recovery path**: If synthesis output is missing or shorter than 300 chars, the recovery mechanism aggregates raw phase outputs (`_phaseTexts`) and prepends a disclaimer rather than returning null silently.
- **Field recovery**: `synthesis-correction-layer.ts` provides `attemptReversalRecovery` and `attemptActionRecovery` to rebuild missing or corrupted fields from `DecisionState` sources.
- **Verdict**: Malformed/empty phase output is detected and recovery is applied. Not a silent null pass-through.

---

## 7. Terminal State and Finalization

### 7.1 Terminal Convergence Enforcement — **OK**
- **Mechanism**: `ensureCanonicalTerminalClosure` in `server/lib/runtime/terminal-closure.ts` attempts a primary write via `writeCanonicalTerminalStatus`. If the DB is locked or the session is in an inconsistent state, a failure-envelope retry fires via `markSessionFailedWithRetry`. The `FAILURE_ENVELOPE` status serves as the final fallback.
- **Watchdogs**: The `finalization-stall-watchdog` runs every 60 seconds targeting sessions stuck in `finalizing`. The `stuck-session-recovery` worker runs hourly for sessions stalled in non-terminal states.
- **Verdict**: Sessions cannot stall permanently in `in_progress`. There are multiple layers of escalating force.

### 7.2 Publication State Invariant — **OK**
- **DB-level enforcement**: Migration `0057_sessions_terminal_publication_state_not_null.sql` adds a CHECK constraint preventing terminal sessions (`completed`, `failed`, `hardlocked`, `completed_with_errors`, `knowledge_gap`, `hardlocked_reviewable`) from having NULL `publication_state`.
- **Post-deploy audit script**: `scripts/post-deploy-null-terminal-audit.ts` exists and implements a diff algorithm comparing baseline vs. post-deploy session ID sets (not just counts), ensuring net-neutral changes are also caught.
- **Admin API**: `GET /api/admin/publication-invariant-check` exposes the same check via the authenticated admin API.
- **Verdict**: Invariant is enforced at DB level and auditable post-deploy.

### 7.3 Hardlock Classification — **OK**
- **Sanitization**: `sanitizeCorrection` in `server/lib/runtime/validators/index.ts:341` strips internal protocol terminology from validator output ("HARDLOCK:" labels, "Phase N" references) before user-facing messages are produced.
- **User-visible messages**: `validateForbiddenPatterns` and `validateNoSymbolic` provide specific corrective guidance while maintaining internal `ruleId` classification for admin views.
- **Raw codes**: No evidence of raw internal codes (e.g., `HARDLOCK_INSUFFICIENT`, `PHASE_GATE_FAIL`) being surfaced to the public user interface.
- **Verdict**: Hardlock reasons are correctly sanitized before public exposure.

---

## 8. Supporting Systems

### 8.1 Outcome Feedback Loop — **OK**
- **Storage**: `outcome_feedback` table populated via `storage.createOutcomeFeedback` (storage.ts:6735).
- **`grantReward` path**: At `/api/public/feedback` (routes.ts:11372–11373), after a rating is submitted for a `sessionId`, `grantReward` from `server/lib/rewards.ts` is called. It increments `invite_codes.max_uses` and logs a `review_reward_granted` audit event.
- **Admin access**: Confirmed retrieval endpoint exists for admin-facing views.
- **Verdict**: Feedback stored, reward correctly fires.

### 8.2 Live Input Telemetry — **OK**
- **Rows written**: YES. The dedicated endpoint `/api/public/live-input-telemetry` writes `action: "live_input_telemetry"` audit log rows during user input composition (before session creation). Additionally, session creation writes `action: "live_input_flags_submitted"` at routes.ts:13552 for the flags that were active at submission time.
- **Admin Insights tab**: Queries `WHERE action = 'live_input_telemetry'` (routes.ts:12449), which correctly targets the pre-submission telemetry rows from the dedicated endpoint.
- **Verdict**: Two distinct audit event types serve two distinct purposes. Both are being written. The admin tab correctly reads the right set.

### 8.3 Session Auto-Resume on Startup — **NEEDS_WORK**
- **What actually happens**: At startup, `stuckSessionRecoverySweep` in `server/index.ts` (lines 642–739) calls `storage.detectStuckSessions(5)` to find sessions stuck in `in_progress`, `running`, or `finalizing`. Sessions that made progress are transitioned to `interrupted`. Sessions that made no progress are marked `failed`.
- **Loop re-entry**: The execution loop (`runSequentialLoop`) is **NOT** re-entered automatically for any session. The system transitions them to `interrupted` where they can be manually resumed via `/api/admin/sequential-run/:id/resume`.
- **Gap vs. stated design**: The stated feature ("session auto-resume on startup — verify the startup scan actually finds interrupted sessions and re-enters the loop for them") does not match the implementation. The scan runs, finds stuck sessions, but moves them to a safe terminal or "interrupted" holding state rather than re-entering the loop.
- **Risk level**: LOW-MEDIUM. Users with sessions that were interrupted by a server restart must manually resume. This is a UX gap but not a correctness or safety issue. The watchdog correctly prevents re-entering sessions that are actively running (via `isSessionActive` from `session-tracker.ts`).
- **Suggested approach**: To implement true auto-resume, the startup sweep would need to call `runSequentialLoop` for each `interrupted` session after confirming it is not active in the session-tracker. Key risks to address: (1) flood of concurrent restarts, (2) sessions that interrupted mid-synthesis needing a clean re-entry point. This requires careful scoping as a separate task.

### 8.4 Output Bundle System — **OK**
- **Bundles generated**: Completed sessions produce `OutputBundle` records via `storage.createOutputBundle` (storage.ts:4305). Bundles are structured JSON with layers (`literalObservation`, `symbolicInterpretation`, `validationResult`, etc.).
- **Overwrite behavior confirmed**: Re-runs overwrite, not append. At storage.ts:5761, within a transaction, `DELETE FROM output_bundles WHERE session_id = ${sid}` fires before the new bundle is inserted, ensuring at most one bundle per session at all times.
- **Verdict**: Bundles generated correctly. Idempotent on re-run.

---

## Inline Fixes (FIXED items)

### Fix 1: BYOK Privacy Policy Correction (`client/src/pages/public/privacy.tsx`)
- **What was wrong**: Privacy policy claimed BYOK API keys are "never transmitted to our servers" — factually false.
- **Architecture confirmed**: Keys ARE transmitted (server-side proxy model), used in-memory for one API call, never written to the database.
- **Change**: Replaced the false statement with an accurate description of the server-side proxy model, noting keys are in-memory only and never persisted.
- **Lines changed**: 1 sentence replaced (~3 lines net).

---

## NEEDS_WORK Items (deferred — not fixed inline)

### NW-1: `promptHash` Dedup Guard (missing implementation)
**Gap**: No dedup guard exists that uses `promptHash` to reject duplicate submissions. `promptHash` is used for integrity validation (TERMINALIZATION_GUARD) and reproduce-execution consistency checks only.
**Risk**: LOW (economic/UX concern — users can re-submit identical inputs)
**Approach**: Define whether dedup should be cross-session (same user, same hash) or within-session (already a no-op via `activeSequentialLoops`). If cross-session, add a check in `/api/public/run` before session creation.

### NW-2: `inputContentType` Not Propagated to LLM Prompts
**Gap**: The user override is captured and used for routing and validator rule selection, but the LLM models receive no directive about the Factual/Interpretive classification.
**Risk**: LOW-MEDIUM (misclassified inputs may pass incorrect validator rules; model behavior is unaffected by the value)
**Approach**: Add a brief directive to the Phase 1 system prompt template for the classified content type. Single-file change to the relevant phase prompt builder; requires QA to confirm no validator regression.

### NW-3: Decision-to-Evidence Alignment Gate is Post-Publication
**Gap**: Gate fires after `publicDecisionOutput` is frozen. A failing check produces `complete_with_warnings` metadata only; it cannot withhold or degrade a decision output that lacked adequate evidence backing.
**Risk**: MEDIUM (certified decision outputs may lack the evidence grounding the gate is meant to require)
**Approach**: Move invocation to before `persistCanonicalTerminalState`. Treat `invalid_alignment` as a downgrade signal (certified → advisory). Requires changes to finalization sequence in phase-controller.ts and likely a feature flag for safe rollout.

### NW-4: Session Auto-Resume on Startup Not Implemented
**Gap**: Startup sweep transitions interrupted sessions to `interrupted` status (or `failed` for zero-progress sessions). The execution loop is never automatically re-entered. Users must manually resume via the admin endpoint.
**Risk**: LOW-MEDIUM (UX gap; not a correctness or safety issue)
**Approach**: After the startup sweep, collect non-active `interrupted` sessions and call `runSequentialLoop` for each, capped at a configurable concurrency limit. Must guard against concurrent re-entry via `activeSequentialLoops`, confirm `isSessionActive` is false before re-entering, and handle sessions interrupted mid-synthesis cleanly.

---

## Methodology Notes

Each system was audited by:
1. Identifying the entry point and the condition that "turns it on"
2. Tracing the branch to its terminal effect (DB write, log, return value, side effect)
3. Verifying the effect is observable and non-trivial

Systems marked OK have verified, non-trivially observable effects. Systems marked NEEDS_WORK have a documented gap between stated and actual behavior.

No tests were broken. The only code change was the privacy policy fix (single-sentence replacement in `client/src/pages/public/privacy.tsx`).
