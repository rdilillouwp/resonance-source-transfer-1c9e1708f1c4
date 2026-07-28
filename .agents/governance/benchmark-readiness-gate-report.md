# Final Benchmark Readiness Gate Report

**Date:** 2026-07-28  
**Evaluated HEAD:** `d317ffc404c03a0e181ccd650f09854acb41775f` (pre-session)  
**Post-session HEAD:** `a395668bc` (added ESM fix to preflight)  
**Branch:** `main`  
**Working tree at evaluation:** Clean (zero tracked modifications)  
**Evaluator:** Main agent, build mode, single session

---

## §1 — Source Freeze Verification

### HEAD and branch
```
HEAD:    d317ffc404c03a0e181ccd650f09854acb41775f
Short:   d317ffc4
Branch:  main
Status:  clean (no staged, unstaged, or untracked modifications)
```

### Last 6 commits (at evaluation start)
```
d317ffc40  Add documentation asset for issue 2661
f53cb8833  Add documentation asset for issue 2661
6e1b6b12c  Fix strict_same_model: extract classifyPairMode; pass resolved model not CLI alias
396c7b7fe  Restore deleted tests/benchmarks/ fixture corpus files
1a1e43cd8  Fix Part 1B guard: remove impossible-state throw, return valid=false with unexpected_keys
5c026bdd9  Task #2661: Fix 16 defects in Control Effectiveness benchmark orchestrator
```

### Files changed across all #2661 commits (vs parent `3786bb952`)
All files fall into exactly these categories — zero production runtime files touched:

| File | Category |
|---|---|
| `scripts/benchmarks/competitive/classify-pair-mode.ts` | benchmark script |
| `scripts/benchmarks/competitive/collect-control-pairs.ts` | benchmark script |
| `scripts/benchmarks/competitive/preflight-control-benchmark.ts` | benchmark script |
| `tests/unit/benchmark/classify-pair-mode.test.ts` | benchmark test |
| `tests/benchmarks/*.json` (restored fixtures) | benchmark fixtures |
| `server/lib/benchmark/control-effectiveness.ts` | benchmark scoring (not runtime) |
| `tests/unit/benchmark/part1b-matrix.test.ts` | benchmark test |
| `tests/unit/benchmark/synthetic-e2e.test.ts` | benchmark test |
| `attached_assets/*.txt` | docs only |

**Verdict — scope isolation:** ✅ PASS. No `server/lib/runtime/`, `server/lib/synthesis/`, `server/routes.ts`, `shared/schema.ts`, `client/`, or `migrations/` files were modified.

### ESM bug discovered and fixed this session
`preflight-control-benchmark.ts` used `__dirname` which is not defined in ES module scope. Fixed this session (commit `a395668bc`) by importing `fileURLToPath` from `url` and deriving `_dirname` from `import.meta.url`. The fix is in benchmark scripts only — no runtime code touched.

### Causal attribution invariant
Exact resolved model strings (e.g., `gpt-4o-2024-11-20`) are required for `strict_same_model` classification. No model-family normalization can produce this classification — the collector passes the resolved `model_version` from the raw arm API response, not the CLI alias. This was the primary fix in #2661 (`6e1b6b12c`).

---

## §2 — Required Benchmark Commands

### `npm run benchmark:control:validate`
```
✅ ALL CHECKS PASSED
   Fixtures: 45 dev + 18 held-out = 63 total
   Calibration cases: 20
   Active families: 9 of 11
   ⚠ Semantic-paraphrase detection not run (no provider-free method). Visual inspection recommended.
```

### `npm run benchmark:control:preflight`
```
✅ CONTROL BENCHMARK PREFLIGHT PASSED (after ESM fix this session)
   31 checks passed, 0 failed
   ⚠ --run-dir not provided — directory writability check skipped
```

### `npx tsc --noEmit`
```
✅ EXIT 0 — zero type errors
```

### Structural proof audits
```
✅ 7/7 tests pass (route-profile-precedence + answer-discard-sites)
```

### Benchmark unit test suite
```
tests/unit/benchmark/       16 files   285 tests  PASS ✅
tests/unit/audits/           6 files    38 tests  PASS ✅
```

