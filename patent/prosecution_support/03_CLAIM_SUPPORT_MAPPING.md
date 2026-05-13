> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Prosecution Support: Claim Support Mapping

## Purpose
Maps every claim limitation to: (a) the specification section supporting it, (b) the verified implementation file, and (c) any weak-support areas requiring spec supplementation before filing.

Support strength ratings:
- **STRONG:** Explicit, detailed spec language directly matching the claim limitation. Implementation verified.
- **ADEQUATE:** Spec supports the concept but claim language is more specific than spec language. May need supplementation.
- **WEAK:** Claim limitation has limited or indirect spec support. Attorney should add spec text before filing.
- **UNSUPPORTED:** No direct spec language. Risk of §112(a) rejection. Must add spec text.

---

## Claims 1–5 — Multi-Phase Governance and Terminal Enforcement

### Claim 1 — Core Governance Method
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Server-side execution governance system | §1, §2 | `server/lib/runtime/phase-controller.ts` | STRONG |
| Classifying input into complexity tier | §9 | `server/lib/runtime/execution-governor.ts` | STRONG |
| Sequential execution route from phase dependency map | §2, §9 | `server/lib/runtime/phase-controller.ts`, `phase-dependency-map.ts` | STRONG |
| Phase-specific validation gate | §2, §3 | `server/lib/runtime/validators/index.ts`, `quality-gate.ts` | STRONG |
| No subsequent phase until preceding phase passes gate | §2 | `server/lib/runtime/phase-controller.ts` | STRONG |
| Terminal halt on retry threshold failure | §3, §4 | `server/lib/runtime/hardlock-manager.ts`, `terminal-authority.ts` | STRONG |
| Confidence bands with publication permissions | §10 | `server/lib/runtime/output/confidence-resolution-layer.ts` | STRONG |
| Pre-publication gate | §7, §13 | `server/lib/runtime/delivery-gate.ts` | STRONG |

### Claim 2 — Terminal Halt Detail
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Enumerated canonical failure code | §3 | `server/lib/runtime/hardlock-manager.ts` (CANONICAL_CODES) | STRONG |
| Terminal-state-locked flag preventing modifications | §17 | `server/lib/runtime/session-state-guards.ts` | STRONG |
| Immutable audit log entry | §3, §7 | `server/lib/runtime/audit-logger.ts` | STRONG |

### Claim 3 — Administrative Override Matrix
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Administrative override permission matrix | §3 | `server/lib/runtime/permission-matrix.ts` | STRONG |
| Override authorization level per canonical code | §3 | `server/lib/runtime/permission-matrix.ts` | ADEQUATE |
| Override only upon verified authorization | §3 | `server/routes.ts` (admin override endpoint) | ADEQUATE |
| **Weak area:** Spec does not explicitly state that override requires verification of the administrator's authorization level per canonical code | — | — | **WEAK → supplement §3** |

### Claim 4 — Non-Disclosure Instruction Layer
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| NDL injection at session initiation, no per-call reactivation | §18 | `server/lib/runtime/non-disclosure-layer.ts`, `shielded-prompts.ts` | STRONG |
| Set of permitted disclosures | §18 | `server/lib/runtime/non-disclosure-layer.ts` | STRONG |
| Set of prohibited disclosures | §18 | `server/lib/runtime/non-disclosure-layer.ts` | STRONG |
| Mandatory abstraction rule (mechanism → outcome substitution) | §18 | `server/lib/runtime/synthesis-correction-layer.ts` | ADEQUATE |
| Non-reconstruction standard | §18 | `server/lib/runtime/non-disclosure-layer.ts` | ADEQUATE |
| **Weak area:** "non-reconstruction standard" is mentioned but spec does not describe a trained classifier or pattern set that implements it — claim implies an active check | — | — | **WEAK → add implementation detail to §18** |

### Claim 5 — Prompt Inspector / Meta-Handler
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Prompt inspector evaluates each input | §18 | `server/lib/runtime/prompt-inspector.ts` | STRONG |
| Protocol-extraction attempt detection (3 categories) | §18 | `server/lib/runtime/prompt-inspector.ts` | STRONG |
| Meta-handling path produces permitted disclosures only | §18 | `server/lib/runtime/non-disclosure-layer.ts` | ADEQUATE |

---

## Claims 6–8 — Cryptographic Proof Chain

### Claim 6 — Decision Proof Object and Hash Chain
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Step hash = hash(phase_output, prev_step_hash) chain | §16 | `server/lib/runtime/proof/step-hash.ts` | STRONG |
| Decision proof object with all 8 fields | §16 | `server/lib/runtime/proof/decision-proof.ts` | STRONG |
| Execution hash via canonical sorted-key order | §16 | `server/lib/runtime/proof/decision-proof.ts` | STRONG |
| HMAC proof signature | §16 | `server/lib/runtime/proof/decision-proof.ts` | STRONG |
| Verification function with field-level mismatch reporting | §16 | `server/lib/runtime/proof/decision-proof.ts` | STRONG |

