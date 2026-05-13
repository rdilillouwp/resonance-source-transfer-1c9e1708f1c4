> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 37: Knowledge Confidence System, Pre-Scan Service, Anomaly Clustering & Hypothesis Generation
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Knowledge Confidence System

**Key implementation files:**
- `server/lib/runtime/knowledge-confidence.ts`
- `server/lib/runtime/knowledge-gap-detector.ts`
- `server/lib/runtime/uncertainty-map.ts`

### 1.1 Knowledge Confidence Model (`knowledge-confidence.ts`)

A structured epistemic confidence model computed from the intersection of four independent analysis subsystems (ProblemModel, HypothesisGenerationResult, AdversarialChallengeResult, UncertaintyMap).

**Output dimensions:**

| Dimension | Values | Meaning |
|-----------|--------|---------|
| `factual_certainty_level` | `high` / `medium` / `low` / `unknown` | Share of verified facts vs. speculative claims |
| `inference_stability` | `stable` / `sensitive_to_assumptions` / `highly_fragile` | Whether conclusion holds under assumption collapse |
| `evidence_completeness` | `complete` / `partial` / `insufficient` | Whether all required evidence is available |
| `contradiction_pressure` | `none` / `moderate` / `high` | Compound contradiction signal from adversarial challenge |
| `composite_confidence_score` | 0–100 | Weighted composite |
| `certification_eligible` | boolean | Whether score ≥ 40 AND no trust-influence blockers |

**Trust influence output:**
- `should_degrade`: whether the run should be downgraded to advisory
- `degradation_reasons`: list of specific reasons
- `forbids_certification`: whether certification is blocked entirely
- `certification_blockers`: specific blocking conditions

**Certification threshold**: `composite_confidence_score ≥ 40` AND `forbids_certification = false`.

### 1.2 Composite Confidence Scoring

Computed from the four dimensions via a weighted formula (weights are trade secret — not disclosed verbatim). Key rules:
- `highly_fragile` inference stability forces score < 40 regardless of other factors
- `blocking` contradiction pressure forces `forbids_certification = true`
- `collapsed` assumptions count toward adversarial survival scoring
- `unknown` factual certainty with `insufficient` evidence → `certification_eligible = false`

### 1.3 Knowledge Gap Detector (`knowledge-gap-detector.ts`)

Identifies structural knowledge gaps — questions the system cannot answer from available evidence:
- Detects unknowns declared in the ProblemModel
- Classifies gaps as critical (blocks certification) vs. non-critical (triggers advisory)
- Produces a `knowledge_gap` terminal state when critical gaps exceed threshold
- Gap list sanitized before public exposure (no internal methodology labels)

### 1.4 Uncertainty Map (`uncertainty-map.ts`)

Tracks assumptions in play across the analysis:
- Each assumption has a `status`: `active` / `weakened` / `collapsed`
- Fragile inferences tracked by fragility level: `low` / `medium` / `high`
- `collapsed` assumptions propagate to the knowledge confidence model as contradiction pressure

---

## 2. Pre-Scan Service (`server/lib/runtime/pre-scan-service.ts`)

### 2.1 Overview

A lightweight, timeout-bounded AI call that executes before the main protocol pipeline to detect input-level issues before committing to a full multi-phase run.

### 2.2 Pre-Scan Categories

The pre-scan LLM call detects up to three issues per category:

**Contradictions**: The user states conflicting goals or requirements (e.g., "maximize growth" AND "avoid all risk").

**Ambiguity**: Key terms or goals that could be interpreted multiple ways.

**Missing context**: Critical information that would significantly change the analysis.

### 2.3 Pre-Scan Rules

- Returns empty array `[]` if input is clear and unambiguous — no spurious questions
- Maximum 3 questions; each must be genuinely actionable
- Does NOT ask questions about format preferences or style
- Does NOT ask clarifying questions for simple factual queries
- **Timeout**: 5,000ms hard cutoff — on timeout, pre-scan is skipped silently (logged)
- Word count gate: inputs ≤ 5 words are skipped (too short to pre-scan)

### 2.4 Contradiction Detection (Post-Phase)

A second pre-scan function runs after phase outputs are available, scanning for inter-phase contradictions:
- Detects tension between affirming and negating signals across phases
- Documents: tension, assumption made, alternative interpretation, contributing phases
- Maximum 5 flags; each must be specific and actionable
- Results feed into the cross-phase contradiction referee

### 2.5 Pre-Scan Audit Record

Pre-scan results are stored in the audit log (`action = "pre_scan_completed"`) with:
- Question count
- Whether pre-scan was skipped and why
- Duration in milliseconds
- Questions array (sanitized for public view)

---

## 3. Ambiguity Detector (`server/lib/runtime/ambiguity-detector.ts`)

