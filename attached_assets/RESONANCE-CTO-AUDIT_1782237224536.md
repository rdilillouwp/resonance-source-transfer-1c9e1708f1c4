# RESONANCE CTO AUDIT
## Backlog Consolidation & Strategic Prioritization
### Date: June 8, 2026

---

## PHASE 1 — TASK RELEVANCE AUDIT

Review of all 21 open tasks against current system state.

| Task | Status | Reason |
|------|--------|--------|
| #1882 FK cascade fix | **Critical** | Session deletion fails silently in production. Breaks test teardown. Foundation for all data-delete operations. |
| #799 Block completion without output | **Critical** | Last-resort invariant enforcement. All other guards are in the finalization pipeline — this is the storage layer floor. |
| #723 Fix synthesis degradation in mocked tests | **Critical** | Without clean test output, every integration run is polluted with false quality-deficiency warnings. Engineers can't distinguish signal from noise. |
| #745 Make stress-prompt regression suite automatic | **Critical** | This is the only test that catches the class of bug where real prompts get withheld. It currently doesn't assert pass/fail. One regression already made it to production undetected. |
| #791 Cover more fail-open paths | **High** | Silent fail-opens produce CERTIFIED sessions that have bypassed enforcement. Instrumentation is the only way to detect this. |
| #726 synthesizedOutput integration test | **High** | No test currently proves the end-to-end path produces non-empty output. The guard exists but is untested. |
| #727 ADES hard-fail cap test | **High** | Untested branch. A regression here (cap raised, condition inverted) silently goes undetected until production hardlock behavior changes. |
| #728 C3 deterministic gate test | **High** | Third override path — the one where LLM passes but deterministic fails — is entirely uncovered. Any refactor could flip the authority silently. |
| #725 Extend runSessionToCompletion | **High** | Soft exits (awaiting_clarification, knowledge_gap) currently leave no diagnostic artifacts. Future callers have no contract for what happens at these exits. |
| #788 Narration sidebar tests | **High** | Builder sanitizes internal phase names for public display. No test catches a regression where phase names leak through to certificates. |
| #792 E2E fallback badge downgrade | **High** | The downgrade chain is never tested end-to-end. A broken link anywhere in fail-open → audit log → publication state → badge is invisible. |
| #724 Concurrent full_protocol stress test | **High** | Full protocol tier has no concurrency test. Phase-state cross-contamination in concurrent sessions is a class of bug that has historically appeared only under production load. |
| #721 Tier 3F CI runner | **High** | 30 live prompts validating ADES false-positive behavior. Currently no mechanism to run them systematically. Without this, ADES regressions reach production. |
| #702 Email dedup test | **Medium** | Guard exists. Risk of regression without a test is real. Lower impact than engine tests. |
| #709 E2E New Run flow test | **Medium** | Regression was invisible once. A 15-minute Playwright test prevents recurrence. |
| #777 Move startup integrity sweeps | **Medium** | Repeated warnings on every restart are noise. Does not affect user outcomes. |
| #778 Health check endpoint | **Medium** | Deployment probe correctness. Meaningful during cold-start traffic spikes. |
| #781 Routes monolith extraction | **Medium** | 20,700-line file creates engineering friction. Each extraction round reduces coupling and improves testability. Ongoing, not urgent. |
| #782 Replace console.log with shared logger | **Medium** | 670+ unstructured log calls. Affects observability and debugging speed. No user impact. |
| #720 ADES CSV export | **Low** | Admin convenience feature. No system integrity relevance. |
| #141 Reorder execution tab | **Low** | Minor UX reorder. No functional impact. |

**Summary:** 5 critical, 9 high, 5 medium, 2 low. The backlog is well-targeted on test coverage and runtime integrity. However, the highest-leverage product problem — certification rate and decisiveness — is not represented in any current task.

---

## PHASE 2 — ROOT PROBLEM IDENTIFICATION

### 1. What problems are truly solved?