### Claim 7 — Replay Object / Input Substitution Detection
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Replay object embedding input hash in ordered execution path | §16 | `server/lib/runtime/proof/decision-proof.ts` | ADEQUATE |
| Verification function checks input hash consistency | §16 | `server/lib/runtime/proof/decision-proof.ts` | ADEQUATE |
| **Weak area:** Spec does not explicitly call out "input substitution attacks" — the implementation exists but the spec threat model is implicit | — | — | **WEAK → add explicit attack description to §16** |

### Claim 8 — Versioned Proof Schema
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Proof version identifier | §16 | `server/lib/runtime/proof/decision-proof.ts` (PROOF_VERSION) | ADEQUATE |
| Multiple versioned schema definitions | §16 | Implied by version constant | **WEAK → add multi-version description to §16** |
| Verification applies algorithm per version | §16 | `server/lib/runtime/proof/decision-proof.ts` | ADEQUATE |

---

## Claims 9–10 — Falsifiability Layer

### Claim 9 — Falsifiability Tracking
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Detecting falsifiability strings in phase output | §15 | `server/lib/falsifiability/detector.ts` | STRONG |
| Falsifiability record with 6 fields | §15 | `server/lib/falsifiability/record.ts` | STRONG |
| Conservative honesty contract — 3 resolution paths | §15 | `server/lib/falsifiability/conservative-honesty.ts` | STRONG |
| Automatic demotion to advisory when falsifiability expires unverified | §15 | `server/lib/falsifiability/evaluator.ts` | STRONG |
| Accuracy ledger update on resolution | §15 | `server/lib/falsifiability/evaluator.ts` | ADEQUATE |

### Claim 10 — Per-Phase Falsifiability
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Phase-specific falsifiability outputs | §15 | `server/lib/falsifiability/` (phase hooks) | ADEQUATE |
| **Weak area:** Spec does not explicitly describe that each individual phase produces its own falsifiability output vs. a single session-level output | — | — | **WEAK → clarify in §15** |

---

## Claim 11 — Multi-Band Confidence Classification
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| 8 named evidence signals | §10 | `server/lib/runtime/output/confidence-resolution-layer.ts` | STRONG |
| Strong/qualified/low band assignment | §10 | `server/lib/runtime/output/confidence-resolution-layer.ts` | STRONG |
| Strong band conditions (5 named criteria) | §10 | `server/lib/runtime/output/confidence-resolution-layer.ts` | STRONG |
| Structural evidence insufficiency exception | §10 | `server/lib/runtime/output/confidence-resolution-layer.ts` | STRONG |
| Decision shape detection (6 named types) | §10 | `server/lib/runtime/decision-route-authority.ts` | STRONG |
| Reclassification from low to qualified on insufficiency + decision shape | §10 | `server/lib/runtime/output/confidence-resolution-layer.ts` | STRONG |

---

## Claim 12 — Cross-Session Failure Hardening
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Session-level failure learning (SLFL) | §12 | `server/lib/runtime/failure-hardening-engine.ts` | STRONG |
| Twelve enumerated failure codes | §12 | `server/lib/runtime/failure-hardening-engine.ts` | STRONG |
| Behavioral signature computation | §12 | `server/lib/runtime/failure-hardening-engine.ts` | STRONG |
| Cross-session recurrence scoring | §12 | `server/lib/runtime/cross-run-pattern-engine.ts` | STRONG |
| Drift guard preventing obsolete rule injection | §12 | `server/lib/runtime/failure-hardening-engine.ts` | ADEQUATE |
| Pre-run rule injection without per-session rule recomputation | §12 | `server/lib/runtime/failure-hardening-engine.ts` | ADEQUATE |

---

## Claim 13 — Four-Layer Publication Enforcement
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Layer 1: Structural validation | §7 | `server/lib/runtime/output/output-integrity-gate.ts` | STRONG |
| Layer 2: Protocol-internal language removal + semantic hardening | §7, §18 | `server/lib/runtime/synthesis-correction-layer.ts` | STRONG |
| Layer 3: Output collapse + semantic placeholder detection | §7 | `server/lib/runtime/output/honest-failure-generator.ts` | STRONG |
| Layer 4: Single canonical publication decision | §7 | `server/lib/runtime/output/canonical-publication-decision.ts` | STRONG |
| Strictly ordered, no-skip, no-reorder enforcement | §7 | `server/lib/runtime/four-layer-contract.ts` | STRONG |
| Recovery procedure on failure | §7 | `server/lib/runtime/output/synthesis-recovery-ladder.ts` | STRONG |
| Forbidden refusal string set | §7 | `server/lib/runtime/output/banned-language-filter.ts` | STRONG |

