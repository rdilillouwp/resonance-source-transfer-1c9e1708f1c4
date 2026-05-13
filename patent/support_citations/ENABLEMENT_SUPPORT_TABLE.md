> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# ENABLEMENT SUPPORT TABLE

This table maps each independent claim to its supporting disclosure in the specification and to the actual implementation files in the codebase. All file paths below have been verified to exist in the repository. Use this table to respond to 35 U.S.C. § 112 written description or enablement rejections.

| Claim | Key Limitation | Spec Section | Provisional Support | Verified Implementation File |
|---|---|---|---|---|
| 1 | Sequential execution route with per-phase validation gates | § 2 — Phase Execution Pipeline | Yes | `server/lib/runtime/executors/phase-executor.ts` |
| 1 | Phase dependency map | § 2 | Yes | `server/lib/runtime/phase-dependency-map.ts` |
| 1 | Phase classification (required vs. optional) | § 9 | Yes | `server/lib/runtime/phase-classification.ts` |
| 1 | Terminal halt on validation failure | § 4 — Hardlock State Machine | Yes | `server/lib/runtime/hardlock-manager.ts` |
| 1 | Confidence band classification | § 11 | Yes | `server/lib/runtime/confidence-evaluator.ts` |
| 1 | Confidence resolution layer | § 11 | Yes | `server/lib/runtime/output/confidence-resolution-layer.ts` |
| 1 | Pre-publication gate | § 13 | Yes | `server/lib/runtime/output/output-integrity-gate.ts` |
| 2 | Immutable terminal lock indicator | § 4 | Yes | `server/lib/runtime/session-state-guards.ts` |
| 2 | Immutable audit log | § 4 | Yes | `server/lib/runtime/audit-logger.ts` |
| 3 | Administrative override permission matrix | § 4 | No (CIP) | `server/lib/runtime/permission-matrix.ts` |
| 4 | NDL injection into every AI model call | § 18 | Yes | `server/lib/runtime/non-disclosure-layer.ts` |
| 4 | Mandatory abstraction rule | § 18 | Yes | `server/lib/runtime/non-disclosure-layer.ts` |
| 4 | Non-reconstruction standard | § 18 | Yes | `server/lib/runtime/non-disclosure-layer.ts` |
| 5 | Prompt inspector for extraction attempts | § 18 | No (CIP) | `server/lib/runtime/prompt-inspector.ts` |
| 6 | Phase-by-phase cryptographic hash chain | § 5 | No (CIP) | `server/lib/runtime/proof/step-hash.ts` |
| 6 | Decision Proof Object with canonical sorted-key execution hash | § 5, § 16 | No (CIP) | `server/lib/runtime/proof/decision-proof.ts` |
| 6 | HMAC proof signature | § 5, § 16 | No (CIP) | `server/lib/runtime/proof/decision-proof.ts` |
| 6 | Certificate generator | § 7 | No (CIP) | `server/lib/runtime/certificate-generator.ts` |
| 9 | Falsifiability enrollment and capture | § 15 | No (CIP) | `server/lib/falsifiability/capture.ts` |
| 9 | Falsifiability timeframe parsing | § 15 | No (CIP) | `server/lib/falsifiability/timeframe-parser.ts` |
| 9 | Background evaluator and resolution | § 15 | No (CIP) | `server/lib/falsifiability/evaluator.ts` |
| 9 | Calibration profile updater | § 15 | No (CIP) | `server/lib/runtime/calibration/profile-updater.ts` |
| 11 | Multi-band confidence classification with 8 evidence signals | § 11 | Yes (concept) / CIP (signals) | `server/lib/runtime/confidence-evaluator.ts` |
| 11 | Advisory recovery for decision-shaped inputs | § 11 | Yes (concept) / CIP (criteria) | `server/lib/runtime/output/answerability-evaluator.ts` |
| 12 | Cross-session behavioral signature and failure hardening | § 12 | No (CIP) | `server/lib/runtime/failure-hardening-engine.ts` |
| 12 | Drift guard on injected corrective rules | § 12 | No (CIP) | `server/lib/runtime/failure-hardening-engine.ts` |
| 12 | Cross-run pattern engine | § 12 | No (CIP) | `server/lib/runtime/cross-run-pattern-engine.ts` |
| 13 | Four-layer publication enforcement sequence | § 7 | Yes (concept) | `server/lib/runtime/four-layer-contract.ts` |
| 13 | Forbidden refusal strings — canonical set | § 13 | Yes (concept) | `server/lib/runtime/output/output-integrity-gate.ts` |
| 13 | Banned language filter | § 13 | No (CIP) | `server/lib/runtime/output/banned-language-filter.ts` |
| 14 | Synthesis recovery cascade (ladder) | § 13 | No (CIP) | `server/lib/runtime/output/synthesis-recovery-ladder.ts` |
| 15 | Nine-step pre-phase cognitive pipeline | § 11 | No (CIP) | `server/lib/runtime/deterministic-cognition.ts` |
| 15 | Problem Model construction | § 11 | No (CIP) | `server/lib/runtime/cognitive-model-builder.ts` |
| 15 | Hypothesis generation | § 11 | No (CIP) | `server/lib/runtime/hypothesis-generator.ts` |
| 15 | Adversarial challenge | § 11 | No (CIP) | `server/lib/runtime/adversarial-challenge.ts` |
| 15 | Uncertainty map | § 11 | No (CIP) | `server/lib/runtime/uncertainty-map.ts` |
| 15 | Evidence grounding | § 11 | No (CIP) | `server/lib/runtime/evidence-grounding.ts` |
| 15 | Consequence simulation | § 11 | No (CIP) | `server/lib/runtime/consequence-simulation.ts` |
| 15 | Knowledge confidence scoring | § 11 | No (CIP) | `server/lib/runtime/knowledge-confidence.ts` |
| 15 | Cognitive commit token (HMAC) | § 11 | No (CIP) | `server/lib/runtime/cognitive-commit-token.ts` |
| 15 | Inevitability evaluator (5 criteria) | § 11 | No (CIP) | `server/lib/runtime/inevitability-evaluator.ts` |
| 16 | Immutable route family assignment | § 9 | Yes | `server/lib/runtime/route-families.ts` |
| 16 | Channel-specific content permission profiles | § 9, § 16 | Yes | `server/lib/runtime/route-governance.ts` |
| 16 | Per-channel independent validation | § 16 | Yes | `server/lib/route-governance.ts` |
| 17 | Channel permission profile differentiation | § 16 | Yes | `server/lib/runtime/route-families.ts` |
| 18 | Three-layer session status | § 17 | No (CIP) | `server/lib/runtime/session-state-transitions.ts` |
| 18 | DB-layer legal combination enforcement | § 17 | No (CIP) | `server/lib/runtime/session-state-guards.ts` |
| 18 | Immutable terminal lock indicator | § 4, § 17 | No (CIP) | `server/lib/runtime/session-state-guards.ts` |
| 19 | Execution Governor complexity scoring | § 9 | No (CIP) | `server/lib/runtime/execution-governor.ts` |
| 20 | Forbidden refusal string enforcement | § 13 | No (CIP) | `server/lib/runtime/output/output-integrity-gate.ts` |
| 21 | Phase commutativity classification | § 9 | No (CIP) | `server/lib/runtime/phase-dependency-map.ts` |
| 22 | Non-deliverable artifact class taxonomy | § 13 | No (CIP) | `server/lib/runtime/ades-constants.ts` |
| 23 | Deep-sorted JSON for key-order-invariant hashing | § 5, § 16 | No (CIP) | `server/lib/runtime/proof/step-hash.ts` |
| 24 | Grace window for unparseable falsifiability timeframes | § 15 | No (CIP) | `server/lib/falsifiability/timeframe-parser.ts` |
| 25 | Semantic stub detection with insight-preserved whitelist | § 13 | No (CIP) | `server/lib/runtime/output/output-integrity-gate.ts` |