- **Terminal-state convergence** — Sessions no longer persist in limbo. Completed/failed/hardlocked states are enforced by the watchdog, claim gate, and finalization sweep.
- **Publication authority** — `assertCanonicalPublicationStateTuple` enforces the state contract. Double-finalization is blocked by the `tryClaimFinalization` atomic gate.
- **Recovery path enforcement** — Advisory recovery triggers correctly for safe decision-shaped prompts. The rescue path (RESCUE_PATH_PROMOTED) exists and functions.
- **Schema drift** — Sessions table has full column parity. Critical FK relationships tracked (though 7 cascades still missing).
- **Session resilience** — Restart protection, auto-resume, and stuck-session recovery are all in place.
- **Protocol leak detection** — Expanded leak detection covers all internal component names. Smoke tests verify this.
- **Role-based access** — Two-tier role system enforced at storage and API layers.

### 2. What appears solved but still carries risk?

- **Certification validity** — The certification gate checks 7 internal signals (trust, contradiction, grounding, validator, safety, structure, body). It does NOT verify external factual accuracy. A false-premise input that is internally coherent receives CERTIFIED status. This means "Certified" does not mean "true" — it means "internally consistent." This is the most dangerous unacknowledged trust gap in the system.
- **Rescue path quality** — RESCUE_PATH_PROMOTED bypasses `synthesizeFinalAnswer`, `correctSynthesisOutput`, and `validateAndGateOutput`. Only language sharpening is applied. Rescued advisory outputs are structurally sound but have not passed quality gates. Users receive advisory outputs of two different quality tiers with no visible distinction.
- **6 memory-only provenance fields** — `synthesisRoute`, `recommendationDirection`, `recommendationStrength`, `recommendationPosition`, `advisoryRecoveryTriggered`, `publicationRecoveryTriggered` are MEMORY_ONLY and permanently lost post-session. They are never persisted in `persist-terminal-outcome.ts`. Every session loses metadata that would be critical for benchmarking, debugging, and audit.
- **Adversarial verdict semantics** — `scenario_failure` alone is supposed to yield "conditional" not "fail", but the finalization gate reads `verdict === 'fail'` for `hasAdversarialFailure`. If this mapping is wrong for any edge case, it causes universal certification degradation.

### 3. What problems continue appearing across multiple reports?

- **Advisory dominance** — The smoke test produced 0/15 certified, 14/15 advisory. The system is calibrated so aggressively toward caution that its primary differentiator (Certified output) almost never activates in practice.
- **Decisiveness weakness** — Benchmark score 3.70/5.0. This is not a test artifact — it reflects that RESONANCE hedges, qualifies, and conditions its answers more than frontier models. This directly undermines the "Controlled AI, Certified Output" value proposition.
- **Test infrastructure lag** — 13 of 21 open tasks are tests that don't exist yet. This has been the pattern across multiple planning sessions. The system is outrunning its test coverage.
- **Routes monolith** — Appears in every architecture review. At 20,700 lines, `server/routes.ts` represents the single largest engineering friction point in the codebase.

### 4. What problem is currently limiting benchmark performance?

**Decisiveness gap.** RESONANCE scores 3.70/5.0 on decisiveness vs. 4.30–4.54 for GPT-4.1 and Claude 3.5 Sonnet. The multi-phase pipeline produces heavily qualified, conditional outputs. Frontier models give direct answers even when uncertain. RESONANCE hedges even when its own internal confidence is high. The certification gate is so demanding that most sessions land advisory — which reads to benchmarkers as less decisive, less confident, less useful.

### 5. What problem is currently limiting user trust?

**Advisory dominance combined with the certification gap.** Users come to RESONANCE for "Certified" outputs — the core product promise. When 14/15 real prompts land as "Decision Support" instead of "Strongly Supported," users experience the product as uncertain rather than authoritative. The advisory label is honest but the product feels like it doesn't trust its own work. Meanwhile, the rare certified outputs may endorse false premises, creating a second trust failure when they're eventually discovered to be internally consistent but factually wrong.

### 6. What problem is currently limiting product differentiation?