---

## Claims 15 — Pre-Phase Cognitive Pipeline
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| 8-step mandatory sequential pipeline | §11 | `server/lib/runtime/deterministic-cognition.ts` | STRONG |
| Problem model (7 named fields + hash) | §11 | `server/lib/runtime/cognitive-model-builder.ts` | STRONG |
| Ranked hypothesis set (7 named fields) | §11 | `server/lib/runtime/hypothesis-generator.ts` | STRONG |
| Adversarial challenge (4 Boolean flags) | §11 | `server/lib/runtime/adversarial-challenge.ts` | STRONG |
| Uncertainty map (5 named fields) | §11 | `server/lib/runtime/uncertainty-map.ts` | STRONG |
| Consequence simulation (6 named fields) | §11 | `server/lib/runtime/consequence-simulation.ts` | STRONG |
| Knowledge confidence score | §11 | `server/lib/runtime/knowledge-confidence.ts` | STRONG |
| 5-criteria inevitability evaluation | §11 | `server/lib/runtime/inevitability-evaluator.ts` | STRONG |
| HMAC cognitive commit token | §11 | `server/lib/runtime/cognitive-commit-token.ts` | STRONG |

---

## Claims 16–17 — Dual Output Channels
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Primary public response channel | §7 | `server/lib/runtime/output/public-response-assembler.ts` | STRONG |
| Live structure stream second channel | §16, §17 | `server/lib/runtime/structure-stream.ts` | STRONG |
| Per-channel independent validation | §16, §17 | `server/lib/runtime/output/output-integrity-gate.ts` | ADEQUATE |
| **Weak area:** Spec does not explicitly state each channel has its own independent validation gate — implementation exists but spec text is implicit | — | — | **WEAK → add to §16/§17** |

---

## Claims 26–27 — ECPE Credibility Engine
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| 12 credibility dimensions | §14 | `server/lib/runtime/ecpe/credibility-engine.ts` | STRONG |
| Source-type credibility ceiling table | §14 | `server/lib/runtime/ecpe/credibility-engine.ts` (SOURCE_TYPE_CREDIBILITY_CAPS) | STRONG |
| Claim-type weight application | §14 | `server/lib/runtime/ecpe/credibility-engine.ts` (CLAIM_TYPE_WEIGHTS) | STRONG |
| All 12 dimension names (claim 27) | §14 | `server/lib/runtime/ecpe/credibility-engine.ts` (CREDIBILITY_DIMENSION_WEIGHTS) | STRONG |

---

## Claims 28–29 — ECRE Conflict Engine
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| 5-dimension alignment score | §18 | `server/lib/runtime/ecre/conflict-engine.ts` (computeAlignmentScores) | STRONG |
| Conflict type classification | §18 | `server/lib/runtime/ecre/conflict-engine.ts` (classifyConflict) | STRONG |
| Source authority hierarchy | §18 | `server/lib/runtime/ecre/conflict-engine.ts` (SOURCE_PRIORITY map) | STRONG |
| Memory effect (quarantine/block/allowed) | §18 | `shared/schema.ts` (MemoryEffect), `server/lib/runtime/ecre/conflict-engine.ts` | STRONG |
| Credibility asymmetry threshold (claim 29) | §18 | `server/lib/runtime/ecre/conflict-engine.ts` | ADEQUATE |
| **Weak area:** "Credibility asymmetry threshold" is used in claim 29 but spec does not define a specific numeric threshold or describe how it is computed | — | — | **WEAK → add threshold description to §18** |

---

## Claims 30–32, 39 — Decision Convergence Engine
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Multi-dimensional decision class scoring | §21 | `server/lib/runtime/decision-convergence-engine.ts` | STRONG |
| 5 named dimensions + predefined weights | §21 | `server/lib/runtime/convergence-types.ts` (DIMENSION_WEIGHTS) | STRONG |
| Hard constraint rule (dual threshold) | §21 | `server/lib/runtime/decision-convergence-engine.ts` | STRONG |
| 0.85/0.30 specific thresholds (claim 31) | §21 | `server/lib/runtime/decision-convergence-engine.ts` | STRONG |
| Pre/post-normalization winner comparison | §21 | `server/lib/runtime/decision-convergence-engine.ts` | STRONG |
| SHA-256 integrity hash on synthesized output | §21 | `server/lib/runtime/decision-convergence-engine.ts` (createHash("sha256")) | STRONG |
| Third decision class via lexical pattern matching | §21 | `server/lib/runtime/decision-convergence-engine.ts` (classifyOutputToDecisionClass) | STRONG |