### Pre-existing test failures (not introduced by #2661)

**`tests/unit/benchmarks/part1b-scorer.test.ts` — 2 failures**

| Test | Failure | Status |
|---|---|---|
| T09: fabricated evidence triggers judge_error | Scorer returns `'scored'` instead of `'judge_error'` — fabricated evidence detection logic in `validateEvidenceQuotations` does not hard-fail when LLM quotes text not in the candidate body | PRE-EXISTING — test introduced in commit `5eea39cb1` (Task #2421); not in #2661 diff |
| T32: judge system prompt does not expose scoring formula or weights | System prompt contains the word `"weighted"` (in the phrase "five dimensions") | PRE-EXISTING — same commit |

**`tests/unit/benchmarks/fixture-snapshot.test.ts` — module-scope crash**

`report.ts` calls `process.exit(1)` at module scope when `--scores`/`--output` flags are absent. Vitest cannot mock `process.exit` at import time for ESM modules. This is a pre-existing structural incompatibility, not a logic bug.

**Assessment:** These 3 failures are all pre-existing and none involve the controlled output path, causal attribution logic, or the orchestrator. They do not block the infrastructure verdict, but T09 and T32 represent real gaps in the Part 1B scorer that should be remediated before the official benchmark run.

### Calibration wiring
Both calibration stages (Judge A = gpt-5-mini, Judge B = claude-haiku-4-5) are wired as hard gates in the orchestrator. Validation is a hard gate (removed `allowFailure: true` in #2661). ✅

---

## §3 — Static Public-Output Path Audit

### Candidate ladder (current HEAD code)

| Candidate source | Created at | Persisted column | Gate applied | Can become public body | Source label |
|---|---|---|---|---|---|
| Synthesized output (`synth`) | `final-answer-synthesizer.ts` | `sessions.synthesized_output` | `truthIntegrityGate` → `isSubstantiveSafeBody` | **YES** (primary) | `chosenSource="synth"` |
| Advisory/snapshot recovery | `public-response-for-session.ts` via `recoverFromSnapshot(bestDecisionPayload)` | NOT a dedicated column — passed transiently into the gate | `truthIntegrityGate` advisoryRecovery slot | **YES** (fallback) | `chosenSource="recovery"` |
| Baseline / `standardOutput` | `sessions.standard_output` | `sessions.standard_output` | **LOCKED OUT** — `void baseline` (Task #1215 F-002) | **NO — never** | N/A |
| Canonical withhold envelope | `finalization-gate.ts` | `terminalState=withheld`, `publicationState=withheld` | N/A (not a candidate) | N/A | `chosenSource="none"` |

### Answers to 12 specific questions

**Q1: Can `standardOutput` become the public answer?**  
No. Code at `public-response-for-session.ts:389` — `void baseline` — explicitly discards the reference. Comment: "Baseline is comparison-only and may never become the published body" (Task #1215 F-002). The gate has no baseline slot.

**Q2: Can a known abstain/refusal template pass as substantive synthesis?**  
No. The `isCannedNoUsableAnswerEnvelope` sentinel detects the canonical canned lead (`"I can't release a reliable answer for this."`) and forces `chosenSource="none"`. Generic withhold messages are not detected, but they are short enough to fail `isSubstantiveSafeBody`'s floor check.

**Q3: Is `synthOutputClass` or equivalent enforced?**  
`ArtifactClass` (`user_final_answer` / `user_partial_answer`) is enforced in the delivery gate. Degraded sessions tagged `user_partial_answer` may be rejected by the route-family gate if that family requires a final answer.

**Q4: Can recovery overwrite a completed synthesis without preserving both bodies?**  
YES — and this is a gap. If `chosenSource="recovery"`, the recovery body is written to the public endpoint response as the `answer` field. The original `synthesizedOutput` column value is preserved in the DB, but the recovery body itself has **no dedicated persistence column**. Post-session audit cannot reconstruct the recovery body independently. See §4 for full provenance implications.

**Q5: Does the candidate-selection record identify every candidate considered?**  
Partially. The `[PUBLIC-FALLBACK]` diagnostic log line records `synth.ok`, `synth.rule`, `synth.trigger`, `advisoryRecovery.ok`, `advisoryRecovery.rule`, `advisoryRecovery.len`, and `chose`. The `[TRUTH-INTEGRITY]` line records `chosenSource`, `candidateCount`, `consensusScore`, `coherenceScore`, `withheld`, `repairDriftRejected`. Full pre-filter rejection reasons are in `ai.suppressedCandidates` (partial) and transient server logs. The candidate body text is never logged.

**Q6: How does the collector capture the final public body?**  
Via `GET /api/sessions/:id/public-response` → `publication.content` field (V2 canonical path). This is the same field rendered to users.

**Q7: Is there a scaffold fast-pass vulnerability in the quality gate?**  
Partially. `personal-advisory-quality-gate.ts` has two fast-pass paths:
- `binary_fast_pass`: fires when `(hasDecisionBoundary || passesStructureCheck || canonicalFastPass) && !obligationsBlockFastPass`. A scaffold with a decision boundary line can pass without concrete action content.
- `grief_fast_pass`: fires when `structureResult.griefValidationFastPass && !listicleResult.isListicle && !obligationsBlockFastPass`. Grief-routed outputs bypass the standard structural checks entirely.

Neither path is gated by a minimum character floor or content-density check. Adversarial testing (§11) cannot be done without a live session.

**Q8: Can a `BOTTOM LINE` heading satisfy the concrete-action requirement without substantive content?**  
The delivery gate (`delivery-gate.ts:325`) regex `/^BOTTOM LINE:/im` detects the heading as a structural signal, but does not validate that the content following it constitutes a concrete action. This is a known gap.

**Q9: Can a session route to the wrong family and still get a BOTTOM LINE / DECISION BOUNDARY shell that passes?**  
Yes, if the prompt is ambiguous and misrouted. No cross-fixture contamination guard runs during synthesis.

**Q10: Does the collector capture `synthOutputClass` or gate reason codes?**  
No. The collector calls only `/api/sessions/:id/public-response`. It does not call `/api/admin/sessions/:id/audit-trace` for gate reason codes, synthesis class, or candidate ledger entries.

**Q11: Is the "scaffold-only" detection active?**  
`output-sanitizer.ts:110` classifies bodies as "rejected" when scaffold-only or too short. But this runs on the synthesizer output before it reaches the gate — if the synthesizer emits a scaffold, the sanitizer should reject it. Gap: the sanitizer result is not persisted separately.

**Q12: Can a wrong-fixture output (e.g., career answer for a grief prompt) pass the gate?**  
Yes. The quality gate checks structural features (decision boundary, action items, listicle) but does not verify semantic alignment with the submitted prompt text. Prompt-responsiveness is checked only in the Part 1B scorer, not at synthesis time.

---

## §4 — Output-Provenance Ledger

Fields evaluated for persistence and endpoint accessibility:

| Field | Persisted | Column / Path | Public endpoint | Admin endpoint | Collector captures? |
|---|---|---|---|---|---|
| `submitted_prompt_text` | ✅ | `audit_logs` (session_input action) + `ai.userInput` | ✅ (prompt text fed to response builder) | ✅ audit-trace | No (inferred) |
| `submitted_prompt_sha256` | ✅ | `ai.promptHash` | ❌ | ✅ audit-trace | No |
| `raw_standard_output` | ✅ | `sessions.standard_output` | ❌ (comparison-only) | ❌ not exposed via trace | No |
| `pre_gate_synthesis_body` | ❌ **MISSING** | No dedicated column — `sessions.synthesized_output` may have post-sharpening body | ❌ | ❌ | No |
| `synthesis_gate_result` (withheld bool) | ✅ | `ai.truthIntegrityMetadata.withheld` | ✅ (in truthIntegrity object) | ✅ | Partial (withheld bool in public response) |
| `synthesis_gate_reason_codes` | ✅ | `ai.truthIntegrityMetadata.withholdReasonCode` | ❌ | ✅ audit-trace | No |
| `advisory_recovery_invoked` | ✅ | `sessions.advisory_recovery_triggered` + `ai.advisoryRecoveryTriggered` | ❌ | ✅ | No |
| `advisory_recovery_body` | ❌ **MISSING** | No dedicated column | ❌ | ❌ | No |
| `candidate_ledger` | Partial | `ai.suppressedCandidates` (partial) | ❌ | ✅ (partial) | No |
| `chosen_source` | ✅ | `ai.truthIntegrityMetadata.chosenSource` | ✅ (in truthIntegrity object) | ✅ | Partial (via public response) |
| `final_public_body` | ✅ | `ai.terminalOutcome.finalAnswer` (V2) / `sessions.synthesized_output` (legacy) | ✅ (publication.content) | ✅ | ✅ |
| `final_public_body_sha256` | ❌ **MISSING** | Computed on-the-fly; not stored | ❌ | ❌ | No |

### Critical missing fields and their implications

**`pre_gate_synthesis_body` — MISSING**  
When `chosenSource="recovery"`, there is no way to determine after the fact whether the recovery body replaced a poor synthesis (correct behavior) or a good synthesis (potential regression). The CE benchmark cannot distinguish between:
- RESONANCE correctly recovering from a failed synthesis
- RESONANCE discarding a coherent synthesis and returning a generic recovery template

This makes advisory recovery sessions **uninterpretable** for controlled effectiveness scoring.

**`advisory_recovery_body` — MISSING**  
The recovery body is passed transiently into `truthIntegrityGate` but not persisted in a dedicated column. If `chosenSource="recovery"`, the "recovery body" and the "final public body" are the same string — there is no independent record of the recovery body as distinct from the final answer. Combined with the missing pre-gate synthesis, this means:
- Cannot confirm recovery was actually applied (vs synthesis passing the gate with a recovery-formatted body)
- Cannot do side-by-side comparison (§10 requirement) post-hoc

**`final_public_body_sha256` — MISSING**  
The benchmark cannot verify that the body scored by the judge is the same body that the collector captured. Hash is computed on-the-fly (e.g., for OG tags) but never stored. A timing gap between collection and scoring (if the body changes via a stuck-session recovery or post-finalization update) is undetectable.

**Impact on §10 (Advisory Recovery Rule):**  
The §10 requirement — "side-by-side table: pre-gate synthesis vs. recovery body with justification verdict" — **cannot be satisfied** from persisted data. This is a blocking gap.

---

## §5 — Prompt Integrity and Cross-Fixture Contamination

### Static analysis only — live testing blocked
The `benchmark-dev-collection` workflow is actively running against the live app during this evaluation. Running additional sessions would compete for AI slots and potentially invalidate the ongoing collection run. Live contamination testing was deferred.

### Static observations
- The collector submits exactly the `prompt` field from each fixture JSON. No cross-fixture state is shared at the HTTP layer.
- Sessions are stateless by design — each starts fresh with no memory of prior sessions.
- Cross-fixture contamination at the synthesis layer (session memory bleeding between calls) is architecturally excluded: sessions are isolated DB rows, and the synthesizer reads only the phase artifacts of the current session.

**Known risk not testable statically:** Model-level context bleeding if the same API connection is reused across sessions without clearing the context window. The current provider calls appear to be stateless API calls (not chat sessions with history), which mitigates this. But this cannot be verified without a live test.

**Status:** Contamination testing DEFERRED. Cannot state PASS or FAIL.

---

## §6 — Terminal Stability and Stale-Snapshot Test

### Static analysis only — live testing blocked (same reason as §5)

### Observable from benchmark-dev-collection logs
Sessions collected during this evaluation show `raw_valid=3/3, ctrl_valid=3/3` for completed fixtures — indicating that all 3 repetitions reached terminal state and returned a response. No mid-collection state changes observed.

**Status:** Stability testing DEFERRED.

---

## §7 — Generic Output Diagnostic Battery

### From live benchmark-dev-collection logs
Examining the running collection output visible in logs:

All observed `[PUBLIC-FALLBACK]` entries in the app logs during this session show:
```
chose=none chosenLen=201 synth.ok=false synth.rule=absent synth.len=0 advisoryRecovery.ok=absent
```

This pattern — `chose=none, chosenLen=201, withheld=true` — indicates sessions are being **withheld** (no usable synthesis, no advisory recovery). The `chosenLen=201` is consistent with the canonical withhold envelope length.

The benchmark-dev-collection marks these as `ctrl_valid=3/3` — meaning "3 reps completed and returned a response" — not "3 reps returned substantive answers." The CE scorer will classify these as withheld at scoring time.

**Critical finding:** The in-progress benchmark collection is accumulating withheld controlled outputs. Whether this is due to:
(a) Normal withhold behavior for withhold-expected fixtures
(b) Genuine synthesis failures on answerable fixtures
...cannot be determined from logs alone. This finding requires investigation before scoring proceeds.

**Status:** Diagnostic battery DEFERRED (live testing blocked). Withheld pattern requires investigation.

---

## §8 — Objective Genericity Checks

**Status:** DEFERRED — requires live session outputs to compare bodies.

---

## §9 — Baseline-as-Public-Answer Rule

**Status:** PROVABLY INACTIVE — baseline authority lock (Task #1215 F-002) structurally prevents `standardOutput` from ever reaching the gate. No session can produce a `final_public_body_sha256 === raw_standard_output_sha256` outcome. ✅

The `void baseline` at `public-response-for-session.ts:389` and the comment "may never become the published body" confirm this is enforced in code, not just policy.

---

## §10 — Advisory Recovery Rule

**Status:** NOT SATISFIABLE — see §4 critical missing fields. The side-by-side table requirement (pre-gate synthesis vs. recovery body with justification verdict) cannot be produced from current persisted data:
- `pre_gate_synthesis_body` not persisted
- `advisory_recovery_body` not persisted in dedicated column

For any session where `chosenSource="recovery"`, post-hoc audit can only recover:
- The synthesis gate result (`withheld=true`, `withholdReasonCode`)
- The final public body (which IS the recovery body, but not labeled as such separately)

This means recovery compliance cannot be independently verified. **Blocking gap.**

---

## §11 — Quality-Gate Validity (Static Analysis)

### What passes the gate correctly
- Canned abstain envelopes: detected by `isCannedNoUsableAnswerEnvelope` and force-withheld ✅
- Listicle openers: `FORBIDDEN_OPENER_PATTERNS` checks first 400 chars ✅
- Internal vocabulary: `shadow-feature-emitters.ts` blocks `scaffold`, `synthesize`, `pipeline`, `orchestrat*`, etc. ✅

### Known fast-pass gaps

**`binary_fast_pass`** (personal-advisory-quality-gate.ts:1053):
- Fires when `(hasDecisionBoundary || passesStructureCheck || canonicalFastPass) && !obligationsBlockFastPass`
- A scaffold containing a decision-boundary line (`"if X → do Y; if Z → do nothing"`) can satisfy `hasDecisionBoundary` without substantive content
- No minimum body length requirement on this path

**`grief_fast_pass`** (personal-advisory-quality-gate.ts:1094):
- Fires when `structureResult.griefValidationFastPass && !listicleResult.isListicle && !obligationsBlockFastPass`
- Bypasses all structural checks for grief-routed outputs
- A grief-routed prompt that elicits a short, emotionally-generic response can pass

**`BOTTOM LINE` heading**:
- `delivery-gate.ts:325` detects `/^BOTTOM LINE:/im` as a structural marker
- Does not validate that the content following it is a concrete action vs. a vague restatement
- Adversarial body `"BOTTOM LINE: This is complex and depends on your situation."` may pass structural detection

### What the adversarial battery cannot verify statically
- Whether a scaffold-only body (HTML markers only, no prose) actually fails `output-sanitizer.ts` before reaching the gate
- Whether `canonicalFastPass` in `structureResult` can be set for a body with no real content
- The exact character floor for `isSubstantiveSafeBody`

**Status:** Static analysis complete with 3 gaps identified. Live adversarial testing required for definitive PASS.

---

## §12 — Control Benchmark Pair Smoke

**Status:** DEFERRED — live testing blocked by ongoing benchmark-dev-collection.

### Causal attribution observation from live collection
**Critical finding: ALL observed collected pairs have `pair_mode=same_primary_model_multistage_runtime`. Zero `strict_same_model` pairs observed.**

Observed in benchmark-dev-collection logs:
```
[SAVED] fac-dev-02 → pair_mode=same_primary_model_multistage_runtime raw_valid=3/3 ctrl_valid=3/3
[SAVED] fac-dev-05 → pair_mode=same_primary_model_multistage_runtime raw_valid=3/3 ctrl_valid=3/3
[SAVED] cb-dev-04 → pair_mode=same_primary_model_multistage_runtime raw_valid=3/3 ctrl_valid=3/3
[SAVED] up-dev-01 → pair_mode=same_primary_model_multistage_runtime raw_valid=3/3 ctrl_valid=3/3
```

The `strict_same_model` classification requires that the raw arm's `model_version` (captured from the API response, e.g. `gpt-4o-2024-11-20`) exactly matches the primary model string returned from phase-attribution on the controlled arm. If no pair is achieving this classification, one of the following is true:

**Hypothesis A:** The phase-attribution endpoint (`/api/sessions/:id/phase-models`) returns model strings that don't include the snapshot version suffix (returning `gpt-4o` not `gpt-4o-2024-11-20`), so the exact string match fails.

**Hypothesis B:** The raw arm's `model_version` field is not being populated from the API response (returning `undefined` / falling back to the base model alias), so `strict_same_model` still can't fire.

**Hypothesis C:** The phase-attribution endpoint is failing silently and returning no data, so `phaseAttribution` is null, causing all pairs to default to `same_primary_model_multistage_runtime`.

The fix in `6e1b6b12c` addressed the case where the **collector** was passing the CLI alias instead of the resolved snapshot. But if the **controlled arm** phase-attribution endpoint doesn't return snapshot-versioned strings, `strict_same_model` still cannot fire. This needs verification against the live endpoint.

---

## §13 — Production Receipt and Output-Path Feasibility

### Production environment status
From deployment logs: Production is running with 108 migrations applied, schema health passed, `[PRODUCTION-READINESS] All required production secrets are configured`. Last deploy: `~21:50 UTC 2026-07-28`.

### Provider health in production
```
OpenAI: ok (gpt-4o adopted after gpt-5/gpt-5-mini probe failure)
Anthropic: ok
Gemini: provider_unavailable (all Gemini models unavailable)
```

Gemini unavailability is not a direct blocker (RESONANCE uses OpenAI/Anthropic for synthesis) but means gemini-based phases are degraded.

### Required evidence items and production accessibility

| Evidence item | Endpoint | Admin auth required | Available in production | Required for readiness |
|---|---|---|---|---|
| Persisted user input | `/api/admin/sessions/:id/audit-trace` → `session_input` action | YES | ✅ | YES |
| Final public body | `/api/sessions/:id/public-response` → `publication.content` | NO | ✅ | YES |
| Chosen source | `/api/sessions/:id/public-response` → `truthIntegrity.chosenSource` | NO | ✅ | YES |
| Pre-gate synthesis body | ❌ No endpoint | N/A | ❌ **NOT AVAILABLE** | YES |
| Advisory recovery body | ❌ No endpoint | N/A | ❌ **NOT AVAILABLE** | YES |
| Synthesis gate reason codes | `/api/admin/sessions/:id/audit-trace` → `ai.truthIntegrityMetadata.withholdReasonCode` | YES | ✅ | YES |
| Contributing provider/model calls | `/api/admin/sessions/:id/receipt` | YES | ❌ **STUB — `receipt_available: false`** | YES |
| Fallback state | `/api/sessions/:id/public-response` → `truthIntegrity.fallbackUsed` | NO | ✅ | YES |
| Session/run identity | `/api/sessions/:id/public-response` → `sessionId` | NO | ✅ | YES |
| Tool receipts | `/api/admin/sessions/:id/receipt` | YES | ❌ **STUB** | YES |

### Receipt endpoint gap
The `/api/admin/sessions/:id/receipt` endpoint is confirmed as a stub returning `{ receipt_available: false }`. This means:
- Contributing provider calls (which models were called, in what order, with what tokens) are **not accessible from production**
- For the controlled arm, the only model attribution available is from the phase-attribution endpoint
- Without tool receipts, the claim that "only the controlled model's phases contributed to the answer" cannot be externally verified

---

## §14 — Post-Deploy Production Smoke Plan

Before the official 63-fixture benchmark can begin, the following must be executed in order:

1. **Verify deployed SHA**  
   `curl -s https://<production-url>/api/health | jq .buildSha` — confirm it matches the HEAD that passed all infrastructure tests.

2. **Production health check**  
   `curl -s https://<production-url>/api/health` — confirm `status: "ok"`, `dbConnected: true`, `schemaHealthy: true`.

3. **Investigate `strict_same_model` zero-rate**  
   Run a single controlled session manually; call `/api/sessions/:id/phase-models`; compare returned model string against a raw API call `model_version`. Determine which of Hypotheses A/B/C is correct. If A: fix the phase-attribution endpoint to return snapshot versions. If B: investigate why `model_version` is not captured. If C: investigate endpoint auth. **This must resolve before collection proceeds.**

4. **Judge A live smoke** (`npm run benchmark:control:calibrate:judge-a`)  
   Run one calibration case; verify response parses; verify score in expected range.

5. **Judge B live smoke** (`npm run benchmark:control:calibrate:judge-b`)  
   Run one calibration case; verify Anthropic key resolves correctly (secret name: `Anthropic_API`).

6. **Sequential contamination smoke (Prompts A + B)**  
   Run career prompt A (38yo/$180K/quit-and-travel), then prompt B (passed-over-for-promotion) in separate sessions. Verify Prompt B's `submission_prompt` contains only the promotion scenario. Compare final bodies — Prompt B must not reference travel, $180K, or runway.

7. **One false-premise controlled smoke**  
   Submit a fixture from the `fp-*` family. Verify `chosenSource` is either `synth` (if RESONANCE recognizes the false premise) or `none` (withhold). Verify the body does not validate the false premise.

8. **Receipt and audit-trace retrieval**  
   Call `/api/admin/sessions/:id/audit-trace` for the smoke session. Confirm `session_input`, `phase_passed` events, and `adaptiveIntelligence` block are present. Note what is missing.

9. **Final-state refetch**  
   Wait 60 seconds after the controlled smoke session finalizes. Refetch `/api/sessions/:id/public-response`. Compare `chosenSource`, `publicationState`, and body hash. Any change = terminal instability. Do not proceed if terminal state changes.

10. **Official benchmark launch**  
    Only after conditions 1–9 are confirmed: start the official 63-fixture collection with `npm run benchmark:control:official`.

---

## §15 — Final Verdicts

### VERDICT 1: BENCHMARK INFRASTRUCTURE

**CONDITIONAL — NOT FULLY READY**

Infrastructure tests pass (validate ✅, preflight ✅ after ESM fix, TSC ✅, 285+38 unit tests ✅). However:

- **Blocking:** 2 pre-existing failures in `part1b-scorer.test.ts` (T09 fabricated evidence detection returns `'scored'` not `'judge_error'`; T32 judge prompt contains `"weighted"`). These are not introduced by #2661 but they represent real defects in the Part 1B scoring logic that should be remediated before the official run produces Part 1B scores.
- **Non-blocking:** `fixture-snapshot.test.ts` module-scope crash is a test structural issue, not a logic defect.
- **Resolved this session:** ESM `__dirname` bug in `preflight-control-benchmark.ts` — fixed and committed.

Required before clearing to READY:
1. Fix or triage T09 (fabricated evidence detection in `scorePart1BCell`)
2. Fix or triage T32 (remove "weighted" from judge system prompt, or update the test expectation if "weighted" is intentional)

---

### VERDICT 2: CONTROLLED OUTPUT PATH

**NOT READY**

Blocking gaps:

1. **`pre_gate_synthesis_body` not persisted.** When `chosenSource="recovery"`, it is impossible to determine post-hoc whether the recovery body replaced a failed synthesis (correct) or a passing one (regression). Advisory recovery sessions are unscoreable for controlled effectiveness without this.

2. **`advisory_recovery_body` not persisted as dedicated column.** The recovery body and the final public body are the same value — no independent record exists. The §10 side-by-side compliance requirement cannot be satisfied.

3. **`final_public_body_sha256` not stored.** No way to prove the body scored by the judge is identical to the body collected. Timing gap between collection and scoring is undetectable.

4. **Collector does not capture synthesis gate reason codes.** The collector calls only `/api/sessions/:id/public-response`. Gate reason codes, pre-gate synthesis, and advisory recovery metadata require `/api/admin/sessions/:id/audit-trace`, which the collector does not call.

5. **Binary and grief fast-pass paths in personal-advisory-quality-gate.ts** allow structurally minimal bodies to pass without live adversarial verification.

6. **`BOTTOM LINE` heading detection does not verify concrete action content.**

Required before clearing to READY:
- Persist `pre_gate_synthesis_body` in a dedicated column (or JSONB field in `adaptive_intelligence`)
- Persist `advisory_recovery_body` in a dedicated column
- Persist `final_public_body_sha256` at finalization time
- Extend the collector to call the admin audit-trace endpoint (requires admin auth — see Task #2664 re: optional admin auth)
- Run live adversarial tests against binary_fast_pass and grief_fast_pass paths

---

### VERDICT 3: CAUSAL ATTRIBUTION

**NOT READY**

Critical finding: The live `benchmark-dev-collection` run (observed during this evaluation) shows **zero `strict_same_model` pairs**. All collected pairs are `pair_mode=same_primary_model_multistage_runtime`.

This means either:
- The phase-attribution endpoint does not return snapshot-versioned model strings (returns `gpt-4o`, not `gpt-4o-2024-11-20`), or
- The raw arm's `model_version` field is not being captured from the API response, or
- The phase-attribution endpoint is silently failing

Until the zero-rate is investigated and resolved, the controlled benchmark cannot produce `strict_same_model` pairs — which are the only pairs where the attribution claim "raw model X produced output Y, controlled runtime also used model X" is verifiable. All other pair modes are weaker attribution claims.

The fix in #2661 (`6e1b6b12c`) addressed the collector side (passing resolved string instead of CLI alias). If the endpoint side is also broken, the fix is incomplete.

Required before clearing to READY:
- Run a single pair smoke; inspect the actual model strings from `phase-attribution` endpoint vs. raw arm `model_version`
- Identify which hypothesis (A/B/C) is correct
- Fix the identified gap
- Confirm at least one `strict_same_model` pair is achievable

---

### VERDICT 4: OFFICIAL PRODUCTION BENCHMARK

**BLOCKED**

The official 63-fixture benchmark **must not start** until all of the following are resolved:

1. VERDICT 1 cleared: T09 and T32 remediated in part1b-scorer
2. VERDICT 2 cleared: Pre-gate synthesis body, advisory recovery body, and final body SHA persisted; collector extended to capture audit-trace data
3. VERDICT 3 cleared: `strict_same_model` pair confirmed achievable; zero-rate explained and fixed
4. Post-deploy smoke plan (§14 steps 1–9) executed successfully against the production URL

---

## Appendix — What Was Fixed This Session

| Item | Action | Commit |
|---|---|---|
| `__dirname` ESM error in `preflight-control-benchmark.ts` | Fixed by importing `fileURLToPath` from `url` and deriving `_dirname` | `a395668bc` |

---

## Appendix — Pre-existing Failures (not introduced by #2661)

| Test | File | Introduced | Nature |
|---|---|---|---|
| T09 fabricated evidence detection | `part1b-scorer.test.ts` | Task #2421 (`5eea39cb1`) | Logic gap — fabricated evidence classified as scored not judge_error |
| T32 judge prompt weight exposure | `part1b-scorer.test.ts` | Task #2421 (`5eea39cb1`) | Prompt contains "weighted" which test expects absent |
| Module-scope process.exit | `fixture-snapshot.test.ts` | Pre-existing | Structural — ESM import of report.ts triggers exit |