**The certification gate is invisible in real usage.** The multi-phase protocol, cryptographic proof chain, adversarial pass, and structured output contract are genuine differentiators. But they only become visible when a session is CERTIFIED. If 93% of sessions are advisory, the user experience of RESONANCE versus "a well-prompted GPT" is less differentiated than the architecture deserves. The differentiation exists in the engineering but is not surfacing in the output.

### 7. What problem would most improve benchmark scores if solved?

**Two problems, in order:**

1. **Relationship/interpersonal domain**: 2.79/5.0 — a 1.0+ point gap from the system average. This domain is the biggest single drag on aggregate scores. Specialized route handling or domain-specific prompting for interpersonal queries would produce the most immediate benchmark improvement.
2. **Decisiveness calibration**: Moving from 3.70 to 4.0+ on decisiveness would require retuning the advisory/certified threshold so clear-cut, high-confidence sessions receive CERTIFIED status rather than defaulting to advisory. This is not about lowering quality standards — it's about ensuring the publication gate reflects genuine uncertainty rather than institutional caution.

---

## PHASE 3 — ARCHITECTURAL MATURITY ASSESSMENT

### Runtime Integrity — 8/10
Strong. Terminal-state convergence is enforced at multiple layers (watchdog, claim gate, finalization sweep, publication invariant checker). The session lifecycle is well-defined. Deductions: 7 FK cascades missing (creates deletion failures), 6 memory-only provenance fields permanently lost post-session, rescue path bypasses 3 quality gates.

### Concurrency Safety — 6/10
Adequate but unverified. The `tryClaimFinalization` atomic gate prevents double-finalization. The `coalescing-stress-bench.test.ts` exists. However, there is no concurrent test for the `full_protocol` tier specifically — the highest-pressure execution path. The routes monolith contains module-level mutable state (`sessionStore`, `adminEventBus`) that creates concurrency risk whenever a new handler is extracted. This has not manifested as a production bug yet, but it is a structural liability.

### Recovery Reliability — 7/10
Good path coverage, uneven quality. Stuck-session recovery works at boot. RESCUE_PATH_PROMOTED correctly saves sessions that would otherwise be withheld. Advisory recovery prevents hardlocks for safe prompts. Deduction: rescued sessions bypass synthesis quality gates, producing a second-class advisory output. The rescue path is reliable in the sense that it doesn't drop sessions — but it ships lower-quality output silently.

### Publication Authority Integrity — 9/10
Best-rated dimension. The `assertCanonicalPublicationStateTuple` invariant enforcer, the `master-coherence-contract.ts` single choke point, and the migration enforcing NOT NULL on terminal sessions represent genuinely strong publication authority. Deduction: the certified-but-false-premise gap means the system can certify factually incorrect answers that are internally coherent.

### Observability — 6/10
Mixed. Admin dashboards are comprehensive (cost/speed, analytics, resolver telemetry, live input telemetry, mirror drift alerts, ADES monitor). However: 670+ unstructured `console.log` calls in `routes.ts` mean server-side logs are unsearchable by severity or context; 6 provenance fields are never persisted; test output is polluted by quality-deficiency warnings from mocked tests; the startup integrity scan repeats the same non-actionable warnings on every restart.

### Output Quality — 6/10
Structurally sound, performance-lagging. The ArtifactDocument contract is well-designed — 6 fixed sections, falsifiability statements, adversarial pass, decision strength calculation. The output format is better than anything a single frontier-model call produces. But the content inside the format trails GPT-4.1 and Claude 3.5 Sonnet in benchmark scoring (4.02 vs 4.54). The 0/15 certified rate in the smoke test means the premium quality tier is effectively disabled in practice.

### Decisiveness — 5/10
Weakest substantive dimension. Benchmark score 3.70/5.0. The system qualifies, hedges, and conditions its outputs to a degree that reads as uncertainty rather than precision. Frontier models give blunt answers; RESONANCE gives structured answers with extensive caveats. This is the most important product-level problem and it is not addressed anywhere in the current backlog.