---

## Supporting Files — Additional Verified Paths

| Feature | Verified Implementation File |
|---|---|
| ECPE 12-dimension credibility engine | `server/lib/runtime/ecpe/credibility-engine.ts` |
| ECRE conflict engine | `server/lib/runtime/ecre/conflict-engine.ts` |
| Adaptive memory engine | `server/lib/runtime/adaptive-memory-engine.ts` |
| Memory gate (fail-closed membership) | `server/lib/memory-gate.ts` |
| Semantic coherence checker | `server/lib/runtime/semantic-coherence-checker.ts` |
| Semantic verifier | `server/lib/runtime/semantic-verifier.ts` |
| Tone classifier | `server/lib/runtime/tone-classifier/tone-classifier.ts` |
| Tone detectors | `server/lib/runtime/tone-classifier/tone-detectors.ts` |
| Phase reuse cache | `server/lib/runtime/phase-reuse-cache.ts` |
| In-flight request coalescer | `server/lib/runtime/providers/coalescer.ts` |
| **Claims 26–27 — ECPE 12-Dimension Credibility Engine** | |
| ECPE credibility engine | `server/lib/runtime/ecpe/credibility-engine.ts` |
| Credibility dimension weights | `server/lib/runtime/ecpe/credibility-engine.ts` (CREDIBILITY_DIMENSION_WEIGHTS constant) |
| Source-type credibility caps | `server/lib/runtime/ecpe/credibility-engine.ts` (SOURCE_TYPE_CREDIBILITY_CAPS constant) |
| Claim-type weights | `server/lib/runtime/ecpe/credibility-engine.ts` (CLAIM_TYPE_WEIGHTS constant) |
| ECPE pipeline hook | `server/lib/runtime/ecpe/pipeline-hook.ts` |
| Spec description | DETAILED_DESCRIPTION.md § 14 |
| **Claims 28–29 — ECRE Evidence Conflict Engine** | |
| ECRE conflict engine | `server/lib/runtime/ecre/conflict-engine.ts` |
| Alignment score computation | `server/lib/runtime/ecre/conflict-engine.ts` (computeAlignmentScores) |
| Conflict classification | `server/lib/runtime/ecre/conflict-engine.ts` (classifyConflict) |
| Memory effect types | `shared/schema.ts` (MemoryEffect type) |
| Spec description | DETAILED_DESCRIPTION.md § 18 |
| **Claims 30–32, 39 — Decision Class Convergence Engine** | |
| Decision convergence engine | `server/lib/runtime/decision-convergence-engine.ts` |
| Decision class taxonomy | `server/lib/runtime/convergence-types.ts` (DecisionClass enum) |
| Dimension weights | `server/lib/runtime/convergence-types.ts` (DIMENSION_WEIGHTS constant) |
| Hard constraint override | `server/lib/runtime/decision-convergence-engine.ts` (downside_risk ≥ 0.85 AND control ≤ 0.30) |
| Pre/post-normalization divergence | `server/lib/runtime/decision-convergence-engine.ts` (divergence condition A and B) |
| SHA-256 output integrity hash | `server/lib/runtime/decision-convergence-engine.ts` (createHash("sha256") on synthesizedOutput) |
| Spec description | DETAILED_DESCRIPTION.md § 21 |
| **Claims 33–34 — Cross-Session Anomaly Clustering Engine** | |
| Anomaly clustering engine | `server/lib/runtime/anomaly-clustering.ts` |
| SHA-256 cluster key | `server/lib/runtime/anomaly-clustering.ts` (computeClusterKey) |
| Two-table staging/promotion path | `server/lib/runtime/anomaly-clustering.ts` (runAnomalyClusterUpdate) |
| Promotion threshold | `server/lib/runtime/anomaly-clustering.ts` (occurrence count 1→2 staging, 3→promotion) |
| Canonical audit log emission | `server/lib/runtime/anomaly-clustering.ts` ([ANOMALY-CLUSTER-UPDATED] log line) |
| Spec description | DETAILED_DESCRIPTION.md § 22 |
| **Claims 35–36 — Phase Grounding Mode Taxonomy** | |
| Spine generator / grounding enforcement | `server/lib/runtime/spine-generator.ts` |
| Grounding mode taxonomy | `server/lib/runtime/spine-generator.ts` (PhaseGroundingMode type) |
| Entity overlap ratio | `server/lib/runtime/spine-generator.ts` (SpineGroundingResult interface) |
| Fabrication detector — monetary amounts | `server/lib/runtime/spine-generator.ts` (detectUnsupportedConcreteEntities, monetaryRe) |
| Strict-evidence threshold | `server/lib/runtime/spine-generator.ts` (SPINE_GROUNDING_ENFORCEMENT_THRESHOLD) |
| Spec description | DETAILED_DESCRIPTION.md § 23 |
| **Claims 37–38 — Live Input Analyzer and Inevitability Detection** | |
| Live input analyzer | `server/lib/runtime/live-input-analyzer.ts` |
| Sub-900ms time budget | `server/lib/runtime/live-input-analyzer.ts` (LIVE_TIMEOUT_MS = 900) |
| Inevitability determination | `server/lib/runtime/live-input-analyzer.ts` (inevitable field in LiveInputAnalysis) |
| Difficulty tier classification | `server/lib/runtime/live-input-analyzer.ts` (DifficultyEstimate type) |
| Pattern-based fallback | `server/lib/runtime/live-input-analyzer.ts` (emptyResult on timeout) |
| Ambiguity detector integration | `server/lib/runtime/ambiguity-detector.ts` |
| Spec description | DETAILED_DESCRIPTION.md § 24 |
| Request fingerprint | `server/lib/runtime/providers/request-fingerprint.ts` |
| Attachment chunker | `server/lib/attachment/chunker.ts` |
| Attachment retriever | `server/lib/attachment/retriever.ts` |
| BYOK sidecar | `server/lib/runtime/byok-sidecar.ts` |
| Execution governor | `server/lib/runtime/execution-governor.ts` |
| Constraint selection engine | `server/lib/runtime/constraint-selection-engine.ts` |
| Hardlock manager | `server/lib/runtime/hardlock-manager.ts` |
| Phase controller | `server/lib/runtime/phase-controller.ts` |
| Terminal authority | `server/lib/runtime/terminal-authority.ts` |
| Synthesis correction layer | `server/lib/runtime/synthesis-correction-layer.ts` |
| Absolute decision enforcer | `server/lib/runtime/absolute-decision-enforcer.ts` |
| Delivery gate | `server/lib/runtime/delivery-gate.ts` |
| Canonical publication decision | `server/lib/runtime/output/canonical-publication-decision.ts` |
| Self-correction engine | `server/lib/runtime/self-correction-engine.ts` |
| Spine generator | `server/lib/runtime/spine-generator.ts` |
| Cross-phase contradiction referee | `server/lib/runtime/cross-phase-contradiction-referee.ts` |
| Decision alignment gate | `server/lib/runtime/decision-alignment-gate.ts` |
| Finalization gate | `server/lib/runtime/finalization-gate.ts` |
| Session replay engine | `server/lib/runtime/session-replay-engine.ts` |
| Perspective engine | `server/lib/runtime/perspective-engine.ts` |
| Adaptive routing | `server/lib/runtime/output/adaptive-routing.ts` |

---

## Attorney Instructions — Enablement

1. For each claim asserting May 12, 2025 priority, confirm the "Provisional Support" column is "Yes" by reviewing provisional 63/804,085 directly.
2. The verified implementation files demonstrate that a working embodiment of every claimed feature existed at the time of filing, supporting 35 U.S.C. § 112(a) enablement.
3. If any claim limitation receives a § 112 written description rejection, cite both the Detailed Description section and the corresponding implementation file path in your response.
4. All file paths in this table were verified to exist in the repository at the time of package generation.
