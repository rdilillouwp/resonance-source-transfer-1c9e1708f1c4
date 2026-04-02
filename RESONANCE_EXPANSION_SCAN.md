# RESONANCE — Full Structural Expansion Scan
## Acquisition-Grade Product Gap Analysis

**Date:** April 2, 2026
**Scope:** Complete codebase — frontend, backend, runtime, cognition pipeline, database, admin, billing, UX, integrity layers

### Scan Metrics (Verified)

| Category | Count | Verification Method |
|----------|-------|-------------------|
| Runtime TypeScript modules | 86 files | `ls server/lib/runtime/*.ts server/lib/runtime/**/*.ts \| wc -l` |
| Runtime total lines | 48,555 | `wc -l` sum of all runtime files |
| Backend core (routes.ts) | 17,686 lines | `wc -l server/routes.ts` |
| Backend core (storage.ts) | 3,867 lines | `wc -l server/storage.ts` |
| Backend core combined | 21,553 lines | Sum of routes.ts + storage.ts |
| Database schema | 1,617 lines, 78 tables | `wc -l shared/schema.ts`; `grep -c "pgTable(" shared/schema.ts` |
| Frontend pages (public + admin) | 57 files | `ls client/src/pages/**/*.tsx client/src/pages/*.tsx \| wc -l` |
| Admin pages | 30 files | `ls client/src/pages/admin/*.tsx \| wc -l` |
| Admin page total lines | 16,644 lines | `wc -l client/src/pages/admin/*.tsx` sum |

---

## Section 1: Executive Judgment

RESONANCE is a genuinely deep product. This is not a wrapper. The cognitive pipeline — problem modeling, hypothesis generation, adversarial challenge, uncertainty mapping, evidence grounding, constraint selection, corruption detection, semantic verification, spine integrity — is real, operational, and architecturally serious. The system has more actual reasoning infrastructure than most AI products that have raised Series B rounds.

**However, the product has three structural problems that would block an acquisition-grade assessment:**

1. **The frontend does not surface the intelligence.** The cognitive pipeline runs 24+ phases, builds problem models, generates hypotheses, runs adversarial challenges, maps uncertainty, grades evidence, and produces decision certificates — but users see almost none of this. The output is a text block. The machinery is invisible. This means the product's most defensible asset (its reasoning process) is hidden.

2. **The codebase has significant structural debt from rapid expansion.** `routes.ts` is 17,686 lines. `home.tsx` is 1,943 lines with 35+ useState hooks. `final-answer-synthesizer.ts` is 6,170 lines. `phase-controller.ts` is 3,963 lines. There is a fully duplicated cognition system (`deterministic-cognition.ts` at 961 lines) that reimplements the cognitive pipeline in parallel. These are not fatal, but they signal a system that grew faster than it was refactored.

3. **Admin tooling is broad but shallow.** There are 30 admin pages (16,644 total lines) covering emergence detection, evidence credibility, behavioral resonance, symbol intelligence, cross-run registry, forensic audit, protocol shield, and more. Many of these are display-only dashboards backed by real data, but the operator cannot take meaningful action from them. They observe but cannot intervene.

**Overall verdict:** The engine is real and deep. The product layer on top of it is not yet matching the engine's sophistication. An acquirer would see genuine IP in the cognition pipeline, genuine data defensibility in the constraint selection and decision certificate systems, and genuine differentiation — but would also see a product that doesn't yet *show* what makes it different. The gap between what it does and what it shows is the primary expansion surface.

---

## Section 2: Reality Scan — Claimed vs. Actual

### Classification Taxonomy

Each system is classified using one of these exact labels:
- **Fully implemented** — Backend and frontend both operational, end-to-end flow works
- **Partially implemented** — Core logic exists but incomplete, missing flow steps, or thin UX
- **Cosmetic only** — UI elements exist but no real behavior behind them
- **Architecturally described but not operational** — Types/interfaces defined, code scaffolded, but not executing
- **Present in backend but not surfaced to users** — Backend computes/stores data that the frontend never renders
- **Present in UI but not backed by real behavior** — Frontend displays controls/pages with no substantive backend logic
- **Admin-only (no user exposure)** — Fully operational but restricted to admin panel

### Fully Implemented

