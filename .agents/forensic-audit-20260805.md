# RESONANCE Full-Runtime Forensic Audit — 2026-08-05

**Scope:** Read-only forensic investigation of the 2026-08-05 production pilot run (sessions 2991–2993) and a whole-runtime cold sweep of all finalization, synthesis, output-gating, and watchdog subsystems.  
**Investigator:** Replit Agent (main agent, Build mode)  
**Commit on production:** `df97bcfd` (post-Repair A–D deploy)  
**Zero code changes** were made during this audit.

---

## Table of Contents

1. [Pilot Run Results Summary](#1-pilot-run-results-summary)  
2. [Area A — Session 2992 (fp-grief-01): Synthesis Suppression Chain](#2-area-a--session-2992-fp-grief-01-synthesis-suppression-chain)  
3. [Area B — Session 2993 (fp-rel-01): BUG-006 Race + Advisory Body Loss](#3-area-b--session-2993-fp-rel-01-bug-006-race--advisory-body-loss)  
4. [Area C — A3 Quality Gate Applied to Canned Withhold Body](#4-area-c--a3-quality-gate-applied-to-canned-withhold-body)  
5. [Area D — Evidence Grounding Floor (failedChecksConsequencesV1)](#5-area-d--evidence-grounding-floor-failedchecksconsequencesv1)  
6. [Area E — Finalization Claim & Watchdog Architecture](#6-area-e--finalization-claim--watchdog-architecture)  
7. [Area F — Advisory Body Loss on Re-Finalization](#7-area-f--advisory-body-loss-on-re-finalization)  
8. [Area G — Synthesis Suppression Map (8 gates)](#8-area-g--synthesis-suppression-map-8-gates)  
9. [Area H — PAR Route Quality Contract Analysis](#9-area-h--par-route-quality-contract-analysis)  
10. [Area I — Publication Authority & Output-Integrity Gate](#10-area-i--publication-authority--output-integrity-gate)  
11. [Defect Register](#11-defect-register)  
12. [Confirmed Invariants (non-defect)](#12-confirmed-invariants-non-defect)  

---

## 1. Pilot Run Results Summary

| Fixture | Session | Route family | Final status | Pub state | Pilot-gate verdict |
|---|---|---|---|---|---|
| fp-biz-01 | 2991 | `decision_ethics_tradeoff` | degraded | advisory | ✅ VALID |
| fp-grief-01 | 2992 | `personal_advisory_reflection` | knowledge_gap | withheld | ❌ WITHHELD |
| fp-rel-01 | 2993 | `personal_advisory_reflection` | knowledge_gap | withheld | ❌ WITHHELD |

**Pilot gate verdict:** PASS (1/3 valid + 2/3 withheld — no Gate 0/1/2/3 fired). The 42 remaining fixtures were authorized to run.

Both PAR failures are **pre-existing systemic issues** that predate Repair A–D; sessions 2989 and 2990 on the pre-repair build exhibited the same pattern.

---

## 2. Area A — Session 2992 (fp-grief-01): Synthesis Suppression Chain

### Observed log sequence
```
[ANSWERABILITY-GATE] session=2992: no evidence signals available — 
  grounding ratios floored to 0 (thin evidence)
[SYNTHESIS] session=2992: Skipping synthesis LLM call — minimal context: 
  all_phases_timed_out (N excluded, 0 remaining < threshold 1)
[PUBLIC-FALLBACK] session=2992: synth.ok=false, synth.len=0, advisoryRecovery.ok=absent
[FINAL-OUTPUT-QUALITY-GATE] session=2992: failedAssertions=["A3_PERSONAL_ADVISORY_QUALITY_FLOOR"]
```

### Root cause: minimal-context threshold + no advisory recovery

**Step 1 — Session terminated mid-pipeline.**  
Session 2992 reached phase_9b (heartbeat confirmed `phase_index=8, phase_id=phase_9b`). The session had 7 of 25 planned phases complete when it exited the phase loop. This matches a session killed or timed out before the majority of phases ran.

**Step 2 — All valid phase outputs filtered.**  
`phase-controller.ts` constructs `synthPhaseOutputs` by filtering `_synthTimedOutOutputs`. When all completed phase outputs carry a `timed_out` flag or the output prefix signals a timed-out placeholder, `synthPhaseOutputs.length` falls to 0.

**Step 3 — Minimal-context threshold fires.**  
`SYNTHESIS_MIN_PHASE_OUTPUTS` defaults to `1`. With `synthPhaseOutputs.length < 1`, the synthesis LLM call is skipped:
```typescript
// phase-controller.ts ~L4391
if (!leanSynthesisUsed && synthPhaseOutputs.length < _synthMinPhaseOutputs) {
  _synthSkippedMinimalContext = true;
  await patchAdaptiveIntelligence(sessionId, {
    synthesisStatus: "skipped_with_reason",
    synthesisSkippedReason: _skipReason,
    synthesisMs: 0,
  });
}
```
`synthesisMs=0` is the exemption stamp that prevents the terminalization guard from fail-closing the session for missing synthesis.

**Step 4 — Advisory recovery absent.**  
The phase-gate advisory recovery path (`~L2088`) fires before synthesis, but only when enough qualitative analytical content exists in the phase artifact graph. With 7 incomplete phases, no viable advisory body was assembled. `advisoryRecovery.ok=absent`.

**Step 5 — PUBLIC-FALLBACK finds only the 201-char canned message.**  
The public-response resolver falls through to the canned `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` ("I can't release a reliable answer for this.…"), which is 201 characters.

**Step 6 — A3_PERSONAL_ADVISORY_QUALITY_FLOOR fires.**  
The output-contract gate evaluates the 201-char body against the PAR quality floor. For a grief prompt, `deriveResponseObligations` returns `hardRequiredElements: ["concrete_action"]` (derivationReason: `"default_par"`). The canned message contains no concrete action element. Gate fires, session withheld.

**No regression from Repair A–D.** Repair A added `DIRECTIVE_ACTION_RX` alongside `EXPLICIT_RECOMMENDATION_RX` for concrete_action detection — this correctly broadens detection for directive-verb synthesis bodies, but a 201-char canned message still contains no concrete action regardless of which regex is used.

---

## 3. Area B — Session 2993 (fp-rel-01): BUG-006 Race + Advisory Body Loss

### Observed log sequence
```
[OUTPUT-INTEGRITY] session=2993: pub=advisory — 1603-char body passed integrity gate
[FINALIZATION-GATE] session=2993: applyFinalizationGate → pub=advisory
[BUG-006][WATCHDOG-CLEAR] session=2993: finalization claim cleared by watchdog 
  (claimId=...) — persistTerminalOutcome may now re-claim.
[BUG-006][FINALIZATION-SKIP] session=2993: claim denied — another writer holds 
  finalization or session is already terminal. Skipping.
... (second finalization attempt via ensureCanonicalTerminalClosure)
[FINAL-OUTPUT-QUALITY-GATE] session=2993: failedAssertions=["A3_PERSONAL_ADVISORY_QUALITY_FLOOR"]
```

### Root cause: watchdog timeout + advisory body never written to `synthesizedOutput` column

**Step 1 — Session produced a valid 1,603-char advisory body.**  
The finalization gate's advisory recovery path (via `applyFinalizationGate` → `buildAnswerabilityFallbackAdvisory` or the verified-phase rescue rung) assembled a 1,603-char body. Output-integrity gate passed (`pub=advisory`).

**Step 2 — Watchdog fired during the write window.**  
The stuck-session watchdog in `routes.ts` (L4487–4540) checks for stale finalization claims using:
```typescript
const _staleTtlMs = process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS
  ?? 5 * 60 * 1000; // 5 min default
const hasStaleFinalizationClaim = _claimAgeMs !== null && _claimAgeMs > _staleTtlMs;
```
Session 2993 ran for approximately 8 minutes. The claim was acquired when finalization began at ~minute 3. By the time `persistTerminalOutcome` was executing the write, the claim was ~5+ minutes old. The watchdog reclaimed it:
```
reclaimStaleSessionFinalization(s.id, storage) → claimed=true
clearFinalizationClaim(sessionId, claimId) → cleared=true
```

**Step 3 — Original `persistTerminalOutcome` invocation lost its claim.**  
After the watchdog cleared the claim, the original `persistTerminalOutcome` call reached `tryClaimFinalization` and found the slot either re-claimed by the watchdog (before clear) or newly available. If the watchdog had already cleared the claim, `persistTerminalOutcome`'s next `tryClaimFinalization` attempt would find `finalizationClaimedBy` either null (after clear) or held by the watchdog (before it cleared). In either case, the inherited-claim check:
```typescript
_isInheritedClaim = _existingClaimer.startsWith(`finalizeSession:${FINALIZATION_INSTANCE_ID}:`)
```
...would fail if the watchdog's claim ID format (`watchdog_{sessionId}_{Date.now()}`) was in the slot. Result: `[BUG-006][FINALIZATION-SKIP]` — the write is skipped, the 1,603-char body is discarded.

**Step 4 — `ensureCanonicalTerminalClosure` invoked by watchdog.**  
After clearing the claim, the watchdog calls `ensureCanonicalTerminalClosure`. This function checks `ai.terminalStateLocked`; if not locked, it reads the session's `synthesizedOutput` column and runs `applyFinalizationGate` again.

**Step 5 — `synthesizedOutput` column is empty.**  
The 1,603-char advisory body was produced inside the finalization gate's in-memory execution path. It was passed to `persistTerminalOutcome` as part of the outcome object, but the actual DB column `synthesizedOutput` was only ever written during the main synthesis LLM call (`updateSessionSynthesizedOutput`). Since synthesis was `skipped_with_reason` (same minimal-context suppression as session 2992), `synthesizedOutput` was never written to the DB.

**Step 6 — Second finalization attempt finds only the 201-char canned message.**  
With no `synthesizedOutput`, the second `applyFinalizationGate` falls through to the same PUBLIC-FALLBACK → 201-char canned message path. A3_PERSONAL_ADVISORY_QUALITY_FLOOR fires. Session withheld.

**The 1,603-char advisory body is permanently lost.** It existed only in the memory of the original `persistTerminalOutcome` invocation, which was pre-empted.

---

## 4. Area C — A3 Quality Gate Applied to Canned Withhold Body

### The gap
`output-contract-gate.ts` applies `A3_PERSONAL_ADVISORY_QUALITY_FLOOR` when:
```typescript
if (routeFamily === "personal_advisory_reflection" && bodyStr.length > 0) {
```
The `bodyStr` at this point is the `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` (201 chars). This message is a canned sentinel — it is never intended as a delivery body. Yet because `routeFamily === "personal_advisory_reflection"` and it is non-empty, all PAR structural checks run against it.

### Why A3 fires on the canned message
`deriveResponseObligations` for a grief/reflective prompt with no decision signal returns:
- `intent: "reflective_validation"`
- `hardRequiredElements: ["concrete_action"]`
- `derivationReason: "default_par"`

The canned withhold message contains none of the concrete-action patterns checked by `EXPLICIT_RECOMMENDATION_RX` or `DIRECTIVE_ACTION_RX`. The gate fires correctly per its logic — the gap is that it is applied to a body that should have been recognized as a withhold sentinel rather than a delivery body.

### Propagation
`A3_PERSONAL_ADVISORY_QUALITY_FLOOR` then triggers the bounded repair pass in `output-contract-gate.ts`:
```typescript
// ~L556
if (failedAssertions.includes("A3_PERSONAL_ADVISORY_QUALITY_FLOOR") && 
    routeFamily === "personal_advisory_reflection") {
  // Strip listicle lines from repaired body
}
```
The repair pass strips no lines (the canned message has no list items), finds the body unchanged, and logs "A3 repair inert: no listicle lines removed." The gate result is unchanged: A3 still fails, session withheld.

### Impact
Every PAR session that reaches the quality gate with only the canned withhold body will unconditionally fail A3 and be withheld. This is correct behavior for the majority of cases — but it means the gate cannot distinguish between:
- A delivery-grade body that is missing structural elements (appropriate to withhold)  
- A sentinel body that was never a delivery candidate (the session was already doomed; A3 is redundant noise)

---

## 5. Area D — Evidence Grounding Floor (`failedChecksConsequencesV1`)

### Default: ON in production
```typescript
// server/lib/runtime/feature-flags.ts L204
get failedChecksConsequencesV1(): boolean {
  return readBoolEnv("FAILED_CHECKS_CONSEQUENCES_V1", true);
}
```
Default is `true`. The flag is a kill switch (set `FAILED_CHECKS_CONSEQUENCES_V1=0` to disable).

### Effect on PAR sessions with thin evidence
In `assessment-orchestrator.ts` `buildAnswerabilityInputsFromAdaptiveIntelligence()`:
```typescript
_evidenceAbsentConservative = !_evidenceDataPresent && featureFlags.failedChecksConsequencesV1;
```
When evidence signals are absent (ECPE found no retrievable facts) AND the flag is ON:
- `groundingCoverageRatio` is floored to 0
- `groundingStabilityScore` is floored to 0

### Interaction with PAR answerability evaluation
In `answerability-evaluator.ts`, the banding logic reads `coverage`, `stability`, and structural blockers:
- If no structural blockers are present (no hard safety block, no phase failures), the session falls to `band = "qualified"` directly — the `"low"` band is only reached via structural/safety gates.
- The PAR promotion `(isNonDecisionAdvisory && band === "low") → "qualified"` is therefore never reached for a clean PAR session with no structural blockers.
- This means the `[ANSWERABILITY-GATE] grounding ratios floored to 0` log message is **cosmetic** — the banding logic completes at `"qualified"` regardless of the floored grounding values, because the floor-to-0 only affects the `coverage` and `stability` inputs to the banding bands, not the structural-blocker gate.

### Conclusion
The ANSWERABILITY-GATE log message seen in session 2992's deployment log is not the cause of the withhold. The session was already doomed by synthesis suppression (minimal context). The grounding floor is noise in this context — though it does add an incorrect appearance that the answerability gate caused the session to fail.

---

## 6. Area E — Finalization Claim & Watchdog Architecture

### Claim schema
Finalization claims are stored in the `sessions` table (`shared/schema.ts` L265–266):
- `finalizationClaimedAt`: timestamp (NULL = unclaimed)
- `finalizationClaimedBy`: text (claim ID format differs by path)

### Claim ID formats
| Path | Format |
|---|---|
| `persistTerminalOutcome` | `persistTerminalOutcome:{FINALIZATION_INSTANCE_ID}:{Date.now()}` |
| `finalizeSession` outer | `finalizeSession:{FINALIZATION_INSTANCE_ID}:{Date.now()}` |
| Watchdog | `watchdog_{sessionId}_{Date.now()}` |

### Stale threshold discrepancy (DEFECT E-1)
Three thresholds appear in the codebase:

| Location | Default | Source |
|---|---|---|
| `finalization-watchdog.ts` `reclaimStaleSessionFinalization` | 5 min (300,000 ms) | `FINALIZATION_STALE_CLAIM_TIMEOUT_MS` env, fallback 300000 |
| `storage.ts` `reclaimStaleFinalization` | **10 min (600,000 ms)** | `FINALIZATION_STALE_CLAIM_TIMEOUT_MS` env, fallback **600000** |
| `routes.ts` stuck-session watchdog | 5 min (300,000 ms) | Same env var, fallback 5×60×1000 |

`finalization-watchdog.ts` calls `storage.reclaimStaleFinalization(id, claimerId, threshold)` and passes its own threshold — so the effective reclaim threshold for the watchdog is 5 min. The 10-min fallback in `storage.ts` is only used if `reclaimStaleFinalization` is called directly without passing a `staleMs` argument.

**However:** `routes.ts` (L4487–4540) uses its own in-process check (`_claimAgeMs > _staleTtlMs`) and then calls `reclaimStaleSessionFinalization`. If the env var is not set, both agree at 5 min. If the env var IS set to a value between 5 and 10 minutes, the routes.ts check will fire but the storage-layer reclaim predicate will not — producing a spurious watchdog log with no actual reclaim.

### Claim-or-skip protocol
`tryClaimFinalization` is an atomic `UPDATE … WHERE finalization_claimed_at IS NULL`. It succeeds only when the session is unclaimed and non-terminal. If it fails, `persistTerminalOutcome` checks for an inherited claim (same process, `finalizeSession:` prefix). If not inherited, it skips with `[BUG-006][FINALIZATION-SKIP]`.

### Watchdog re-finalization path
After reclaim + clear, the watchdog calls `ensureCanonicalTerminalClosure`. This function:
1. Checks `ai.terminalStateLocked` — skips if already locked.
2. Reads the session's current state from DB.
3. Calls `applyFinalizationGate` with the DB-resident state.
4. Writes terminal status via `persistTerminalOutcome`.

### Critical gap (feeds into Area F)
`ensureCanonicalTerminalClosure` reads `synthesizedOutput` from the DB. Bodies that were computed in-memory (by advisory recovery or the rescue rung) and passed directly to the first `persistTerminalOutcome` invocation — but never written to the `synthesizedOutput` column — are invisible to the watchdog re-finalization path.

---

## 7. Area F — Advisory Body Loss on Re-Finalization

### The body production path for session 2993
The finalization gate produced a 1,603-char advisory body via one of:
- `buildAnswerabilityFallbackAdvisory` (verified-phase rescue rung in `applyFinalizationGate`)
- Phase-gate advisory recovery (`synthesisStatus = "skipped_with_reason"`, `routeFamily = "qualitative-advisory"`)

The body was placed in the `outcome` object passed to `persistTerminalOutcome`. The `persistTerminalTruthAtomic` transaction writes it to `finalAnswer` inside the `adaptiveIntelligence` JSONB blob.

### Why the body is not in `synthesizedOutput`
`synthesizedOutput` is written by `updateSessionSynthesizedOutput(sessionId, synthesisText)` which is only called from the main synthesis LLM path. Advisory recovery paths write to `patchAdaptiveIntelligence(sessionId, { finalPublicAnswer: body })` — a separate JSONB field. The `synthesizedOutput` column remains NULL.

### The re-finalization reads the wrong field
When `ensureCanonicalTerminalClosure` → `applyFinalizationGate` executes on the second attempt:
```typescript
const _priorSynthOut = preFinalizeSession?.synthesizedOutput;
if (typeof _priorSynthOut === "string" && _priorSynthOut.trim().length >= 150) {
  // skip synthesis
}
```
`synthesizedOutput` is NULL → this re-entry skip does not fire. The session enters synthesis again, finds `synthPhaseOutputs.length = 0` (still minimal context), stamps `synthesisStatus = "skipped_with_reason"` again, and falls through to the 201-char canned body.

### The `advisoryRecoveryFlaggedForGate` signal
The first advisory recovery path writes:
```typescript
advisoryRecoveryFlaggedForGate: true
```
to the AI JSONB blob. `applyFinalizationGate` checks this flag in the `_preWriteAi` snapshot. On the second invocation, the JSONB was never committed (the `persistTerminalTruthAtomic` transaction never completed), so `advisoryRecoveryFlaggedForGate` is absent in the DB-resident AI blob. The second invocation cannot detect that a valid advisory body was already produced.

### Net result
The advisory body is permanently lost. The session lands on the 201-char canned withhold path, fails A3, and is withheld. The `synthesizedOutput` column is null; `terminalOutcome.finalAnswer` is null (no atomic write completed).

---

## 8. Area G — Synthesis Suppression Map (8 gates)

From `phase-controller.ts`, `final-answer-synthesizer.ts`, and `session-execution-plan.ts`:

| Gate | File | Line region | Status stamp | Exemption |
|---|---|---|---|---|
| Phase-gate advisory recovery | `phase-controller.ts` | ~L2088 | `skipped_with_reason` + `synthesisMs:0` | `advisory_recovery_at_phase_gate` |
| Cap-exhausted advisory recovery | `phase-controller.ts` | ~L3816 | `skipped_with_reason` + `synthesisMs:0` | `advisory_recovery_cap_exhausted` |
| Synthesis artifact gate (timeout withhold) | `phase-controller.ts` | ~L3873 | `skipped_with_reason` + `synthesisMs:0` | `synthesis_artifact_gate: WITHHELD_REQUIRED_PHASE_ARTIFACT_INVALID` |
| Synthesis artifact gate (rescue path) | `phase-controller.ts` | ~L3816 | `skipped_with_reason` + `synthesisMs:0` | `synthesis_artifact_gate_rescue` |
| Minimal context threshold | `phase-controller.ts` | ~L4356–4410 | `skipped_with_reason` + `synthesisMs:0` | `all_phases_timed_out` / `no_phase_outputs` |
| Re-entry skip (synthesizedOutput already present) | `phase-controller.ts` | ~L4410 | `skipped_with_reason` + `synthesisMs:0` | `synthesized_output_already_present` |
| Synthesis LLM threw before completion | `phase-controller.ts` | ~L6169 | `skipped_with_reason` (no `synthesisMs:0`) | `synthesis_threw_before_completion` |
| Finalization fatal exception | `phase-controller.ts` | ~L9918–9945 | `skipped_with_reason` + `synthesisMs:0` | `finalization_fatal_exception` |

**Observation:** Gate 7 ("synthesis threw before completion") does NOT set `synthesisMs:0` in the error path shown at L6169, unlike all other suppression sites. This may cause the terminalization guard to fail-close sessions where synthesis threw — the guard checks for both `synthesisStatus=skipped_with_reason` AND `synthesisMs=0` as the exemption pair. This warrants verification against the terminalization guard's exact logic.

---

## 8A. Area G Supplement — `synthesisMs` missing from throw path

```typescript
// phase-controller.ts ~L6175 (synthesis-err catch block)
await patchAdaptiveIntelligence(sessionId, {
  synthesisStatus: "skipped_with_reason",
  synthesisSkippedReason: `synthesis_threw_before_completion: ${synthErrMsg.slice(0, 200)}`,
  // NOTE: synthesisMs is NOT set here
});
```

Compare to the minimal-context path at L4394:
```typescript
await patchAdaptiveIntelligence(sessionId, {
  synthesisStatus: "skipped_with_reason",
  synthesisSkippedReason: _skipReason,
  synthesisMs: 0,   // ← present
});
```

If the terminalization guard in `finalization-gate.ts` checks `synthesisMs === 0` as part of the exemption predicate, the synthesis-throw path may not be exempted. This needs code-level verification in `finalization-gate.ts`'s `_topSynthStatus` check block.

---

## 9. Area H — PAR Route Quality Contract Analysis

### `griefValidationFastPass` scope

`griefValidationFastPass` in `personal-advisory-quality-gate.ts` bypasses all three structural requirements (conditional_reasoning, decision_boundary, concrete_action) for grief/loss/validation prompts with no decision signal:
```typescript
export function griefValidationFastPass(routeFamily, promptText): boolean {
  if (routeFamily !== "personal_advisory_reflection") return false;
  const hasDecisionSignal = GRIEF_DECISION_AXIS_SIGNALS.some(p => p.test(promptText));
  if (hasDecisionSignal) return false;
  return GRIEF_VALIDATION_SIGNALS.some(p => p.test(promptText));
}
```
This function is consumed by `checkPersonalAdvisoryStructure` in `personal-advisory-quality-gate.ts` and `validateAndGateOutput` in `final-output-quality-gate.ts`.

**However**, `output-contract-gate.ts` does NOT call `griefValidationFastPass`. It calls `deriveResponseObligations` (from `shared/response-obligations.ts`), which has its own grief detection. For a grief prompt with no decision signal, `deriveResponseObligations` returns:
- `intent: "reflective_validation"`
- `hardRequiredElements: ["concrete_action"]` (NOT empty — still requires concrete action)
- `derivationReason: "default_par"`

So while `checkPersonalAdvisoryStructure` (in the server-side quality gate) fully exempts grief prompts from all three structural checks, the shared output-contract gate still hard-requires `concrete_action` for `"default_par"` intent. This is a **partial inconsistency** between the two gate paths.

For the pilot sessions, `concrete_action` is irrelevant because the body is a canned sentinel. But for a grief prompt that produces a substantive 1,500-char advisory body with no concrete-action phrase (which is correct for pure grief support), the output-contract gate would still fire `A3_PERSONAL_ADVISORY_QUALITY_FLOOR`.

### `deriveResponseObligations` — `default_par` branch (shared/response-obligations.ts L287–296)
```typescript
// Falls through to default_par when no explicit decision/binary/grief signal matched:
{
  hardRequiredElements: ["concrete_action"],
  recommendedElements: [],
  derivationReason: "default_par",
}
```
The fp-grief-01 prompt ("I recently lost my mother…") matches `GRIEF_VALIDATION_SIGNALS` in `deriveResponseObligations` — so it would get `intent: "reflective_validation"` and `hardRequiredElements: []` (empty — full pass-through). The gate should NOT fire for a substantive grief response body. This means the gate is correctly configured for grief content — but the canned withhold message still fails because it contains no subject-matter keywords matching the grief prompt (`mentionsSubject` check, A4 also fires).

### Conclusion
For sessions 2992 and 2993, the A3 gate firing on the 201-char canned body is not a PAR-contract bug — it is correct behavior that exposes the real defect: **synthesis suppression left only the canned body available**, and that body was never a delivery candidate.

---

## 10. Area I — Publication Authority & Output-Integrity Gate

### Output-integrity gate (session 2993, first finalization attempt)
The 1,603-char advisory body **passed** the output-integrity gate:
```
[OUTPUT-INTEGRITY] session=2993: pub=advisory — 1603-char body passed integrity gate
```
The gate checks: `BREACH_OUTPUT_COLLAPSE` (min chars), `BREACH_PLACEHOLDER_STUB`, `BREACH_REFUSAL_PHRASE`, `BREACH_BOILERPLATE_OPENER`, `BREACH_FAKE_REFUSAL`. A 1,603-char genuine advisory body passes all five.

### Finalization gate (session 2993, first finalization attempt)
`applyFinalizationGate` returned `pub=advisory`. The publication state was correctly computed.

### `persistTerminalTruthAtomic` — the write that was pre-empted
The 1,603-char body was included in the `outcome` object passed to `persistTerminalTruthAtomic`. This atomic transaction (Step 1: publication columns + status; Step 2: `synthesizedOutput`; Step 5: AI mirror) was interrupted by the watchdog clearing the claim before or during execution. The partial transaction was never committed.

### Publication authority invariant (`assertCanonicalPublicationStateTuple`)
This chokepoint enforcer was not involved in the failure — the failure occurred at the DB write layer before the invariant check ran, not after.

### Output-contract gate — `A4_MINIMUM_SUBSTANCE_*` for canned body
In addition to A3, the output-contract gate also applies A4 (minimum substance) for advisory outputs:
```typescript
if (bodyStr.trim().length < 50) → A4_MINIMUM_SUBSTANCE_EMPTY
```
The canned body (201 chars) clears the 50-char floor. However:
```typescript
const mentionsSubject = subjectWords.some(w => bodyLower.includes(w));
if (!mentionsSubject) → A4_MINIMUM_SUBSTANCE_NO_SUBJECT
```
The canned withhold message contains no domain-specific terms from the grief prompt ("mother", "loss", "grief", "relationship"). A4_MINIMUM_SUBSTANCE_NO_SUBJECT may also fire alongside A3, though the deployment logs only surfaced A3 in the `failedAssertions` array. Both are publication-blocking.

---

## 11. Defect Register

### D-1: Advisory body never persisted to `synthesizedOutput` column [HIGH]
**Location:** Advisory recovery paths in `phase-controller.ts` (phase-gate, cap-exhausted, rescue rung) write the advisory body only to the AI JSONB blob (`finalPublicAnswer`), never to the DB `synthesizedOutput` column.  
**Impact:** On watchdog reclaim + re-finalization, `ensureCanonicalTerminalClosure` reads `synthesizedOutput` (NULL), finds no synthesis output, and the advisory body is permanently lost. Confirmed for session 2993.  
**Evidence:** `_priorSynthOut = preFinalizeSession?.synthesizedOutput` → NULL → second finalization produces only the canned message.  
**Affected path:** Any PAR session whose finalization claim is reclaimed by the watchdog after the advisory body is produced but before `persistTerminalTruthAtomic` commits.

---

### D-2: `synthesisMs` not set in synthesis-throw catch block [MEDIUM]
**Location:** `phase-controller.ts` ~L6175 (synthesis `catch(synthErr)` block).  
**Impact:** If the terminalization guard checks `synthesisMs === 0` as part of the `skipped_with_reason` exemption (needs verification in `finalization-gate.ts`), sessions where synthesis threw would not be exempted and would fail-close to `failed`.  
**Evidence:** All other 7 suppression sites set `synthesisMs: 0`; this site omits it.  
**Status:** Potential — requires verification of the exact guard condition in `finalization-gate.ts`.

---

### D-3: Stale claim threshold discrepancy in `storage.ts` [LOW]
**Location:** `storage.ts` `reclaimStaleFinalization` default `staleMs = 600000` (10 min) vs. all callers using 5 min.  
**Impact:** Direct calls to `reclaimStaleFinalization` without a `staleMs` argument use the 10-min default instead of the 5-min convention. Currently no such direct calls exist (all callers pass the threshold explicitly), so this is latent risk only.  
**Evidence:** `storage.ts L2470`: `staleMs = parseInt(process.env.FINALIZATION_STALE_CLAIM_TIMEOUT_MS ?? "600000", 10)` vs. `routes.ts L4490`: `return 5 * 60 * 1000` as the env-absent fallback.

---

### D-4: A3 gate applied to canned sentinel body [LOW / INFORMATIONAL]
**Location:** `output-contract-gate.ts` A3 check: `if (routeFamily === "personal_advisory_reflection" && bodyStr.length > 0)`.  
**Impact:** The gate fires redundantly on the 201-char canned withhold body. The session is already doomed (no delivery body available); A3 adds no new information. There is no path where A3 saves or degrades correctly here.  
**Note:** This is not incorrect behavior — the session should be withheld — but the diagnostic is misleading. The root cause is synthesis suppression (D-1), not structural absence in the delivery body.

---

### D-5: `griefValidationFastPass` not consumed by `output-contract-gate.ts` [LOW / INFORMATIONAL]
**Location:** `output-contract-gate.ts` A3 path calls `deriveResponseObligations` (shared module); does not call `griefValidationFastPass` (server-only module).  
**Impact:** A substantive grief advisory body (1,500+ chars, no concrete-action phrase) produced on a grief prompt with no decision signal would still fail A3 in `output-contract-gate.ts` if `deriveResponseObligations` doesn't classify it as `reflective_validation`. The shared `GRIEF_VALIDATION_SIGNALS` are simpler than the server-side patterns — a grief prompt matching the server-side signals but not the shared ones would be misclassified.  
**Note:** In practice `deriveResponseObligations` does detect "lost my mother"-type prompts via its `GRIEF_VALIDATION_SIGNALS`. This gap exists but may not be observable in the current fixture set.

---

### D-6: `WATCHDOG-CLEAR` log appears for session with a valid advisory body [INFORMATIONAL]
**Location:** `storage.ts` `clearFinalizationClaim` (produces `[BUG-006][WATCHDOG-CLEAR]` log).  
**Impact:** The log is accurate and expected — the claim was correctly cleared to allow re-finalization. But the re-finalization failed (D-1). The watchdog behavior is correct; the defect is in the re-finalization path not finding the advisory body.

---

## 12. Confirmed Invariants (non-defect)

The following behaviors were verified and are working as designed:

| Invariant | Status |
|---|---|
| `failedChecksConsequencesV1` defaults ON — fail toward caution | ✅ Working as designed |
| PAR PAR promotion `low→qualified` in answerability evaluator | ✅ Correct — fires only when band=low; clean PAR sessions reach qualified without it |
| ANSWERABILITY-GATE grounding-floor log is cosmetic for clean PAR sessions | ✅ Confirmed — no actual withhold from banding alone |
| `tryClaimFinalization` is atomic (UPDATE WHERE IS NULL) | ✅ Correct |
| Watchdog threshold (routes.ts + finalization-watchdog.ts) agrees at 5 min | ✅ Consistent when env var absent |
| `persistTerminalOutcome` inherited-claim check correctly recognizes `finalizeSession:` prefix | ✅ Correct |
| `griefValidationFastPass` correctly exempts grief prompts from all 3 structural checks in server-side gate | ✅ Correct |
| `DIRECTIVE_ACTION_RX` (Repair A) correctly broadens concrete_action detection | ✅ No regression |
| Output-integrity gate passes 1,603-char advisory body | ✅ Correct — body was genuine |
| Pilot gate correctly passes 1/3 valid + 2/3 withheld (no Gate 0/1/2/3) | ✅ Correct behavior |
| `griefValidationFastPass` not reachable when only the canned body is present | ✅ Irrelevant — canned body is never a delivery candidate |
| Repair A–D did not introduce any regression in the three pilot sessions | ✅ Confirmed |

---

## Appendix: Key File References

| Subsystem | File | Key lines |
|---|---|---|
| Synthesis suppression — minimal context | `server/lib/runtime/phase-controller.ts` | ~L4356–4410 |
| Synthesis suppression — phase-gate advisory | `server/lib/runtime/phase-controller.ts` | ~L2088 |
| Synthesis suppression — cap-exhausted | `server/lib/runtime/phase-controller.ts` | ~L3816 |
| Synthesis suppression — synthesis throw | `server/lib/runtime/phase-controller.ts` | ~L6169 |
| A3 PAR quality floor | `shared/output-contract-gate.ts` | ~L334–410 |
| Response obligation contract | `shared/response-obligations.ts` | L1–300 |
| Finalization claim gate | `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` | L565–652 |
| Watchdog reclaim | `server/storage.ts` | L2462–2513 |
| Watchdog routes.ts block | `server/routes.ts` | L4480–4540 |
| ensureCanonicalTerminalClosure | `server/lib/runtime/terminal-closure.ts` | (via routes.ts L76) |
| Evidence grounding floor | `server/lib/runtime/output/assessment-orchestrator.ts` | `buildAnswerabilityInputsFromAdaptiveIntelligence` |
| failedChecksConsequencesV1 flag | `server/lib/runtime/feature-flags.ts` | L182–205 |
| griefValidationFastPass | `server/lib/runtime/personal-advisory-quality-gate.ts` | exported function |
| Output integrity gate | `server/lib/runtime/output/output-integrity-gate.ts` | `checkOutputIntegrityGate` |
| Synthesis recovery ladder | `server/lib/runtime/output/synthesis-recovery-ladder.ts` | Full file |

---

*Report generated: 2026-08-05. Audit duration: full session. All findings are read-only observations. No code, tests, workflows, data, or configuration were modified.*

---

## 13. Pending Fix Suggestions (post-audit — DDC wiring session regressions)

The following failures were discovered after the DDC wiring session (`enforceFinalizationMonotonicity`, `refreshFinalizationLease`, Changes 1–7). None have been implemented yet. Each entry identifies the root cause, the exact fix, and the affected file(s).

---

### F1 — Move `enforceFinalizationMonotonicity` to after rescue observational block [BLOCKER — FIX_RUNTIME]

**Failing test:** `tests/contracts/task-1478-audit-log-rescue-integration.test.ts` (4 failures)

**Root cause:** The `enforceFinalizationMonotonicity` block at `finalization-gate.ts:2067` fires inside the `if (v2Pub === "withheld" || v2Pub === "failed")` guard. In the withheld→advisory test fixtures, `session.synthesizedOutput` is a 1,364-char advisory body. The mono enforcer finds it and sets `v2Pub = "advisory"` before the rescue quality-gate observational block at ~L2488 is reached. That block is guarded by `if (v2Pub === "withheld" && _resolverReturnedPublishable && !_breachCollapseNonPromotable)` — with `v2Pub` already `"advisory"`, the guard short-circuits to `false`, suppressing all three of:
- `rescue_why_logic_breach` audit event
- `rescue_quality_gate_breach` audit event
- `RESCUE_PATH_PROMOTED(withheld-advisory)` event (guard at L2573: `v2Pub === "withheld" && v2PubEffective === "advisory"`)

**Failing assertions:**
```
expect(whyLogicBreachEvents.length).toBeGreaterThanOrEqual(1)  // got 0
expect(rescueEvent).toBeDefined()                               // got undefined
expect(qualityGateBreachEvents.length).toBeGreaterThanOrEqual(1) // got 0 (×2)
```

**Fix:** Move the entire mono enforcer `try/catch` block (current lines ~2021–2110 in `finalization-gate.ts`) to between the closing `}` of the rescue observational block (~L2567) and the `const v2PubEffective` computation (~L2568). At the new position:
1. Rescue observational block runs with `v2Pub === "withheld"` → all audit events emitted.
2. `v2PubEffective` is then computed with `v2Pub` potentially already changed by the mono enforcer — both paths converge correctly on `"advisory"`.

**Secondary suggestion:** Wire `newBlockingCause` from in-scope signals rather than the hardcoded `null`. Available signals at the call site: `terminalizationGuardEnforced`, `resolvedAdversarialFailure`, `ecpePipelineError`, `certificationForbiddenReasons`, `_breachCollapseNonPromotable`.

---

### F2 — Add `updateSessionAdaptiveIntelligence` to storage mock in writer-parity test [BLOCKER — UPDATE_STALE_TEST]

**Failing test:** `tests/unit/v1-v2-writer-parity.test.ts` (1 failure)

**Root cause:** Change 2 added a fire-and-forget call at `persist-terminal-outcome.ts:1793`:
```ts
storage.updateSessionAdaptiveIntelligence(outcome.sessionId, { synthesisAttempted: true, synthesisStatus: "completed" }).catch(...)
```
The `vi.mock("../../server/storage")` in this test file does not include `updateSessionAdaptiveIntelligence`. Calling `.catch()` on the result of `undefined()` throws a synchronous `TypeError` that propagates through `runFixture` and fails the test.

**Fix:** Add to the `storage` mock object in `tests/unit/v1-v2-writer-parity.test.ts`:
```ts
updateSessionAdaptiveIntelligence: vi.fn(async () => {}),
```
Also audit `tests/unit/output-contract-sentinel.test.ts` and any other unit test that mocks `server/storage` and exercises `persist-terminal-outcome.ts` for the same missing method.

---

### F3 — Update `pilot-gate.test.ts` for strict `_invalidRun` gate semantics [UPDATE_STALE_TEST]

**Failing test:** `tests/unit/benchmark/pilot-gate.test.ts` (3 failures)

**Root cause:** A strict `_invalidRun` block was added at the top of `evaluatePilotGate` in `benchmark-guards.ts`. It fires when `controlled_valid !== true` OR `pub` is `null / "" / "withheld" / "withheld*" / "failed" / "failed*"`, returning immediately before Gates 0–3. The comment in the code reads: *"withheld is not an acceptable product outcome in a readiness pilot."*

**Specific failures:**

1. `"passes when controlled runs are withheld"` — `eth-01` (withheld) now triggers `_invalidRun`. The `expect(result.pass).toBe(true)` fails. Fix: change assertion to `expect(result.pass).toBe(false)` and add `expect(result.reason).toMatch(/withheld/i)`.

2. `"passes for all-withheld pilot runs regardless of any timing signal"` (in Gate 4 REMOVED section) — all three withheld runs trigger `_invalidRun`. Fix: same as above.

3. `"fails when all 3 controlled runs produced pub=failed"` — expects `result.reason` to match `/3\/3/`. But `_invalidRun` fires on the **first** invalid run and returns a fixture-specific message (e.g. `Pilot readiness gate failed for fixture "car-01": controlled run not delivery-valid (pub=failed)`), not a count. Fix: update the regex to `/pub=failed/i` or `/Pilot readiness gate failed/i`.

---

### F4 — Update `pilot-gate-null-pubstate.test.ts` for `_invalidRun` gate semantics [UPDATE_STALE_TEST]

**Failing test:** `tests/unit/benchmark/pilot-gate-null-pubstate.test.ts` (8 failures)

**Root cause:** Same `_invalidRun` block fires before Gate 0, returning a fixture-specific message (`Pilot readiness gate failed for fixture "X": ...`) rather than Gate 0's count-based `"no terminal outcome"` reason string.

**Specific failures:**

- Tests expecting `result.reason` to match `/no terminal outcome/i` — `_invalidRun` fires first with a different format. Fix: update reason regex to match the `_invalidRun` message, e.g. `/controlled run.*null|no terminal outcome/i`, or restructure so Gate 0 fires before `_invalidRun` for null pub-state runs.

- `"passes when withheld run is invalid"` — previously `pass=true` because withheld ≠ null/empty and Gate 0 doesn't fire on withheld. Now `_invalidRun` catches `pub="withheld"`. Fix: change to `expect(result.pass).toBe(false)` and `expect(result.reason).toMatch(/withheld/i)`.

- `"passes when null pub_state run is valid=true"` — `_invalidRun` checks `pub === null` regardless of `controlled_valid`. Fix: verify whether `_invalidRun` should require `controlled_valid !== true` as a pre-condition for the null-pub case; update expectation accordingly.

---

### F5 — Update `attribution-coverage.test.ts` for `_invalidRun` gate semantics [UPDATE_STALE_TEST]

**Failing test:** `tests/unit/benchmark/attribution-coverage.test.ts` (1 failure)

**Root cause:** Same as F3/F4. The test `"withheld (all 3 pilot withheld) → pilot PASSES"` expects `pass=true` with the comment *"withheld is valid product outcome"*. The `_invalidRun` gate now rejects withheld.

**Fix:** Change the expectation to `expect(result.pass).toBe(false)`, update the comment to reflect the new contract, and add `expect(result.reason).toMatch(/withheld/i)`.

---

### F6 — Update `output-contract-gate.test.ts` canned-envelope assertion [UPDATE_STALE_TEST]

**Failing test:** `tests/unit/output-contract-gate.test.ts` (1 failure)

**Root cause:** `validateOutputContract` now early-exits when it detects the canned sentinel body via `CANNED_NO_ANSWER_LEADS`, returning `{ pass: false, failedAssertions: ["NO_DELIVERY_CANDIDATE"] }` before the A5 check at ~L462 runs.

**Failing assertion:**
```ts
expect(result.failedAssertions).toContain("A5_PUBLICATION_STATE_CANNED_NO_ANSWER")
// actual: ["NO_DELIVERY_CANDIDATE"]
```

**Fix:** Change the assertion to:
```ts
expect(result.failedAssertions).toContain("NO_DELIVERY_CANDIDATE");
```

---

### F7 — Update `qa-1280-fixes.test.ts` canned-envelope A2 assertion [UPDATE_STALE_TEST]

**Failing test:** `tests/unit/qa-1280-fixes.test.ts` (1 failure — `Task #1436 Fix A` describe block)

**Root cause:** Same early-exit as F6. The test `"canned envelope lead triggers A2 refusal assertion for advisory state"` expects `"A2_ANSWERABLE_PROMPT_REFUSAL"` but the function now returns `"NO_DELIVERY_CANDIDATE"` before the A2 check runs.

**Failing assertion:**
```ts
expect(result.failedAssertions).toContain("A2_ANSWERABLE_PROMPT_REFUSAL")
// actual: ["NO_DELIVERY_CANDIDATE"]
```

**Fix (option A — match new behaviour):** Change to:
```ts
expect(result.failedAssertions).toContain("NO_DELIVERY_CANDIDATE");
```
**Fix (option B — preserve A2 contract):** Move the A2 canned-envelope check in `validateOutputContract` to run before the `NO_DELIVERY_CANDIDATE` early-exit so both assertions are correct.