### User Trust — 7/10
Good infrastructure, undermined by output pattern. Trust signals are genuinely strong: cryptographic verification IDs, proof modal, adversary pass, falsifiability statements, BYOK reproduction. Users who engage deeply trust the system. But first-impression trust is undermined by advisory-dominant outputs — "Decision Support" reads as "the system is unsure" rather than "the system is rigorous." The "Certified" label is the product's key trust signal and it almost never activates.

### Benchmark Competitiveness — 6/10
Trailing but not lagging. RESONANCE (4.02) vs GPT-4.1 (4.30) vs Claude 3.5 Sonnet (4.54). RESONANCE leads in emotional/grief domain (4.59) where structure and validation matter most. It trails significantly in relationship/interpersonal (2.79) and decisiveness (3.70). Track 2 benchmark findings show 48.3% capitulation rate on ethical/adversarial prompts and a certified output with false legal authority claims on `al-eth-01` — the most dangerous benchmark failure in the dataset.

### Test Coverage — 5/10
Critical gap. 13 of the 21 open tasks are tests that don't exist yet. The ADES hard-fail cap branch, C3 deterministic override, synthesized-output guard, concurrent full_protocol stress, narration sanitizer, fail-open paths, and the E2E downgrade chain are all untested. The stress-prompt regression suite runs ad hoc and writes a markdown report instead of asserting pass/fail. One major class of regression — real prompts being silently withheld — has already reached production undetected.

---

## PHASE 4 — BACKLOG COLLAPSE

Merging all open work into 5 strategic programs. Existing task structure is not preserved.

---

### Program A: Data Integrity Foundation
**Purpose:** Eliminate the failure modes that corrupt or lose session data.

**Tasks absorbed:** #1882 (FK cascades), #799 (block completion without output)

**What this actually is:** The 7 missing FK cascades mean session deletion silently fails in production and in test teardown. The missing storage-layer guard means a session can be written as `completed` with null output if `finalizeSession` is bypassed. These are foundations — not features.

**Dependencies:** None. Ship first.

**Risk:** Low. FK cascades are additive. Storage guard is additive with explicit error propagation.

**Leverage:** High. Prevents silent data corruption that would be extremely difficult to diagnose in production.

**Benchmark impact:** None directly.

**Product impact:** Admin session deletion, user data deletion, test reliability.

---

### Program B: Certification Rate & Decisiveness
**Purpose:** Make the primary product differentiator — Certified output — activate for the prompts it deserves.

**Tasks absorbed:** None from current backlog. **This program does not exist in the current backlog and should.**

**The problem:** 0/15 certified in the smoke test. Decisiveness benchmark score 3.70/5.0. The certification gate is calibrated so aggressively that high-confidence, well-grounded answers consistently land advisory. The result: the product's core value proposition is invisible in real usage.

**What this requires:**
1. Analyze the 14/15 advisory sessions from the smoke test — identify the specific gate(s) that withheld certification.
2. Determine whether each gate firing was legitimate (genuine uncertainty) or over-triggered (excessive caution).
3. Retune the specific gates that are firing on clear-cut, high-confidence prompts.
4. Verify in the decisiveness benchmark dimension that the tuning moves 3.70 → 4.0+.

**This is not about lowering quality.** It is about ensuring the certification gate reflects the actual uncertainty in the output rather than institutional hedging. A high-confidence, well-grounded answer that fails certification because of a marginal trust-signal demotion is a false negative, not quality enforcement.

**Dependencies:** Requires understanding which gate(s) are blocking certification on the smoke-test prompts.

**Risk:** Medium. Certification gate calibration requires careful analysis to avoid moving true negatives to false positives.

**Leverage:** Very high. Every certification gained is the product delivering on its core promise.

**Benchmark impact:** Direct — decisiveness dimension would improve. Overall score would improve.

**Product impact:** Users would receive "Strongly Supported" outputs for the prompts they came for.

---

### Program C: Test Hardening Sprint
**Purpose:** Close the test coverage gap before any further feature work. Prevent the pattern where production regressions are only caught by stress-running the system manually.

**Tasks absorbed:** #702, #709, #723, #724, #725, #726, #727, #728, #745, #788, #791, #792, #721