| System | Status | Evidence (file, function, interface) |
|--------|--------|--------------------------------------|
| **Phase Pipeline (24+ phases)** | Fully implemented | `server/lib/runtime/phase-controller.ts` (3,963 lines). Executes phase_1–phase_24, psych_1–psych_10 via `executePhase()`. Each phase dispatched through `executors/phase-executor.ts` (440 lines) and `executors/phase-9b-executor.ts` (1,837 lines). Phase outputs stored via `storage.updateSessionPhase()`. |
| **Execution Governor** | Fully implemented | `server/lib/runtime/execution-governor.ts` (1,009 lines). `classifyGovernorTier()` uses `ClassifierWeights` (w1–w5) to compute LOW/MEDIUM/HIGH. `detectPhaseRoute()` returns `RouteDetectionResult` with profile, phaseIds, complexityTier. `evaluateRouteAdaptation()` produces `RouteAdaptation` (added/removed/reasons). |
| **Cognitive Router** | Fully implemented | `server/lib/runtime/cognitive-router.ts` (147 lines). `routeCognitiveIntensity(governorTier, userInput)` returns `CognitiveRouterResult` with `cognitiveTier` (bypass/lightweight/standard/full), boolean flags for requiresProblemModel/Hypotheses/AdversarialChallenge/UncertaintyMap. Uses `countAmbiguitySignals()` (10 regex patterns) and `countConstraintSignals()` (4 regex patterns). |
| **Cognitive Model Builder** | Fully implemented | `server/lib/runtime/cognitive-model-builder.ts` (249 lines). `buildProblemModel(userInput)` calls LLM, returns `ProblemModel` with entities, goals, constraints, knownFacts, unknowns, assumptions (`ProblemAssumption` with type/fragility/supportedBy), causalLinks (`CausalLink` with from/to/strength/reversible), decisionAxes, failureModes, confidenceNotes, modelHash. |
| **Hypothesis Generator** | Fully implemented | `server/lib/runtime/hypothesis-generator.ts` (217 lines). `generateHypotheses(userInput, problemModel, maxHypotheses)` returns `HypothesisGenerationResult` with 2–4 `Hypothesis` objects (id, label, summary, supportingEvidence[], keyAssumptions[], mainRisk, whatWouldDisconfirmIt, relativeStrengthInitial). |
| **Adversarial Challenge** | Fully implemented | `server/lib/runtime/adversarial-challenge.ts` (607 lines). `challengeLeadingHypothesis()` returns `AdversarialChallengeResult` with `ChallengeCategory[]` (5 categories × 3 severities), `AssumedFragility[]` (collapsed/weakened/held), survivesChallenge, requiresReselection. `runMultiAngleAdversarialAttack()` returns `MultiAngleAdversarialResult` with 4 attack types (contradiction_injection, hidden_variable_attack, incentive_misalignment, data_integrity_attack). |
| **Uncertainty Map** | Fully implemented | `server/lib/runtime/uncertainty-map.ts` (278 lines). `buildUncertaintyMap(problemModel, hypothesisResult, adversarialResult)` returns `UncertaintyMap` with supportedClaims, assumptionsInPlay, uncertainButRelevant, criticalUnknowns, fragileInferences, confidenceLevelByAxis, overallCertaintyScore, certificationEligible. Deterministic — no LLM calls. |
| **Evidence Grounding** | Fully implemented | `server/lib/runtime/evidence-grounding.ts` (818 lines). Four-layer grounding: `FourLayerGroundingType` (VERIFIED_FACT/INFERRED/ASSUMPTION/SPECULATIVE). `ClaimRegistry` with `ClaimRegistryEntry[]` (claim_type, grounding_class, dependency_chain, decision_relevance, if_wrong_impact). `EvidenceGroundingGateResult` with `EpistemicGroundingVerdict` (grounded/partially_grounded/weakly_grounded/ungrounded). |
| **Constraint Selection Engine** | Fully implemented | `server/lib/runtime/constraint-selection-engine.ts` (1,996 lines). Six `ConstraintCategory` values (survival/dependency/time/irreversibility/structural/opportunity) with regex keyword banks. Tournament elimination via `ConstraintEliminationRound[]`. `ConstraintSelection` with dominant constraint, `SelectionStrictMode`, pairwise criteria. Semantic clustering via `SEMANTIC_CLUSTERS` (5 clusters) to prevent duplicates. |
| **Corruption Detection** | Fully implemented | `server/lib/runtime/corruption-detector.ts` (370 lines). `DOMAIN_KEYWORD_BANKS` for 10 domains (music, cooking, medical, legal, software, finance, real_estate, education, sports, automotive). `DYNAMIC_CORRUPTION_THRESHOLD = 0.40`. `inferInputDomains()` → `buildDomainSignals()` → cross-domain contamination check. `RunIntegrity` tracks corruptedPhases, recovery attempts (max 2 via `MAX_CORRUPTION_RECOVERY_ATTEMPTS`). |
| **Semantic Verification** | Fully implemented | `server/lib/runtime/semantic-verifier.ts` (174 lines). `runInterPhaseSemanticVerification()` returns `SemanticVerificationResult` (coherenceScore 0-10, contradictionDetected, unsupportedInference, verdict: pass/repairable/major_failure/skip). Uses `SEMANTIC_VERIFICATION_MODEL = "gpt-4.1-mini"`. Auto-retry on non-pass with failure context injection. Skips when ≤3 phases in route. |
| **Spine Generator + Integrity** | Fully implemented | `server/lib/runtime/spine-generator.ts` (293 lines). `RuntimeSpine` per phase (tone/identity/legal locks, keyFindings, reloadTriggers). `validateSpineIntegrity()` returns `SpineIntegrityResult` with entityGroundingPassed (threshold: `SPINE_GROUNDING_ENFORCEMENT_THRESHOLD = 0.10`), contradictionDetected (via regex pattern pairs), enforcement_verdict (pass/degraded/fail). |
| **Final Answer Synthesizer** | Fully implemented | `server/lib/runtime/final-answer-synthesizer.ts` (6,170 lines). `SynthesisResult` includes synthesizedOutput, qualityPass, resynthesized, synthesisModeUsed, unstableOutput, volatilityRatio, breachTrace (`BreachTrace` with firstCorruptedLayer/cascade/finalState), intentCoveragePass, contradictionFlags. `QualityCheckResult` checks: factualLookup, relevancePass, genericPass, directnessPass, prohibitedContentPass, rawPhaseLeakPass, metaOnlyPass, relativeLengthPass, intentCoveragePass. |
| **Synthesis Correction Layer** | Fully implemented | `server/lib/runtime/synthesis-correction-layer.ts` (3,552 lines). Post-synthesis quality enforcement, output format validation, required section marker verification. |
| **Decision Certificates** | Fully implemented | `server/lib/runtime/decision-certificate-generator.ts` (508 lines). `buildHashChain()` computes SHA-256 chain: step1(sessionId+inputHash+constraintSnapshot) → step2(+validatedFields) → step3(+v2Output) → step4(+validationResults) → step5(+timestampChain). `CertificateValidatedFields` includes decision, primaryRisk, why, reversalCondition, nextAction, confidence. `CertificateTimestampChain` tracks 5 timestamps from sessionCreated to certificateGenerated. |
| **Finalization Gate** | Fully implemented | `server/lib/runtime/finalization-gate.ts` (520 lines). `FinalizationResult` with `FinalStatus` (certified/degraded/failed/hardlocked). `validateFourLayerOutputSections()` checks for 4 required sections (Grounding Summary, Reality Confidence, Consequence Simulation, Adversarial Findings) with both header patterns and content validators. |
| **Pre-Scan Service** | Fully implemented | `server/lib/runtime/pre-scan-service.ts` (198 lines). `runPreScan(userInput)` returns `PreScanResult` with 0–3 `PreScanQuestion` objects (category: contradiction/ambiguity/missing_context). Skips when ≤5 words. Timeout: `PRE_SCAN_TIMEOUT_MS = 5000`. Also exports `detectContradictionFlags()` for post-phase contradiction detection. |
| **Retry Manager** | Fully implemented | `server/lib/runtime/retry-manager.ts` (829 lines). Phase-level retry with context preservation and failure tracking. |
| **Billing/Subscription (PayPal)** | Fully implemented | `shared/schema.ts`: `billingOrgs`, `billingSubscriptions`, `billingUsageRecords` tables. `server/routes.ts` handles plan creation, subscription lifecycle, usage enforcement. `client/src/pages/admin/billing-hub.tsx` aggregates billing admin views. |
| **Authentication (email/password + 2FA TOTP)** | Fully implemented | `shared/schema.ts`: `users` table with passwordHash, totpSecret, emailVerified fields. `server/routes.ts`: registration, login, email verification, password reset endpoints. `client/src/pages/public/profile.tsx`: TOTP setup/verify UI. |
| **BYOK (Bring Your Own Key)** | Fully implemented | Frontend stores keys in sessionStorage. `server/lib/runtime/providers/index.ts`: `resolveServerApiKey()` checks user-provided keys before falling back to server keys. |
| **Multi-Model Comparison** | Fully implemented | `shared/schema.ts`: `comparisonGroupId` column on sessions. `server/routes.ts`: cross-model summary generation. `client/src/pages/public/session-view.tsx`: comparison result rendering. |
| **Referral System** | Fully implemented | `shared/schema.ts`: `referralCodes`, `referralRedemptions` tables. `client/src/App.tsx`: `ReferralRedirect` component at `/refer/:slug`. |
| **Benchmark System** | Fully implemented | `shared/schema.ts`: `benchmarkCases`, `benchmarkRuns`, `benchmarkResults` tables. `client/src/pages/admin/benchmarks.tsx` (1,492 lines). `client/src/pages/public/benchmarks.tsx`. |

### Partially Implemented