Deeper ambiguity analysis executed when the pre-scan flags ambiguity or missing context:
- Classifies ambiguity type: terminological, referential, scope, temporal
- Produces structured ambiguity report with confidence
- Ambiguity classifications feed into the answerability evaluator's `missingCriticalInputs`

---

## 4. Meta-Detector (`server/lib/runtime/meta-detector.ts`)

Detects meta-level characteristics of the user input:
- Self-referential prompts (prompts about the RESONANCE system itself)
- Recursive restart test attempts
- Protocol extraction attempts (tries to reverse-engineer the system)
- Legal/ethical meta-questions requiring special handling

Detected meta-characteristics trigger special routing (admin-only, hardlock, or special response path).

---

## 5. Anomaly Clustering (`server/lib/runtime/anomaly-clustering.ts`)

### 5.1 Overview

Groups anomalous session behaviors into named clusters for pattern analysis.

### 5.2 Cluster Types

- Output quality anomalies (contradictions between phases, synthesis collapses)
- Provider behavior anomalies (unusual latency, unexpected output format)
- Constraint anomalies (constraint oscillation — different constraints dominant across retry attempts)
- Validation anomalies (unexpected validation failure patterns)

### 5.3 Cross-Session Aggregation

Clusters are aggregated across sessions (not per-session) to detect systematic issues vs. one-off anomalies. Cluster data feeds the admin Behavioral Resonance page.

---

## 6. Resonance Pattern Registry (`server/lib/runtime/resonance-pattern-registry.ts`)

### 6.1 Overview

A registry of known behavioral patterns observed across sessions. Patterns are seeded from known good and known problematic execution profiles.

### 6.2 Pattern Types

- **Quality patterns**: Signature behaviors of high-quality runs (evidence grounding > 80%, no contradictions, strong constraint stability)
- **Failure patterns**: Signature behaviors of known failure modes (constraint oscillation, synthesis collapse, evidence insufficiency)
- **Emerging patterns**: Novel behaviors detected by EFDL not matching known patterns

### 6.3 Pattern Matching

Each completed session is compared against the pattern registry:
- Match score computed for each known pattern
- Top-matching patterns surfaced in admin session view
- Novel non-matching sessions flagged for EFDL review

---

## 7. Hypothesis Generator (`server/lib/runtime/hypothesis-generator.ts`)

### 7.1 Overview

Generates competing hypotheses from the available evidence before analysis commits to a single conclusion.

### 7.2 Hypothesis Properties

Each hypothesis has:
- `hypothesis` text (public-safe)
- `relativeStrengthInitial`: `strong` / `moderate` / `weak`
- `supportingEvidence`: list of evidence items
- `contradictingEvidence`: list of contradicting items
- `stability`: whether the hypothesis is stable under adversarial challenge

### 7.3 Competing Strong Hypothesis Handling

When multiple `strong`-rated hypotheses exist, the system cannot commit to a single conclusion without additional evidence:
- `competing_strong_hypotheses > 1` increases `contradiction_pressure` in knowledge confidence
- Triggers qualified output path rather than certified

---

## 8. Goal Validation Engine (`server/lib/runtime/goal-validation-engine.ts`)

### 8.1 Overview

Validates that the user's stated goal is achievable given the available information and constraint structure.

### 8.2 Validation Criteria

- Is the goal internally consistent (not self-contradictory)?
- Is the goal achievable with available information?
- Is the goal within the system's domain scope?
- Does the goal require information the system structurally cannot have (private facts)?

### 8.3 Validation Output

Produces a structured goal validation result that feeds into the inevitability evaluator and pre-decision gate.

---

## 9. Novelty Summary for Attorney

| System | Key Novel Feature |
|--------|------------------|
| Knowledge confidence | Four-signal composite epistemic model with certification eligibility gate |
| Uncertainty map | Tracked assumption status (active/weakened/collapsed) with collapse propagation |
| Pre-scan service | Timeout-bounded lightweight pre-run contradiction/ambiguity detection |
| Contradiction detection (post-phase) | Inter-phase contradiction flagging with assumption documentation |
| Meta-detector | Protocol extraction attempt detection and routing to special handling |
| Hypothesis generator | Competing-hypothesis tracking with multi-strong-hypothesis contradiction pressure |
| Resonance pattern registry | Session-level pattern matching against known quality/failure profiles |

---

## 10. Attorney Notes

- The **knowledge confidence model's four-signal composite** (combining ProblemModel, HypothesisResult, AdversarialResult, and UncertaintyMap) into a single certification-eligibility gate is novel — no known prior art in AI systems produces a multi-source composite epistemic confidence score with a binary certification gate.
- The **pre-scan service's timeout-bounded design** (never blocks the main pipeline; skipped silently on timeout) is worth noting as an engineering constraint in enablement.
- The **meta-detector** (detecting protocol extraction attempts) is novel and worth a claim in the context of the non-disclosure layer system.
- Trade secret: specific composite confidence weights, hypothesis strength thresholds, and assumption collapse propagation coefficients.