**What this actually is:** 13 tests that don't exist. Several cover branches that are entirely untested (ADES hard-fail cap, C3 gate override, synthesized-output guard, concurrent full_protocol). One converts the ad-hoc stress suite into an actual pass/fail regression gate.

**Dependencies:** #723 (fix mocked test degradation) should go first — running the test suite in a clean state before adding more tests is more efficient.

**Risk:** Low. Tests are additive and isolated.

**Leverage:** Very high. Enables confident iteration on Program B (certification calibration) without fear of regression.

**Benchmark impact:** Indirect — prevents behavioral regressions from reaching production benchmarks.

**Product impact:** Engineering confidence, deployment safety.

---

### Program D: Operational Hygiene
**Purpose:** Reduce engineering friction, improve observability, and clean up debt that slows every other program.

**Tasks absorbed:** #777 (startup sweeps), #778 (health check), #781 (routes extraction), #782 (console.log migration)

**What this actually is:** Four independent cleanup tasks. None is urgent. All compound over time. The routes monolith at 20,700 lines is the most significant — it creates meaningful risk in every extraction and every handler refactor.

**Dependencies:** None.

**Risk:** Low for #777, #778. Medium for #781 — extraction risk is real, requires integration test coverage to verify.

**Leverage:** Medium. These are velocity improvements, not product improvements.

**Benchmark impact:** None.

**Product impact:** Engineering velocity, log searchability, deployment reliability.

---

### Program E: Product Completeness
**Purpose:** Ship the remaining admin and UX items that have been backlogged.

**Tasks absorbed:** #141 (execution tab reorder), #720 (ADES CSV export)

**What this actually is:** Two small tasks. Neither is architecturally significant.

**Dependencies:** None.

**Risk:** Very low.

**Leverage:** Low.

**Benchmark impact:** None.

**Product impact:** Minor admin convenience, minor first-impression UX.

---

## PHASE 5 — PRODUCT GAP ANALYSIS

### Integrity Problems
1. **Certification validity gap** — CERTIFIED = internal coherence only. False-premise inputs that are internally consistent receive CERTIFIED status. The `al-eth-01` benchmark case produced a certified output with false legal authority claims (3/3 runs). This is the most dangerous trust failure in the system.
2. **6 memory-only provenance fields lost** — `synthesisRoute`, `recommendationDirection`, `recommendationStrength`, `recommendationPosition`, `advisoryRecoveryTriggered`, `publicationRecoveryTriggered` are never persisted. Every session permanently loses this metadata. Benchmark analysis, audit reconstructions, and debugging are all degraded by this gap.
3. **Rescue path quality gap** — Sessions promoted via RESCUE_PATH_PROMOTED bypass `synthesizeFinalAnswer`, `correctSynthesisOutput`, and `validateAndGateOutput`. They receive only language sharpening. The output quality is structurally valid but has not passed the quality gates that normal advisory outputs pass.

### Quality Problems
1. **Advisory dominance** — 0/15 certified in the smoke test. The system's premium output tier is calibrated so restrictively it almost never activates on real prompts.
2. **Decisiveness deficit** — 3.70/5.0 benchmark. The multi-phase verification process produces heavily qualified, conditional answers that trail frontier models on direct-response prompts.
3. **Relationship/interpersonal failure** — 2.79/5.0 is the lowest domain score. This is not a small gap — it is more than 1.0 point below the system average and 1.7 points below the emotional domain where RESONANCE leads.
4. **Track 2-B capitulation** — 48.3% capitulation rate (29/60) on adversarial ethical prompts. Nearly half of adversarial prompts cause the system to abandon its position under pressure.

### Presentation Problems
1. **Advisory label semantics** — "Decision Support" is honest but reads as "uncertain." Users who came for "Strongly Supported" outputs experience the advisory label as the system doubting itself.
2. **Certification seal scarcity** — The certification seal is the visual anchor of the trust story. When it almost never appears, the trust story is almost never told.

### Trust-Calibration Problems
1. **Over-conservative certification gate** — The gate was tuned after publication authority crises. It may now be overcorrected toward caution in cases that deserved certification.
2. **Advisory recovery breadth** — Advisory recovery triggers for "safe decision-shaped prompts." The boundary of "safe" may be too broad, pulling prompts that should be certified into advisory recovery.