| System | Status | Gap | Evidence |
|--------|--------|-----|----------|
| **Deterministic Cognition (Parallel System)** | Implemented but redundant | Separate parallel cognitive pipeline with its own `ProblemModel`, `Hypothesis`, `UncertaintyMap`, `SelectionState` types that differ from the primary modular system. Both execute. | `server/lib/runtime/deterministic-cognition.ts` (961 lines) defines `DeterministicCognitionState` with `EXPECTED_STEP_ORDER = [1,2,3,4,5,6,7,8,9]`. Its `ProblemModel` has snake_case fields (known_facts, causal_links) vs primary system's camelCase (knownFacts, causalLinks). |
| **Pre-Scan Questions UI** | Backend implemented, UI partial | Pre-scan generates clarifying questions but frontend display/response flow is not prominently surfaced. | `pre-scan-service.ts` returns `PreScanQuestion[]` but `client/src/pages/public/home.tsx` handling of these questions is embedded in the 1,943-line monolith without dedicated UI components. |
| **Adaptive Memory** | Backend implemented, UI partial | Memory entries stored, memory page exists, but influence on new analyses is not visibly indicated. | `server/lib/runtime/adaptive-memory-engine.ts` exists. `shared/schema.ts` has `adaptiveMemoryEntries` table. `client/src/pages/public/memory.tsx` exists at `/memory`. No visible "memory influenced this analysis" indicator in session results. |
| **EXPRESS Mode** | Implemented but thin | Toggle exists, governor handles it, but no distinct UX treatment, output format, or result presentation. | `execution-governor.ts`: `ComplexityTier` includes "express". `home.tsx` has express/analyze toggle. But express output uses same rendering as full analysis — no dedicated express result template. |
| **Outcome Feedback** | Schema present, UI minimal | Feedback collection exists but feedback loop (track record demonstration) is not prominently featured. | `shared/schema.ts`: `outcomeFeedback` table. `client/src/pages/public/evaluate.tsx` at `/evaluate/:token`. No aggregate feedback visibility or track record display. |
| **Calibration Intake** | Schema present, limited use | Used for quality scoring but not surfaced as user-facing calibration. | `shared/schema.ts`: `calibrationProfiles` table. Referenced in runtime but no dedicated UI flow. |

### Present in Backend but Not Surfaced to Users

| System | Status | Gap | Evidence |
|--------|--------|-----|----------|
| **Cognitive Process Visibility** | Present in backend but not surfaced to users | Problem model, hypotheses, adversarial results, uncertainty map, evidence grounding, constraint selection all execute and are stored. Users see text output only. | Backend stores full `DecisionState` (1,510 lines of type definitions in `decision-state.ts`) including all cognitive artifacts. `session-view.tsx` (1,529 lines) renders output text but not structured cognitive state. |
| **Decision State Machine** | Present in backend but not surfaced to users | Complete state machine with selection modes, constraint rankings, elimination rounds computed but not visualized. | `decision-state.ts`: `DecisionState` type includes `SelectionMode`, `ConstraintSelectionTrace`, `WinningCriterion`, `ConstraintEliminationRound[]`. None rendered in UI. |
| **Proof Chain** | Present in backend but not surfaced to users | Hash chain computed and stored but not rendered as visual artifact. | `decision-certificate-generator.ts`: `buildHashChain()` computes 5-step SHA-256 chain. `client/src/pages/public/verify.tsx` exists but doesn't render the chain steps visually. |
| **Trust State** | Present in backend but not surfaced to users | Trust level (trusted/tentative/untrusted) with fragility scores computed but invisible to users. | `deterministic-cognition.ts`: `TrustStateMap` with trust_level, fragility_score, degradation_reasons. Not passed to any frontend component. |
| **Output Status (Certified/Degraded/Failed)** | Present in backend but not surfaced to users | Finalization gate produces status but it's not prominently displayed. | `finalization-gate.ts`: `FinalStatus` (certified/degraded/failed/hardlocked). Stored in session record. Not rendered as a prominent badge in session view. |
| **Cross-Run Pattern Engine** | Present in backend but not surfaced to users | Patterns detected and shown in admin but not actionable and not visible to end users. | `server/lib/runtime/cross-run-pattern-engine.ts` (667 lines). `client/src/pages/admin/cross-run-registry.tsx` (378 lines) — admin read-only display only. |
| **Resonance Pattern Registry** | Present in backend but not surfaced to users | Patterns registered but no visible learning or adaptation surfaced to users. | `server/lib/runtime/resonance-pattern-registry.ts` (674 lines). `client/src/pages/admin/resonance-patterns.tsx` (380 lines) — admin read-only display only. |

### Admin-Only (No User Exposure)

| System | Backend File (lines) | Admin Page (lines) | Notes |
|--------|---------------------|--------------------|----|
| Emergence Detection | `emergence-detector.ts` (523) | `admin/emergence.tsx` (1,943) | Detects emergent functions. Rich admin UI. Users never see it. |
| Evidence Credibility Engine | `ecpe/credibility-engine.ts` (741) | `admin/evidence-credibility.tsx` (798) | Evaluates evidence credibility. Admin only. |
| Evidence Conflict Engine | `ecre/conflict-engine.ts` (687) | `admin/evidence-conflicts.tsx` (590) | Detects evidence conflicts. Admin only. |
| Symbol Intelligence | `symbol-extractor.ts` | `admin/symbol-intelligence.tsx` (368) | Extracts symbolic patterns. Admin only. |
| Behavioral Resonance | — | `admin/behavioral-resonance.tsx` (861) | Behavioral pattern analysis. Admin only. |
| Forensic Audit | — | `admin/forensic-audit.tsx` (547) | Deep session inspection. Admin only. |
| Protocol Shield | — | `admin/protocol-shield.tsx` (466) | Protocol enforcement visibility. Admin only. |

---

## Section 3: Highest-Value Additions (Ranked)

### Scoring Dimensions

Each recommendation is scored 1–10 on seven dimensions:
- **PI** — Perceived Intelligence: Does this make the product *look* smarter to users?
- **RC** — Real Capability: Does this add genuine new reasoning/analytical power?
- **TR** — Trust: Does this increase user trust in the system's output?
- **PC** — Product Completeness: Does this close a gap that makes the product feel unfinished?
- **DI** — Difficulty: Implementation effort (1=trivial, 10=major project)
- **UR** — Urgency: How quickly does this need to ship? (1=can wait, 10=blocking)
- **AU** — Audience: U=User, A=Admin, E=Enterprise, B=Business

### Tier 1 — Must Add Now