---

## Claims 33–34 — Anomaly Clustering Engine
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Terminal state snapshot (4 fields) | §22 | `server/lib/runtime/anomaly-clustering.ts` | STRONG |
| Anomaly criterion (4 conditions) | §22 | `server/lib/runtime/anomaly-clustering.ts` | STRONG |
| SHA-256 cluster key from canonical concatenation | §22 | `server/lib/runtime/anomaly-clustering.ts` (computeClusterKey) | STRONG |
| Two-table staging/promotion path | §22 | `server/lib/runtime/anomaly-clustering.ts` | STRONG |
| Promotion threshold = 3 (claim 34) | §22 | `server/lib/runtime/anomaly-clustering.ts` | STRONG |
| First-32-char key truncation (claim 34) | §22 | `server/lib/runtime/anomaly-clustering.ts` (.slice(0, 32)) | STRONG |
| No in-memory state across restarts (claim 34) | §22 | `server/lib/runtime/anomaly-clustering.ts` | ADEQUATE |
| Canonical audit log entry (claim 34) | §22 | `server/lib/runtime/anomaly-clustering.ts` ([ANOMALY-CLUSTER-UPDATED]) | STRONG |

---

## Claims 35–36 — Spine Grounding Mode Taxonomy
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| 4-mode grounding taxonomy | §23 | `server/lib/runtime/spine-generator.ts` (PhaseGroundingMode type) | STRONG |
| Per-mode entity overlap enforcement threshold | §23 | `server/lib/runtime/spine-generator.ts` (SPINE_GROUNDING_ENFORCEMENT_THRESHOLD) | STRONG |
| Hard enforcement failure for strict-evidence mode | §23 | `server/lib/runtime/spine-generator.ts` | STRONG |
| Concrete claim fabrication detector | §23 | `server/lib/runtime/spine-generator.ts` (detectUnsupportedConcreteEntities) | STRONG |
| Monetary amount pattern matching | §23 | `server/lib/runtime/spine-generator.ts` (monetaryRe) | STRONG |
| Percentage figure pattern matching | §23 | `server/lib/runtime/spine-generator.ts` | ADEQUATE |
| Quoted citation pattern matching | §23 | `server/lib/runtime/spine-generator.ts` | ADEQUATE |
| Per-mode enforcement policies (claim 36) | §23 | `server/lib/runtime/spine-generator.ts` (PhaseGroundingMode comments) | STRONG |

---

## Claims 37–38 — Live Input Analyzer
| Limitation | Spec Section | Implementation File | Support |
|-----------|-------------|--------------------|----|
| Pre-submission analysis while composing | §24 | `server/lib/runtime/live-input-analyzer.ts` | STRONG |
| < 1 second hard time budget | §24 | `server/lib/runtime/live-input-analyzer.ts` (LIVE_TIMEOUT_MS = 900) | STRONG |
| Contradiction signals | §24 | `server/lib/runtime/live-input-analyzer.ts` | STRONG |
| Assumption signals | §24 | `server/lib/runtime/live-input-analyzer.ts` | STRONG |
| Missing-context signals | §24 | `server/lib/runtime/live-input-analyzer.ts` | STRONG |
| Difficulty tier classification (4 tiers) | §24 | `server/lib/runtime/live-input-analyzer.ts` (DifficultyEstimate type) | STRONG |
| Inevitability determination | §24 | `server/lib/runtime/live-input-analyzer.ts` (inevitable field) | STRONG |
| Pattern-based fallback on timeout (claim 38) | §24 | `server/lib/runtime/live-input-analyzer.ts` (emptyResult on timeout) | STRONG |
| Inevitability always false in fallback (claim 38) | §24 | `server/lib/runtime/live-input-analyzer.ts` | STRONG |

---

## Unsupported / Weak Support Summary — Priority Actions for Attorney

| Claim | Weak Limitation | Action Required |
|-------|----------------|-----------------|
| 3 | Override requires verification of authorization level per code | Add explicit verification step description to §3 |
| 4 | Non-reconstruction standard implemented as active check | Describe the pattern-based implementation in §18 |
| 7 | Input substitution attack threat model | Add explicit attack description to §16 |
| 8 | Multiple versioned proof schemas | Add multi-version description to §16 |
| 10 | Per-phase individual falsifiability outputs | Clarify per-phase vs. session-level in §15 |
| 16–17 | Per-channel independent validation gates | Add explicit per-channel gate description |
| 28–29 | Credibility asymmetry threshold computation | Add threshold definition to §18 |