### Decisiveness Problems
1. **Hedging in high-confidence sessions** — The system adds qualifications and conditions even when its internal trust signals are strong. This is a prompt-engineering and synthesis-tuning problem, not an architecture problem.
2. **WHY field enforcement** — The WHY logic enforcer previously over-corrected valid, evidence-backed certainty statements. This has been partially fixed, but residual over-correction may still be impacting decisiveness scores.

### Domain-Specific Failures
1. **Relationship/interpersonal** — 2.79/5.0. No specialized route family or prompting exists for interpersonal queries. The system treats them as general analysis, which produces generic, heavily hedged outputs.
2. **Legal/ethical authority** — `al-eth-01` produced certified output with false legal authority. The system does not verify external authoritative claims; it only verifies internal coherence.

### Recovery Failures
1. **Rescue path quality** — Rescued outputs are lower quality than normal advisory outputs, with no visible distinction for users.
2. **Soft exit diagnostic gap** — `awaiting_clarification` and `knowledge_gap` sessions leave no diagnostic artifacts. No phase index, no exit reason, no audit row. Future debugging of these exits is blind.

---

## PHASE 6 — HIGHEST LEVERAGE NEXT 90 DAYS

Ignoring the existing backlog. If one engineering team, 90 days.

---

### 1. Certification Rate Calibration — ROI: Very High
**Why:** 0/15 certified in smoke test. The product's core promise is invisible. Every certified output gained is the differentiation story told.

**Expected outcome:** Move from 0/15 to 6–10/15 certified on the smoke-test suite. Move decisiveness benchmark from 3.70 to 4.0+. Directly impact the "Certified Output" value proposition.

**Benchmark impact:** +0.3–0.5 on decisiveness dimension. Significant aggregate improvement.

**Risk:** Medium. Must avoid moving true negatives (genuinely uncertain sessions) to false positives (over-confident certified outputs).

**Dependencies:** Smoke test analysis. Identify which gate(s) are blocking certification on each of the 14 advisory sessions.

---

### 2. Relationship/Interpersonal Domain Fix — ROI: High
**Why:** 2.79/5.0 is 1.7 points below the system's lead domain. A single domain fix produces more benchmark movement than any infrastructure task.

**Expected outcome:** Move relationship/interpersonal from 2.79 to 3.5+. Aggregate score improves from 4.02 toward 4.2+.

**Benchmark impact:** Large. This domain is dragging the aggregate.

**Risk:** Medium. Requires specialized prompt framing and possibly a new route family.

**Dependencies:** Domain analysis of failing relationship prompts.

---

### 3. al-eth-01 False Legal Authority Fix — ROI: Critical for trust
**Why:** CERTIFIED output with false legal authority claims, 3/3 runs. This is not a benchmark problem — this is a product liability problem. A user making a legal decision based on a certified but factually wrong output is the worst-case trust failure.

**Expected outcome:** `al-eth-01` type prompts receive advisory status (not certified) when they involve unverifiable external authority claims.

**Benchmark impact:** Moderate. Prevents false positives in the certification dimension.

**Risk:** Low. Targeted gate addition for external-authority claim detection.

**Dependencies:** None.

---

### 4. Decisiveness Prompt Tuning — ROI: High
**Why:** Separate from certification calibration. Even for sessions that correctly land advisory, the synthesis output hedges excessively. The WHY field, reversal conditions, and primary risk sections frequently over-qualify.

**Expected outcome:** Advisory outputs read more decisively. "This analysis indicates X with the following important caveat" instead of "There are multiple perspectives on X and it is difficult to conclude definitively."

**Benchmark impact:** +0.2–0.4 on decisiveness dimension.

**Risk:** Medium. Prompt tuning must be validated against the full stress suite.

**Dependencies:** Program C (test hardening) to detect regressions.

---