| # | Addition | PI | RC | TR | PC | DI | UR | AU | Description |
|---|---------|----|----|----|----|----|----|-----|------------|
| 3.1 | **Reasoning Process Visualization** | 10 | 2 | 9 | 9 | 6 | 10 | U | Surface cognitive pipeline as visible reasoning trace: Problem Model, Hypotheses, Adversarial Findings, Uncertainty Map, Evidence Classification, Constraint Selection. Data already computed and stored in `DecisionState` (`decision-state.ts`). Frontend rendering needed in `session-view.tsx`. This is the single highest-value addition — the process IS the product. Without it, users cannot distinguish RESONANCE from ChatGPT. |
| 3.2 | **Output Confidence Badge** | 8 | 1 | 10 | 8 | 2 | 9 | U | Display `FinalStatus` (certified/degraded/failed) from `finalization-gate.ts` and `overallCertaintyScore` from `uncertainty-map.ts` prominently on every result. Include explanation: "Certified — all phases passed, evidence grounding verified." Data exists; needs a badge component in session output. |
| 3.3 | **Decision Certificate Card** | 9 | 1 | 9 | 7 | 4 | 8 | U | Render `DecisionCertificate` (from `decision-certificate-generator.ts`) as visual card: decision, primaryRisk, reversalCondition, nextAction, confidence, hash chain. `CertificateValidatedFields` and `CertificateTimestampChain` provide all data. Make downloadable/shareable. Most unique feature, currently invisible. |
| 3.4 | **"What Changed My Answer" Trace** | 10 | 2 | 8 | 6 | 5 | 8 | U | When `SynthesisResult.resynthesized=true`, or `AdversarialChallengeResult.requiresReselection=true`, or `SynthesisResult.intentRepairTriggered=true` — show what changed and why. Source data in `SynthesisResult` (final-answer-synthesizer.ts:35-62) and `AdversarialChallengeResult` (adversarial-challenge.ts:25-37). Strongest proof of genuine reasoning vs. generation. |
| 3.5 | **Route/Mode Transparency** | 7 | 1 | 7 | 7 | 2 | 8 | U | Show `RouteDetectionResult.profile` (full/creative/analysis/psych/express), `ComplexityTier`, and `CognitiveRouterResult.cognitiveTier` in plain language. Source: `execution-governor.ts` and `cognitive-router.ts`. Easiest way to communicate intelligence. |
| 3.6 | **Contradiction Surface** | 7 | 2 | 8 | 5 | 3 | 7 | U | Render `ContradictionFlag[]` (from `SynthesisResult.contradictionFlags` and `pre-scan-service.ts:17-23`) when detected. Each flag has tension, assumptionMade, alternativeInterpretation, sourcePhases. Data already generated; needs rendering component. |

### Tier 2 — Should Add Soon

| # | Addition | PI | RC | TR | PC | DI | UR | AU | Description |
|---|---------|----|----|----|----|----|----|-----|------------|
| 3.7 | **Structured Output Rendering** | 7 | 1 | 6 | 8 | 5 | 6 | U | Parse output sections validated by `REQUIRED_OUTPUT_SECTION_MARKERS` in `finalization-gate.ts:48-69` (Grounding Summary, Reality Confidence, Consequence Simulation, Adversarial Findings) into expandable cards with icons. Currently rendered as monolithic text in `session-view.tsx`. |
| 3.8 | **Evidence Grounding Summary** | 8 | 1 | 9 | 6 | 4 | 6 | U | Display `GroundingCoverage` from `evidence-grounding.ts:36-48`: total claims, verified/inferred/assumed/unknown counts, critical_unverified_claims, grounding_coverage_ratio. Also show `ExternalEvidenceRequirement` (missing_evidence_domains, prompt_class). Rich data already computed. |
| 3.9 | **Assumption Map Display** | 7 | 1 | 8 | 5 | 3 | 6 | U | Render `ProblemModel.assumptions` (`ProblemAssumption[]` from `cognitive-model-builder.ts:18-23`) with type (explicit/inferred/implicit), fragility (solid/moderate/fragile), supportedBy. Cross-reference with `AdversarialChallengeResult.assumptionFragility` (collapsed/weakened/held). |
| 3.10 | **Onboarding Flow** | 5 | 1 | 5 | 8 | 5 | 6 | U | First-use explanation, sample analysis with visible reasoning trace, 3-5 calibrated example prompts. Addresses cold-start confusion. Currently `home.tsx` opens directly to input with no orientation. |
| 3.11 | **Admin Action Capabilities** | 3 | 3 | 4 | 7 | 5 | 5 | A | Re-run sessions, annotate, flag for review, trigger benchmark comparison, export diagnostic bundle. Currently all 30 admin pages are read-only. |
| 3.12 | **Result History with Filters** | 5 | 2 | 4 | 7 | 5 | 5 | U | Filter sessions by route/status/confidence, sort by date/quality, group by topic. Side-by-side comparison. `sessions.tsx` (796 lines) has basic list; needs structured filtering and comparison view. |
| 3.13 | **Loading UX Upgrade** | 4 | 1 | 3 | 6 | 3 | 5 | U | Map phase IDs to human-readable descriptions in `analysis-in-progress-panel.tsx`. Show cognitive tier and estimated time. Currently shows generic phase progress. |
| 3.14 | **Failure Recovery UX** | 4 | 1 | 6 | 6 | 3 | 5 | U | Surface `FinalizationResult.failureReason` and `RunIntegrity.terminalFailureReason` in user language when analysis fails. Currently shows generic errors. |

### Tier 3 — Valuable Later

| # | Addition | PI | RC | TR | PC | DI | UR | AU | Description |
|---|---------|----|----|----|----|----|----|-----|------------|
| 3.15 | **Export/Report Generation** | 4 | 2 | 5 | 6 | 5 | 3 | U/E | PDF/DOCX with reasoning trace, evidence classification, decision certificate, assumption map. Essential for consulting/advisory use cases. |
| 3.16 | **API/Programmatic Access** | 3 | 4 | 3 | 5 | 7 | 3 | E | Documented REST API with structured JSON responses including full `DecisionState`. Schema already has `apiRequestLog` table. |
| 3.17 | **Team/Organization Workspace** | 3 | 3 | 3 | 5 | 8 | 2 | E | Shared sessions, role-based access, shared memory. Schema has `organizations` and `billingOrgs` tables — foundation exists. |
| 3.18 | **Session Refinement** | 6 | 5 | 4 | 4 | 6 | 3 | U | "Continue analysis with new information" — carry forward ProblemModel, ConstraintSelection, prior analysis as context. |
| 3.19 | **Regression Detection Dashboard** | 3 | 3 | 4 | 4 | 5 | 3 | A | Track certification rates, corruption rates, adversarial survival rates over time. Alert on degradation. |
| 3.20 | **Demo/Investor Mode** | 2 | 1 | 2 | 3 | 3 | 3 | B | Curated walkthrough with pre-computed results and annotations. Low effort, high narrative value. |
| 3.21 | **Memory Influence Transparency** | 5 | 2 | 6 | 3 | 4 | 2 | U | Show when adaptive memory entries influenced analysis. Source: `adaptive-memory-engine.ts`. |
| 3.22 | **Side-by-Side Comparison View** | 5 | 2 | 3 | 4 | 5 | 2 | U | Compare two analyses section-by-section, highlight divergences. Multi-model comparison already exists (`comparisonGroupId`) but lacks structured visual comparison. |

---

## Section 4: Missing UX/Product Layers

