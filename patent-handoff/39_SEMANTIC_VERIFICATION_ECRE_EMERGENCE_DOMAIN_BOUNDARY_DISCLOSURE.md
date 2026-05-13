> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 39: Semantic Verification, ECRE Conflict Engine, Emergence Detection & Domain Boundary Systems
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Semantic Coherence Checker (`server/lib/runtime/semantic-coherence-checker.ts`)

### 1.1 Overview

An inter-phase coherence verification system that scores each phase output against all prior phase outputs for logical consistency, entity continuity, and tone stability.

### 1.2 Coherence Dimensions

**Entity continuity** (`checkEntityContinuity`): Measures what fraction of entities extracted from prior phase outputs appear in the current phase output. Falls below 30% → critical entity continuity failure. Falls below 50% → degraded.

**Contradiction detection** (`detectContradictions`): Pattern-based detection of direct contradictions between phases:
- Strong recommendation in prior phase + strong negation in current phase
- High risk assessment in prior phase + low risk assessment in current phase
- Positive outcome in prior phase + negative outcome in current phase

**Tone shift detection** (`detectToneShift`): Measures formal vs. casual marker density in current phase vs. prior phases. Shift > 60% divergence → significant tone shift flagged.

### 1.3 Enforcement Verdicts

| Score | Verdict | Meaning |
|-------|---------|---------|
| ≥ 0.7 | `pass` | Full coherence — proceed |
| 0.4–0.7 | `degraded` | Coherence issues present — noted but proceed |
| < 0.4 | `fail` | Critical coherence failure — triggers self-correction or advisory |

Only applied when `totalPhases > 3` (not worth scoring for very short pipelines).

### 1.4 Trust Impact Codes

Produces `trust_impact` codes for the ArtifactDocument:
- `entity_continuity_critical_failure`
- `entity_continuity_degraded`
- `cross_phase_contradiction_detected`
- `tone_shift_significant`

---

## 2. Semantic Verifier (`server/lib/runtime/semantic-verifier.ts`)

### 2.1 Overview

An AI-powered (LLM-based) coherence verifier that runs on a sample of phase transitions to assess whether the current phase output logically follows from prior outputs.

### 2.2 Verification Model

Uses `gpt-4.1-mini` with a 15,000ms timeout and 500-token output cap. Applied only when `totalPhases ≥ 4`.

### 2.3 Evaluation Criteria

The model assesses three properties:
1. **COHERENCE** (0–10 score): Does the current output logically follow from prior outputs?
2. **CONTRADICTION**: Does the current output contradict any claim from prior outputs?
3. **UNSUPPORTED_INFERENCE**: Does the current output make claims without grounding in prior outputs?

### 2.4 Verdict Rules

- `pass`: coherence ≥ 7, no contradictions, no unsupported inferences
- `repairable`: coherence 4–6, OR minor contradiction/unsupported inference
- `major_failure`: coherence < 4, OR critical contradiction, OR major unsupported inference

### 2.5 Phase Degradation Marker

Every verification result includes a `PhaseDegradation` marker:
- `used = true` when the phase fell back to a default (timeout, retry exception)
- Required by the enforcement layer — all phases must emit this marker

---

## 3. Evidence Conflict Resolution Engine (ECRE) (`server/lib/runtime/ecre/conflict-engine.ts`)

### 3.1 Overview

The ECRE classifies and resolves conflicts between evidence claims using a multi-dimensional alignment analysis. It is the system that determines which of two conflicting pieces of evidence should carry more weight.

### 3.2 Five-Dimensional Alignment Scoring

Each pair of conflicting claims is scored on five dimensions:

| Dimension | Meaning |
|-----------|---------|
| `construct` | Whether both claims are about the same underlying construct |
| `population` | Whether both claims apply to the same population/scope |
| `temporal` | Whether both claims apply to the same time period |
| `artifact` | Whether both claims measure the same artifact |
| `measurement` | Whether both claims use the same measurement type |

Each dimension scores 0–1 via text similarity. Average alignment across all five dimensions determines conflict classification.

### 3.3 Conflict Classification

| Conflict Type | Condition |
|---------------|-----------|
| `duplicate_evidence` | Text similarity > 85% |
| `construct_mismatch` | Construct alignment < 30% |
| `temporal_mismatch` | Temporal alignment < 30% with construct ≥ 50% |
| `scope_mismatch` | Average alignment < 40% |
| `no_conflict` | Average alignment < 60% or text similarity < 30% |
| `partial_conflict` | Intermediate alignment |
| `strong_conflict` / `unresolved_conflict` | High alignment with contradictory text |

### 3.4 Resolution Rules

For each classified conflict:
- **Source priority hierarchy**: Sources A–J are ranked by epistemic authority (A=10, D=8, B=9, C=7, I=6, E=5, F=4, G=1, H=2, J=0)
- Higher-authority source wins; lower-authority source's weight is reduced
- Credibility asymmetry computed: if both sources have similar credibility, conflict is harder to resolve
- `memoryEffect`: whether the losing claim should be `memory_blocked`, `quarantined`, or `allowed`

### 3.5 Conflict Report

Full session-level conflict report includes:
- `totalClaims`, `totalConflictPairs`, per-type conflict counts
- `resolvedCount`, `unresolvedCount`, `quarantinedClaims`, `memoryBlockedClaims`
- Per-conflict detail with adjusted weights, memory effect, resolution status

---