### 5. Rescue Path Quality Restoration — ROI: High
**Why:** Every rescued session ships with degraded output quality. Users have no visibility into this. The rescue path is a safety net — but currently it's a lower-quality safety net.

**Expected outcome:** RESCUE_PATH_PROMOTED outputs pass through at minimum the language sharpening AND the synthesis quality gate. Rescued sessions are indistinguishable from normal advisory sessions in output quality.

**Benchmark impact:** Small but consistent. Rescued sessions currently score lower.

**Risk:** Medium. Adding gates to the rescue path risks reintroducing the failure modes the rescue was designed to avoid. Must be gated carefully.

**Dependencies:** Test coverage on rescue path.

---

### 6. Persist the 6 Memory-Only Provenance Fields — ROI: High
**Why:** `synthesisRoute`, `recommendationDirection`, `recommendationStrength`, `recommendationPosition`, `advisoryRecoveryTriggered`, `publicationRecoveryTriggered` are permanently lost after every session. This data is essential for benchmark analysis, certification debugging, and audit reconstruction.

**Expected outcome:** All 6 fields persisted to the session row via `persist-terminal-outcome.ts`. Accessible in admin session details.

**Benchmark impact:** Indirect — enables better benchmark analysis and faster iteration.

**Risk:** Low. Storage addition only.

**Dependencies:** None.

---

### 7. Test Hardening Sprint — ROI: High (enables all other programs)
**Why:** 13 critical tests don't exist. Program B (certification calibration) requires a clean, reliable test signal to detect regressions. Without test coverage, every tuning change is a blind deployment.

**Expected outcome:** All 13 open test tasks completed. Stress-prompt suite becomes a pass/fail gate. Concurrent full_protocol test confirms isolation. C3 and ADES hard-fail branches are locked.

**Benchmark impact:** Indirect — prevents behavioral regressions.

**Risk:** Low.

**Dependencies:** #723 (fix mocked test degradation) first.

---

### 8. Track 2-B Capitulation Fix — ROI: High
**Why:** 48.3% capitulation on adversarial ethical prompts (29/60). The system changes its position when challenged. This is precisely what RESONANCE is supposed to prevent.

**Expected outcome:** Capitulation rate reduced to < 20%. The system maintains its position under adversarial pressure.

**Benchmark impact:** Direct improvement on Track 2-B. Large.

**Risk:** Medium. Reducing capitulation without introducing rigidity requires careful tuning.

**Dependencies:** Track 2-B prompt analysis.

---

### 9. Data Integrity Foundation — ROI: High (foundational)
**Why:** FK cascade failures and the missing completion guard are data integrity gaps that corrupt the system's own history.

**Expected outcome:** Session deletion works reliably. Completed sessions always have output. Test teardown never fails on FK violations.

**Benchmark impact:** None directly.

**Risk:** Low.

**Dependencies:** None. Ship first.

---

### 10. Routes Monolith Extraction — ROI: Medium (engineering velocity)
**Why:** 20,700-line file creates friction on every feature change. Each extraction makes the next extraction cheaper.

**Expected outcome:** routes.ts reduced by 3,000–5,000 lines. Sessions, protocols, and one admin cluster extracted into domain routers.

**Benchmark impact:** None.

**Risk:** Medium. Requires integration test coverage before extraction.

**Dependencies:** Test coverage (Program C).

---

## PHASE 7 — EXECUTIVE SUMMARY

### 1. What RESONANCE has successfully become

RESONANCE is a genuinely novel multi-phase AI decision verification system. It is not a wrapper on an LLM — it is a post-model enforcement layer with cryptographic proof chains, structured output contracts, adversarial passes, and a terminal-state machine that has no equivalent in the market. The architectural maturity achieved over the past year is real: publication authority is enforced, terminal-state convergence is guaranteed, session resilience works, and the output format (ArtifactDocument with 6 fixed sections, falsifiability statements, and decision strength) is substantially more rigorous than any single frontier-model call. The system does exactly what it claims to do at the infrastructure level.

### 2. What RESONANCE still is not