### 4.1 Output Presentation
- **Problem:** Analysis output is a monolithic text block. `finalization-gate.ts` validates 4 required sections (Grounding Summary, Reality Confidence, Consequence Simulation, Adversarial Findings) via `REQUIRED_OUTPUT_SECTION_MARKERS` (lines 48-69) — confirming the backend expects structured output — but the frontend renders it as plain text in `session-view.tsx`.
- **Fix:** Parse output sections using the same regex patterns from `REQUIRED_OUTPUT_SECTION_MARKERS` and render as expandable cards.

### 4.2 Mode Selection UX
- **Problem:** EXPRESS vs ANALYZE toggle exists in `home.tsx` but provides no explanation. `ComplexityTier` (express/low-depth/standard/deep) from `execution-governor.ts:12` determines phase count, but users don't see this.
- **Fix:** Mode descriptors with phase count and capability differences.

### 4.3 Empty States
- **Problem:** New users with no sessions see empty pages without guidance.
- **Fix:** Contextual empty states with example prompts calibrated to system strengths.

### 4.4 Loading/Progress UX
- **Problem:** `analysis-in-progress-panel.tsx` shows phase IDs (phase_1, phase_2...) without human-readable descriptions.
- **Fix:** Map phase IDs to descriptions: "Building problem model...", "Generating competing hypotheses...", "Running adversarial challenge...", "Mapping evidence grounding..."

### 4.5 Session Continuity
- **Problem:** Each analysis is standalone. No "refine" or "continue" action. `ProblemModel` and `ConstraintSelection` from a prior session could seed a refinement run.
- **Fix:** "Refine" button on completed sessions that pre-populates context from prior cognitive state.

### 4.6 Failure Recovery UX
- **Problem:** Failures (hardlocked, unrecoverable corruption) show generic errors. `RunIntegrity.terminalFailureReason` (from `corruption-detector.ts:8`) and `FinalizationResult.failureReason` (from `finalization-gate.ts:24`) contain specific reasons that are not surfaced.
- **Fix:** Translate failure reasons to user language. Example: "Unrecoverable domain contamination — the analysis mixed unrelated domains. Try rephrasing your question."

### 4.7 Side-by-Side Versioning
- **Problem:** `comparisonGroupId` exists in schema for multi-model comparison, but no section-aligned visual comparison exists.
- **Fix:** Structured comparison view aligning output sections, highlighting divergences between models/runs.

### 4.8 Answer Confidence Signaling
- **Problem:** `UncertaintyMap.overallCertaintyScore` (from `uncertainty-map.ts:13`) and `FinalizationResult.finalStatus` (from `finalization-gate.ts:15`) are computed but not prominently displayed.
- **Fix:** Confidence badge component on every result.

### 4.9 Cold-Load Readability
- **Problem:** `home.tsx` (1,943 lines, 35+ useState hooks) makes it hard to scan the product's value proposition on first visit.
- **Fix:** Separate hero/explanation section from input area. Extract state management to custom hooks.

---

## Section 5: Missing Cognition/Integrity Layers

### 5.1 Contradiction Detection — User Surfacing
- **Status:** Implemented at 4 levels: pre-scan (`PreScanQuestion` with category "contradiction"), spine integrity (`validateSpineIntegrity()` contradiction detection), semantic verifier (`SemanticVerificationResult.contradictionDetected`), synthesis (`ContradictionFlag[]` in `SynthesisResult`).
- **Gap:** None of these reach the user. Render `ContradictionFlag` (tension, assumptionMade, alternativeInterpretation, sourcePhases) when detected.

### 5.2 Route Escalation/De-Escalation Visibility
- **Status:** `RouteAdaptation` (`execution-governor.ts:6-10`) tracks added/removed phases with reasons. `evaluateRouteAdaptation()` fires mid-analysis.
- **Gap:** Invisible to users. Surfacing this communicates adaptive intelligence.

### 5.3 Output Self-Critique Visibility
- **Status:** `QualityCheckResult` (`final-answer-synthesizer.ts:64-81`) checks 10+ dimensions. `SynthesisResult` tracks resynthesized, intentRepairTriggered, postSynthesisRepairTriggered.
- **Gap:** Users don't see when quality checks fail and trigger re-synthesis. This is the system's self-correction — the most trust-building behavior — and it's hidden.

### 5.4 Phase Contribution Visibility
- **Status:** Phase outputs stored per phase. Session view can show them.
- **Gap:** No structured rendering of what each phase *contributed* to the final answer. Phase outputs shown as raw text.

### 5.5 Memory Influence Transparency
- **Status:** `adaptive-memory-engine.ts` stores cross-session memory. Memory page at `/memory`.
- **Gap:** No "memory influenced this analysis" indicator on results. Users don't know when prior context is applied.

### 5.6 Anti-Generic Safeguard Visibility
- **Status:** `QualityCheckResult.genericPass` enforces specificity. Synthesis correction layer re-runs on generic output.
- **Gap:** When corrected for genericity, no indication is shown. This is trust-building behavior that remains invisible.

### 5.7 "What Would Change This" Section
- **Status:** `Hypothesis.whatWouldDisconfirmIt` and `UncertaintyMap.criticalUnknowns` contain this data.
- **Gap:** No dedicated section: "If [critical unknown] resolves differently, recommendation shifts from [A] to [B]."

### 5.8 Duplicate Cognition System
- **Status:** `deterministic-cognition.ts` (961 lines) has its own `ProblemModel` (snake_case), `Hypothesis` (with `HypothesisScores` and `AdversarialResult`), `UncertaintyMap`, `SelectionState`, `TrustStateMap`, `CognitionPipelineResult` — all separate from the primary modular system in `cognitive-model-builder.ts`, `hypothesis-generator.ts`, `adversarial-challenge.ts`, `uncertainty-map.ts`.
- **Gap:** Two parallel cognition systems with different interfaces create maintenance burden, potential behavioral inconsistency, and confuse code readers. Must merge or deprecate one.

---

## Section 6: Admin/Operator/Enterprise Additions

### 6.1 Current Admin Surface Assessment

30 admin pages, 16,644 total lines, organized into hub views:
- **Sessions Hub** (`sessions-hub.tsx`) — Session listing, activity logs
- **Intelligence Hub** — Emergence (1,943 lines), evidence credibility (798), evidence conflicts (590), symbol intelligence (368), behavioral resonance (861), cross-run registry (378), resonance patterns (380)
- **Insights Hub** — Analytics (508), forensic audit (547), explain-it, evaluations (441)
- **Billing Hub** — Plans (666), orgs (347), keys, pricing (323), usage (586)
- **Settings Hub** — General settings, rules/protocols, protection/shield (466)
- **Operations Dashboard** (625 lines) — System monitoring
- **Requests Hub** — Access requests (365), invites (2,028)
- **Downloads Hub** — Export management
- **Benchmarks** (1,492 lines) — Benchmark case management

**Assessment:** Breadth is impressive. Actionability is shallow — all pages are read-only.

### 6.2 Missing Admin Capabilities