## 4. Emergence Detector (`server/lib/runtime/emergence-detector.ts`)

### 4.1 Overview

Part of the Emergent Function Detection Layer (EFDL). Monitors for AI behaviors that were not explicitly trained or predicted by the protocol design — novel intelligent behaviors emerging spontaneously from multi-phase interaction.

### 4.2 Detection Scope

- Unexpected cross-phase synthesis patterns not matching known protocol outputs
- Novel constraint selection paths not matching any registered route family
- Output structures not matching any known artifact template
- Phase interaction effects producing outputs that are qualitatively different from any individual phase output

### 4.3 Registration

Detected emergent behaviors are registered in the seed emergence registry (`seed-ef-registry.ts`) and surfaced on the admin Emergence page for human review.

---

## 5. System Evolution Hook (`server/lib/runtime/system-evolution-hook.ts`)

### 5.1 Overview

Intercepts completed sessions and applies adaptive protocol improvements based on observed outcomes.

### 5.2 Evolution Triggers

- Consecutive failures in a specific phase → trigger prompt refinement recommendation
- Systematic coherence failures in a specific phase transition → trigger phase ordering review
- EFDL detection of novel patterns → trigger protocol pattern registration

### 5.3 Evolution Constraints

- No live protocol changes during a run — evolution applies only between runs
- Evolution recommendations require admin review before application
- All evolution events are logged immutably

---

## 6. Domain Wedge (`server/lib/domain-wedge.ts`)

### 6.1 Overview

The Domain Wedge positions the RESONANCE system as a post-model decision enforcement layer, clearly defining the system's scope and value proposition for enterprise use.

### 6.2 Domain Definition

```
id: "enterprise-ai-decision-enforcement"
name: "Enterprise AI Decision Enforcement"
position: Post-model enforcement layer between AI model output and production systems
```

### 6.3 Domain Constraint Templates

Pre-built constraint templates for common enterprise enforcement scenarios:
- `audit-trail-required`: Every decision must produce a full phase-level audit trail
- `minimum-integrity-score`: Reject decisions below configurable integrity score threshold
- `compliance-check`: Domain-specific compliance validation (SOX, GDPR, HIPAA, PCI-DSS)
- `risk-threshold`: Block decisions where assessed risk exceeds configured threshold
- `proof-chain-required`: Require verifiable cryptographic proof chain
- `multi-phase-minimum`: Require minimum number of successful validation phases

### 6.4 Domain Validation Rules

Pre-built validation rules applied at domain level:
- `input-not-empty`: Decision input must not be empty
- `tier-appropriate`: Selected tier appropriate for enterprise decision enforcement

---

## 7. System Boundary (`server/lib/system-boundary.ts`)

### 7.1 Overview

Explicitly defines and enforces what the RESONANCE system is and is not — its scope, positioning, and boundary conditions.

### 7.2 Key Boundary Definitions

- The system is a **post-model enforcement layer** — it enforces decisions, it does not generate facts
- The system does not have access to real-time data — all analysis is from the model's training and user-provided input
- The system cannot verify external claims — it can only assess internal consistency and constraint compliance
- The system's proof chain proves **computational provenance**, not **factual accuracy**

### 7.3 Public Boundary Expressions

These boundary conditions are surfaced to users via:
- The AI Disclosure page (`/ai-disclosure`)
- The Patent Validation page (`/patent-validation`)
- Session-level attestation summary

---

## 8. Inter-Phase Packer (`server/lib/runtime/inter-phase-packer.ts`)

Canonical typed schema for all phase-to-phase data handoff:
- `HANDOFF_VERSION` — bumping invalidates all downstream phase cache entries
- Defines required and optional fields for each phase handoff type
- Type-safe at compile time; schema-validated at runtime
- Used by phase reuse cache for dependency hash computation

---

## 9. Novelty Summary for Attorney

| System | Key Novel Feature |
|--------|------------------|
| Semantic coherence checker | Three-dimension coherence scoring (entity/contradiction/tone) with trust impact codes |
| Semantic verifier (AI-powered) | LLM coherence judge with three-verdict output and mandatory degradation marker |
| ECRE conflict engine | Five-dimensional alignment scoring with source authority hierarchy for resolution |
| Emergence detector | Detection of non-predicted AI behaviors in multi-phase pipeline |
| System evolution hook | Post-run adaptive protocol improvement with admin review gate |
| Domain wedge | Pre-built enterprise constraint templates (SOX, GDPR, HIPAA compliance) |
| Non-reconstruction standard | Explicit architectural boundary definition in system boundary contract |

---

## 10. Attorney Notes

- The **ECRE five-dimensional alignment scoring** (construct, population, temporal, artifact, measurement) is a novel approach to AI evidence conflict resolution — prior art in NLP typically uses only semantic text similarity, not multi-dimensional alignment.
- The **ECRE source authority hierarchy** (10-level priority ranking of source types for conflict resolution) is worth an independent claim as a novel epistemic arbitration mechanism.
- The **emergence detector** (monitoring AI multi-phase pipelines for novel emergent behaviors) is highly novel — no known prior art in AI governance.
- The **domain constraint templates** (SOX, GDPR, HIPAA enforcement templates for AI decisions) are commercially significant and potentially worth separate claims in the compliance enforcement domain.
- Trade secret: the specific ECRE source priority rankings (A=10, D=8, etc.) and the five-dimension weights in alignment scoring.