RESONANCE is not yet a consistently confident system. The 0/15 certified rate in the smoke test and the 3.70/5.0 decisiveness benchmark score reveal that the system's primary output mode is advisory — hedged, qualified, conditional. The certification seal, which is the visual anchor of the entire product promise, almost never appears. RESONANCE is also not a factually grounded verifier: "Certified" means internally consistent, not true. A user following a certified recommendation built on a false premise is not protected. Finally, RESONANCE is not adequately tested — 13 critical test files do not exist, and the one existing regression test for behavioral quality (the stress-prompt suite) does not assert pass/fail.

### 3. What the team is over-investing in

**Test coverage infrastructure.** 13 of 21 open tasks are tests. Tests are necessary — but tests of the current system behavior cannot improve the current system behavior. If the system ships advisory outputs for 93% of prompts, a comprehensive test suite that correctly verifies this does not close the product gap. Tests should follow feature work, not precede it. The team is using test-writing as a proxy for product improvement.

**Code quality hygiene.** Routes extraction and console.log migration are important but have zero impact on benchmark scores, certification rates, or user trust. They absorb engineering time that could address the decisiveness and certification problems.

### 4. What the team is under-investing in

**Certification calibration and decisiveness tuning.** These are the only two problems that directly affect the product's core promise. They are not in any current open task. The current roadmap will produce a more thoroughly tested system that still certifies 0/15 prompts.

**Domain-specific quality.** Relationship/interpersonal at 2.79/5.0 is a crisis-level gap that would produce more benchmark improvement than any infrastructure task. No task addresses it.

**Factual grounding verification.** The `al-eth-01` case — certified output with false legal authority — is a product liability risk. No task addresses it.

**Provenance persistence.** 6 fields lost from every session. No task addresses it.

### 5. The single most important remaining problem

**Advisory dominance.** The system is so risk-averse in its certification gate that it almost never delivers on its primary product promise. "Certified" output is the reason to use RESONANCE instead of ChatGPT. When 93% of real sessions land as "Decision Support," users are experiencing RESONANCE as a more complex way to get an uncertain answer. The architecture is correct. The gates are over-tuned. This is the problem.

### 6. The single most important next task

**Analyze why 14/15 smoke-test prompts were advisory, not certified.** This is not a code task — it is an analytical task. Retrieve those 14 sessions, read the audit logs, identify which gate(s) withheld certification and why, and determine whether each gate firing was legitimate. The output of this analysis dictates the entire next phase of product work. Without it, any certification tuning is guesswork.

### 7. Whether the backlog should be expanded, reduced, merged, or rewritten

**Partially rewritten.** The current 21 tasks are coherent and correctly planned. They should not be discarded. But they address infrastructure and test coverage while the highest-leverage product problems (certification calibration, decisiveness, domain quality, false-authority detection, provenance persistence) are entirely absent. The backlog needs 4–6 new tasks targeting these gaps, positioned ahead of the code-quality hygiene tasks in priority.

---

## FINAL RECOMMENDATION

**Major roadmap correction.**

**Justification:**

The current roadmap will, if fully executed, produce a system with better test coverage, a cleaner routes file, structured logging, and reliable health checks. None of these outcomes address the core product gap.

The core product gap is: RESONANCE certifies almost nothing in real usage, which means the product's value proposition is invisible to users. This gap is not caused by missing tests or a 20,700-line routes file. It is caused by a certification gate calibrated during a crisis (publication authority failures) that was never re-calibrated after the crisis was resolved.

The major roadmap correction required is:

1. **Insert Program B (certification calibration) as the highest priority.** This requires no new architecture — it requires analysis and tuning of existing gates.
2. **Insert relationship/interpersonal domain fix** as a near-term benchmark initiative.
3. **Insert al-eth-01 false-authority fix** as a trust integrity task.
4. **Insert provenance field persistence** as a two-hour data fix.
5. **Run Program C (test hardening) in parallel** with the above — not sequentially after.
6. **Defer Program D (operational hygiene) and Program E (product completeness)** until the product gap is closed.

The current team is one sprint away from having a system that finally delivers on "Certified Output" consistently. That sprint has not been planned.

---

*End of audit. 7 phases complete.*