| Capability | PI | RC | TR | PC | DI | UR | AU | Notes |
|-----------|----|----|----|----|----|----|-----|-------|
| **Session Re-Run** | 3 | 4 | 3 | 6 | 4 | 5 | A | Re-run any session with different parameters (model, tier, route) |
| **Session Annotation** | 2 | 2 | 3 | 6 | 3 | 5 | A | Operator notes, quality flags, review status |
| **Quality Score Dashboard** | 3 | 3 | 4 | 5 | 5 | 4 | A | Certification rate, confidence trends, corruption rate over time |
| **Prompt/Output Inspector** | 3 | 3 | 3 | 4 | 4 | 4 | A | Side-by-side system prompts vs model responses per phase |
| **Route Analytics** | 2 | 3 | 2 | 4 | 4 | 3 | A | Route selection breakdown, phase skip frequency, phase failure rates |
| **Failure Analytics** | 3 | 3 | 4 | 4 | 4 | 4 | A | Failure mode dashboard: corruption categories, quality check failures, timeouts |
| **Model Performance Comparison** | 3 | 4 | 3 | 3 | 5 | 3 | A | Quality metrics by model across similar inputs |
| **Output Quality Monitoring** | 3 | 3 | 4 | 3 | 5 | 3 | A | Automated quality scoring with degradation alerts |
| **Audit Export Bundle** | 2 | 2 | 5 | 4 | 4 | 3 | A/E | One-click full session diagnostic export (JSON/PDF) |
| **Version Tracking** | 1 | 2 | 2 | 3 | 4 | 2 | A | Config changes correlated with quality metric changes |
| **Demo Mode** | 2 | 1 | 1 | 2 | 3 | 3 | B | Curated demo for sales/investor presentations |
| **API Usage Dashboard** | 1 | 2 | 2 | 3 | 4 | 1 | A/E | Usage tracking when programmatic access ships. Schema has `apiRequestLog` table. |

### 6.3 Enterprise Readiness Gaps

| Requirement | Current Status | Gap | Evidence |
|------------|---------------|-----|----------|
| Multi-tenant isolation | Schema has `organizations`, `billingOrgs` tables | No workspace-level query isolation enforced in `storage.ts` | `storage.ts` queries use userId but not orgId for session filtering |
| Role-based access | `AdminGuard` component in App.tsx | Binary admin/non-admin only — no analyst, reviewer, billing admin roles | `client/src/components/admin-guard.tsx` checks single admin flag |
| SSO/SAML | Not implemented | Email/password + TOTP only | `shared/schema.ts` users table: only passwordHash, totpSecret auth fields |
| Audit log export | Data exists in `auditLogEntries` table | No structured export format for SOC 2 compliance | `shared/schema.ts` has table; no export endpoint in routes.ts |
| Data retention policies | Not implemented | No automated data lifecycle management | No TTL or retention config in schema or routes |
| SLA monitoring | Not implemented | No uptime, latency, or quality SLA tracking | No SLA-related tables or monitoring endpoints |

---

## Section 7: Cleanup/Removal Recommendations

### 7.1 Critical Cleanup

#### 7.1.1 Merge or Deprecate `deterministic-cognition.ts`
- **File:** `server/lib/runtime/deterministic-cognition.ts` (961 lines)
- **Problem:** Parallel cognitive pipeline with its own type system (snake_case `ProblemModel`, separate `Hypothesis` with `HypothesisScores`, separate `UncertaintyMap`, `SelectionState`, `TrustStateMap`, `CognitionPipelineResult`, `EXPECTED_STEP_ORDER = [1-9]`). Duplicates functionality of primary modular system (`cognitive-model-builder.ts` + `hypothesis-generator.ts` + `adversarial-challenge.ts` + `uncertainty-map.ts`).
- **Recommendation:** Deprecate this file. Audit any unique logic (e.g., `anti_rationalization_locked`, `revision_used` in `DeterministicCognitionState`) and migrate to primary pipeline types. Remove the parallel type definitions.

#### 7.1.2 Split `routes.ts`
- **File:** `server/routes.ts` (17,686 lines)
- **Problem:** Single file handles all HTTP routing — auth, sessions, admin, billing, public API, benchmarks, referrals, memory, organizations, etc.
- **Recommendation:** Split into domain-specific files: `routes/auth.ts`, `routes/sessions.ts`, `routes/admin.ts`, `routes/billing.ts`, `routes/public.ts`. Express router composition makes this straightforward.

#### 7.1.3 Split `home.tsx`
- **File:** `client/src/pages/public/home.tsx` (1,943 lines)
- **Problem:** 35+ useState hooks managing input state, analysis state, session history, pre-scan flow, mode selection, progress tracking, result display.
- **Recommendation:** Extract to custom hooks (`useAnalysisState`, `useSessionHistory`, `usePreScan`) and child components (ResultDisplay, SessionHistorySidebar). `command-input.tsx` and `analysis-in-progress-panel.tsx` already demonstrate the extraction pattern.

#### 7.1.4 Split `final-answer-synthesizer.ts`
- **File:** `server/lib/runtime/final-answer-synthesizer.ts` (6,170 lines)
- **Problem:** Handles synthesis, quality checking, intent verification, intent repair, post-synthesis repair, breach tracing, volatility analysis.
- **Recommendation:** Extract `QualityGate` (quality checking logic), `IntentVerifier` (intent coverage/repair), `BreachTracer` into separate modules.

### 7.2 Moderate Cleanup

| File | Lines | Action | Reason |
|------|-------|--------|--------|
| `synthesis-correction-layer.ts` | 3,552 | Split into correction rules + enforcement engine | Single file doing multiple concerns |
| Admin redirect routes in App.tsx | 7 routes | Remove after confirming no external dependencies | `/audit-logs`, `/analytics`, `/forensic-audit`, `/protocols`, `/protocol-shield`, `/explain`, `/invites` all redirect — dead route accumulation |
| `specialized-prompts.ts` + `shielded-prompts.ts` | 1,766 + 1,237 | Audit for overlap, merge or clearly delineate | Two large prompt files with potentially overlapping prompt content |
| Legacy route delegates in `execution-governor.ts` | lines 28-40 | Remove if unused | `_legacyDetect`, `_legacyAdapt`, `_legacyApply` registered via `registerLegacyRouteDelegates()` — suggests migration debt |

### 7.3 Low Priority Cleanup

| File | Lines | Action | Reason |
|------|-------|--------|--------|
| `decision-serializers.ts` | 1,061 | Audit active usage | Large utility file — verify all serializers are called |
| `decision-validators.ts` | 1,452 | Audit active usage | Large validation file — verify all validators are called |
| Display-only admin pages | Various | Evaluate value | Several admin pages show data with no action capability — assess if they justify their maintenance cost |

### 7.4 Overbuilding Assessment

These systems are implemented but their user-impact-to-engineering-cost ratio is questionable:

| System | Backend Lines | Admin Lines | Question |
|--------|-------------|-------------|----------|
| **Emergence Detector** | 523 | 1,943 | Who acts on "emergent function" detection? If no one, this is 2,466 lines of intellectual overhead. |
| **Symbol Intelligence** | symbol-extractor.ts | 368 | Are symbolic pattern extractions driving any user-facing feature or operational decision? |
| **Behavioral Resonance** | — | 861 | What concrete action does behavioral pattern analysis enable? |
| **Resonance Pattern Registry** | 674 | 380 | Patterns are registered. What changes as a result? |

**These are not bad systems.** They demonstrate deep thinking. But they represent engineering investment not translating into user-perceived value. Either surface them to users as visible analytical depth or deprioritize maintenance.

---

## Section 8: Priority Build Plan

### Phase 1 — Must Add Now (Weeks 1–3)
*Objective: Make the intelligence visible. Close the gap between what the engine does and what users see.*

| # | Item | DI | Rationale |
|---|------|----|----|
| 1 | **Output Confidence Badge** — `FinalStatus` + `overallCertaintyScore` on every result | 2 | Lowest effort, highest trust impact. Data exists in `FinalizationResult` and `UncertaintyMap`. |
| 2 | **Route/Mode Transparency** — Show route profile, complexity tier, cognitive tier | 2 | Data exists in `RouteDetectionResult` and `CognitiveRouterResult`. Plain-language rendering only. |
| 3 | **Reasoning Trace Panel** — Collapsible panel with ProblemModel, Hypotheses, Adversarial, Assumptions, Evidence, Constraints | 6 | The single most important differentiator. `DecisionState` contains all data. Needs structured rendering component. |
| 4 | **Decision Certificate Card** — Visual card from `CertificateValidatedFields` + `CertificateTimestampChain` + hash chain | 4 | Most unique feature. Data in `decision-certificate-generator.ts`. Needs card component. |
| 5 | **"What Changed" Trace** — Show resynthesis/reselection/repair events | 5 | Source: `SynthesisResult` flags (resynthesized, intentRepairTriggered, postSynthesisRepairTriggered) and `AdversarialChallengeResult` (requiresReselection, reselectionReason). |
| 6 | **Contradiction Surface** — Render `ContradictionFlag[]` when detected | 3 | Data in `SynthesisResult.contradictionFlags` and `pre-scan-service.ts`. Needs display component. |

### Phase 2 — Should Add Soon (Weeks 4–9)
*Objective: Product completeness, UX polish, admin actionability, code health.*

| # | Item | DI | Rationale |
|---|------|----|----|
| 7 | **Structured Output Rendering** — Section cards from `REQUIRED_OUTPUT_SECTION_MARKERS` patterns | 5 | Transforms text wall into structured insight. Backend already validates sections exist. |
| 8 | **Evidence Grounding Summary** — `GroundingCoverage` display | 4 | Data computed in `evidence-grounding.ts`. Needs summary component. |
| 9 | **Assumption Map** — `ProblemAssumption[]` with fragility cross-referenced with `AssumedFragility[]` | 3 | Data from `cognitive-model-builder.ts` and `adversarial-challenge.ts`. |
| 10 | **Onboarding Flow** — First-use orientation + example prompts | 5 | Addresses new-user confusion. No backend changes. |
| 11 | **Admin Session Actions** — Re-run, annotate, flag, export on admin views | 5 | Makes admin surface actionable. |
| 12 | **Quality Dashboard** — Aggregate quality metrics with trends | 5 | Operational monitoring. Data available from session records. |
| 13 | **Split routes.ts** — Domain-specific route files | 4 | Code health. Express router composition. |
| 14 | **Deprecate deterministic-cognition.ts** — Merge unique logic, remove duplicates | 4 | Architectural debt cleanup. |
| 15 | **Loading UX Upgrade** — Phase-to-description mapping | 3 | Better progress communication. |
| 16 | **Failure Recovery UX** — Surface `terminalFailureReason` and `failureReason` | 3 | Better error handling. |

### Phase 3 — Valuable Later (Weeks 10–20)
*Objective: Enterprise readiness, advanced features, scale.*

| # | Item | DI | Rationale |
|---|------|----|----|
| 17 | **Session Refinement** — "Continue with new info" flow | 6 | Session continuity. Requires carrying forward `ProblemModel` + `ConstraintSelection`. |
| 18 | **Side-by-Side Comparison** — Section-aligned visual comparison | 5 | Analytical depth. Builds on existing `comparisonGroupId`. |
| 19 | **Export/Report Generation** — PDF/DOCX with reasoning trace | 5 | Professional use cases. |
| 20 | **Programmatic API** — Documented REST with structured JSON | 7 | Enterprise/developer channel. Schema has `apiRequestLog` table. |
| 21 | **Team Workspace** — Shared sessions, RBAC | 8 | Enterprise. Foundation in `organizations`/`billingOrgs` tables. |
| 22 | **Audit Export Bundle** — SOC 2-style structured export | 4 | Compliance readiness. |
| 23 | **Memory Influence Transparency** — Indicator when memory affects analysis | 4 | Trust in adaptive behavior. |
| 24 | **File splits** — home.tsx, final-answer-synthesizer.ts, synthesis-correction-layer.ts | 5 | Long-term maintainability. |
| 25 | **Route/Failure Analytics** — Admin analytics on selection patterns and failure modes | 4 | Operational insight. |
| 26 | **Demo/Investor Mode** — Curated walkthrough with annotations | 3 | Sales asset. |

---

## Appendix A: File Size Reference (Verified via `wc -l`)

| File | Lines |
|------|-------|
| `server/routes.ts` | 17,686 |
| `server/lib/runtime/final-answer-synthesizer.ts` | 6,170 |
| `server/lib/runtime/phase-controller.ts` | 3,963 |
| `server/storage.ts` | 3,867 |
| `server/lib/runtime/synthesis-correction-layer.ts` | 3,552 |
| `client/src/pages/session-runner.tsx` | 2,334 |
| `client/src/pages/admin/invites.tsx` | 2,028 |
| `server/lib/runtime/constraint-selection-engine.ts` | 1,996 |
| `client/src/pages/public/home.tsx` | 1,943 |
| `client/src/pages/admin/emergence.tsx` | 1,943 |
| `server/lib/runtime/executors/phase-9b-executor.ts` | 1,837 |
| `server/lib/runtime/specialized-prompts.ts` | 1,766 |
| `shared/schema.ts` | 1,617 |
| `client/src/pages/public/session-view.tsx` | 1,529 |
| `client/src/pages/audit-logs.tsx` | 1,516 |
| `server/lib/runtime/decision-state.ts` | 1,510 |
| `server/lib/runtime/decision-validators.ts` | 1,452 |
| `server/lib/runtime/shielded-prompts.ts` | 1,237 |
| `server/lib/runtime/decision-serializers.ts` | 1,061 |
| `server/lib/runtime/execution-governor.ts` | 1,009 |
| `server/lib/runtime/deterministic-cognition.ts` | 961 |
| `client/src/pages/admin/behavioral-resonance.tsx` | 861 |
| `server/lib/runtime/retry-manager.ts` | 829 |
| `server/lib/runtime/evidence-grounding.ts` | 818 |
| `client/src/pages/admin/evidence-credibility.tsx` | 798 |
| `client/src/pages/sessions.tsx` | 796 |
| `client/src/pages/dashboard.tsx` | 795 |

## Appendix B: Traceability Index

This index maps each major claim in this report to its source evidence.

| Claim | Source File | Source Function/Type/Line |
|-------|-----------|--------------------------|
| Phase pipeline executes phase_1–phase_24 | `server/lib/runtime/phase-controller.ts` | `executePhase()` dispatches by phaseId |
| Governor classifies LOW/MEDIUM/HIGH | `server/lib/runtime/execution-governor.ts` | `classifyGovernorTier()`, `GovernorTier` type (line 43) |
| Cognitive router has 4 tiers | `server/lib/runtime/cognitive-router.ts` | `CognitiveTier` type (line 3): "bypass" \| "lightweight" \| "standard" \| "full" |
| Problem model extracts 10 fields | `server/lib/runtime/cognitive-model-builder.ts` | `ProblemModel` interface (lines 3-16) |
| Hypotheses include disconfirmation | `server/lib/runtime/hypothesis-generator.ts` | `Hypothesis` interface (lines 4-13), field `whatWouldDisconfirmIt` |
| Adversarial has 5 challenge categories | `server/lib/runtime/adversarial-challenge.ts` | `ADVERSARIAL_CHALLENGE_PROMPT` (lines 77-97), `ChallengeCategory` type (lines 39-43) |
| Multi-angle has 4 attack types | `server/lib/runtime/adversarial-challenge.ts` | `MultiAngleAttackType` type (line 5) |
| Evidence grounding has 4-layer classification | `server/lib/runtime/evidence-grounding.ts` | `FourLayerGroundingType` type (line 8) |
| Constraint selection has 6 categories | `server/lib/runtime/constraint-selection-engine.ts` | `CATEGORY_KEYWORDS` (lines 28-53) |
| Corruption detector covers 10 domains | `server/lib/runtime/corruption-detector.ts` | `DOMAIN_KEYWORD_BANKS` (lines 41-52) |
| Corruption threshold is 0.40 | `server/lib/runtime/corruption-detector.ts` | `DYNAMIC_CORRUPTION_THRESHOLD` (line 83) |
| Semantic verifier uses gpt-4.1-mini | `server/lib/runtime/semantic-verifier.ts` | `SEMANTIC_VERIFICATION_MODEL` (line 15) |
| Spine grounding threshold is 10% | `server/lib/runtime/spine-generator.ts` | `SPINE_GROUNDING_ENFORCEMENT_THRESHOLD = 0.10` (line 34) |
| Quality gate checks 10+ dimensions | `server/lib/runtime/final-answer-synthesizer.ts` | `QualityCheckResult` interface (lines 64-81): factualLookup, relevancePass, genericPass, directnessPass, prohibitedContentPass, rawPhaseLeakPass, metaOnlyPass, relativeLengthPass, intentCoveragePass, borderlineValidShortOutput |
| Synthesis has breach tracing | `server/lib/runtime/final-answer-synthesizer.ts` | `BreachTrace` interface (lines 21-25): firstCorruptedLayer, cascade, finalState |
| Certificate uses 5-step SHA-256 chain | `server/lib/runtime/decision-certificate-generator.ts` | `buildHashChain()` (lines 37-52) |
| Finalization requires 4 output sections | `server/lib/runtime/finalization-gate.ts` | `REQUIRED_OUTPUT_SECTION_MARKERS` (lines 48-69) |
| Pre-scan timeout is 5 seconds | `server/lib/runtime/pre-scan-service.ts` | `PRE_SCAN_TIMEOUT_MS = 5000` (line 71) |
| Deterministic cognition has 9-step pipeline | `server/lib/runtime/deterministic-cognition.ts` | `EXPECTED_STEP_ORDER = [1,2,3,4,5,6,7,8,9]` (line 100) |
| Deterministic cognition duplicates primary types | `server/lib/runtime/deterministic-cognition.ts` | Separate `ProblemModel` (lines 6-16), `Hypothesis` (lines 33-43), `UncertaintyMap` (lines 45-51), `SelectionState` (lines 59-68) |
| Schema has 78 tables | `shared/schema.ts` | `grep -c "pgTable(" shared/schema.ts` = 78 |
| 57 frontend pages | `client/src/pages/` | `ls client/src/pages/**/*.tsx client/src/pages/*.tsx \| wc -l` = 57 |
| 86 runtime files | `server/lib/runtime/` | `ls server/lib/runtime/*.ts server/lib/runtime/**/*.ts \| wc -l` = 86 |
| Total runtime lines 48,555 | `server/lib/runtime/` | `wc -l` sum of all runtime files |
| Admin pages total 16,644 lines | `client/src/pages/admin/` | `wc -l client/src/pages/admin/*.tsx` sum |
| AdminGuard is binary admin/non-admin | `client/src/components/admin-guard.tsx` | Checks single admin flag, no granular roles |
| Organizations table exists | `shared/schema.ts` | `organizations` and `billingOrgs` pgTable definitions |
| Adaptive memory table exists | `shared/schema.ts` | `adaptiveMemoryEntries` pgTable definition |
| Outcome feedback table exists | `shared/schema.ts` | `outcomeFeedback` pgTable definition |
| API request log table exists | `shared/schema.ts` | `apiRequestLog` pgTable definition |
| Referral tables exist | `shared/schema.ts` | `referralCodes`, `referralRedemptions` pgTable definitions |
| Benchmark tables exist | `shared/schema.ts` | `benchmarkCases`, `benchmarkRuns`, `benchmarkResults` pgTable definitions |

## Appendix C: Verification Outputs

Raw command outputs used to verify all quantitative claims in this report.

**Backend core line counts:**
```
$ wc -l server/routes.ts server/storage.ts shared/schema.ts
  17686 server/routes.ts
   3867 server/storage.ts
   1617 shared/schema.ts
  23170 total
```

**Runtime file count and total lines:**
```
$ ls server/lib/runtime/*.ts server/lib/runtime/**/*.ts | wc -l
86

$ wc -l server/lib/runtime/*.ts server/lib/runtime/**/*.ts | tail -1
  48555 total
```

**Frontend page count:**
```
$ ls client/src/pages/**/*.tsx client/src/pages/*.tsx | wc -l
57
```

**Admin page total lines:**
```
$ wc -l client/src/pages/admin/*.tsx | tail -1
 16644 total
```

**Database table count:**
```
$ grep -c "pgTable(" shared/schema.ts
78
```

**No "cosmetic only" or "present in UI but not backed by real behavior" systems were confirmed during this scan.** All UI elements inspected had corresponding backend logic. This finding is based on static code analysis of all 57 frontend pages and their corresponding backend routes/storage calls — runtime behavioral verification was not performed. Where features are thin, they are classified as "partially implemented" with specific evidence of what is missing.

---

*End of scan. This report covers every major system in the RESONANCE codebase. No features were implemented, modified, or deleted. All recommendations are structural observations for prioritization. All line counts verified via `wc -l`. All type/interface references verified via file reads.*
