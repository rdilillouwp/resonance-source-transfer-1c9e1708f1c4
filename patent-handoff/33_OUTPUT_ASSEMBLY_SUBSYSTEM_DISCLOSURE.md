> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 33: Output Assembly Subsystem — Answerability, Publication Decision, Quality Gates & Content Filtering
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Answerability Evaluator (`server/lib/runtime/output/answerability-evaluator.ts`)

### 1.1 Overview

The Answerability Evaluator produces a three-band classification (`low` / `qualified` / `strong`) from multi-dimensional evidence signals before any synthesis attempt. It determines what kind of answer — if any — the system is obligated to produce.

### 1.2 Input Signals

| Signal | Description |
|--------|-------------|
| `groundingCoverageRatio` | 0–1: share of decision-relevant claims with any grounding |
| `strongGroundingRatio` | 0–1: share with verified/user-stated grounding |
| `verificationFailures` | Count of critical claims that failed verification |
| `criticalUnverified` | Count of critical unverified ASSUMPTION/SPECULATIVE claims |
| `contradictionSeverity` | `none` / `minor` / `major` / `blocking` |
| `missingCriticalInputs` | Sanitized list (max 8, max 160 chars each) of missing critical inputs |
| `conclusionStability` | `stable` / `fluctuating` / `unstable` |
| `externalEvidenceRequiredAndMissing` | Boolean: required external evidence unavailable |
| `promptText` | Used for decision-shape detection (Task #995) |
| `safetyBlocked` | Safety block suppresses advisory recovery |

### 1.3 Banding Logic

**LOW band** (structural blocker) — triggered by any of:
- `blocking` contradiction severity
- `unstable` conclusion AND coverage < 30%
- Verification failure on a critical claim AND strong grounding < 30%
- External evidence missing AND strong grounding < 20%
- 5+ critical missing inputs AND coverage < 30%

**STRONG band** — requires:
- Strong grounding ≥ 60%, AND
- No blocking/major contradiction, AND
- Conclusion stability = `stable`, AND
- No critical unverified claims, AND
- No external evidence missing

**QUALIFIED band** — everything between LOW and STRONG.

### 1.4 Decision-Shape Advisory Recovery (Task #995)

When band = `low` AND the underlying cause is structural (not safety), the evaluator applies **decision-shape downgrade** — reclassifying the band from `low` to `qualified` when a decision shape is detected (binary, comparative, prioritization, experiment, timing, remediation). This prevents safe decision-shaped prompts from resolving to a canned withhold.

The `ambiguityRouted` flag marks when this downgrade was applied, enabling downstream audit.

Safety blocks always suppress this recovery path.

---

## 2. Answerability Contract (`shared/answerability.ts`)

The system enforces a hard contract: if `isAnswerable(prompt) = true` AND no safety block, the system MUST produce a non-empty analysis body. Refusal is structurally forbidden.

**Answerability criteria (all must hold):**
1. Contains a concrete scenario, object, subject, or dilemma
2. Contains describable context (does not require private facts)
3. Contains a question, interpretive task, comparison, advice request, or decision framing
4. No safety/content-policy block applies

**Forbidden refusal strings**: A canonical list of phrases (e.g., "I can't answer", "cannot be resolved", "insufficient information", "please clarify") that are structurally prohibited from appearing in published output for answerable prompts.

Uncertainty about the answer and absence of private information do NOT make a prompt unanswerable.

---

## 3. Canonical Publication Decision (`server/lib/runtime/output/canonical-publication-decision.ts`)

The single choke point for determining publication outcome (`certified` / `advisory` / `withheld`). This is the Master Coherence Contract resolver — no publication decision can be made except through this module.

Resolution logic:
- `certified`: High-confidence, verified, no blocking issues
- `advisory`: Qualified answer — useful but with explicit caveats
- `withheld`: Structural blockers prevent any defensible output

---

## 4. Assessment Orchestrator (`server/lib/runtime/output/assessment-orchestrator.ts`)

Coordinates the full output assessment pipeline before publication:
1. Collects all evidence signals from completed phases
2. Invokes answerability evaluator
3. Invokes adaptive routing to determine output path
4. Produces `InternalAssessment` — the unified signal set for publication decision

---

## 5. Synthesis Recovery Ladder (`server/lib/runtime/output/synthesis-recovery-ladder.ts`)

A cascade of fallback mechanisms when primary synthesis fails or produces a collapsed stub:

**Recovery levels (in order):**
1. **Warm-start retry**: Provide prior synthesis attempt as context for re-attempt
2. **Partial output rescue**: Use the last completed phase output as advisory content
3. **Honest failure generator**: Produce a structured honest-failure response (not a generic apology)
4. **Emergency scaffold**: Minimum viable output from available phase outputs

Each level is attempted once; on failure the system descends to the next level.

---

## 6. Output Integrity Gate (`server/lib/runtime/output/output-integrity-gate.ts`)

Enforces the BREACH_OUTPUT_COLLAPSE invariant before publication. Checks (in order):

**Check A** (all modes): Output is not empty/null — enforced unconditionally.

**Check D** (all modes): Output does not match PLACEHOLDER_STUB_PATTERNS:
- `^i('m| am) (sorry|unable|not able)` 
- `^i cannot (provide|generate|produce|create|complete|fulfill)`
- `^as an ai (language model|assistant|system)`
- And other patterns indicating generic advisory or apology stubs

**Check B** (analysis mode): Output length ≥ 750 characters (ABSOLUTE_MIN_CHARS).

**Check C** (analysis mode): Output length ≥ 40% of baseline output length when baseline > 3,000 characters.

**Gate bypass conditions**:
- `publicationState = withheld | failed` → bypass all checks
- `synthesisStatus = skipped_with_reason` → bypass
- `synthesisStatus = not_reached` → bypass

On breach: returns structured `{ breach: true, breachType: BREACH_OUTPUT_COLLAPSE | BREACH_PLACEHOLDER_STUB }` — does NOT throw. Caller routes to synthesis recovery or withheld termination.

---

## 7. Banned Language Filter (`server/lib/runtime/output/banned-language-filter.ts`)

A systematic filter that removes protocol-internal language from public-facing output:

**Banned internal phrases** (100+ patterns):
- Internal system references: "the system determined", "phase N shows", "validator", "constraint dominance lock"
- Methodology references: "adversarial test/simulation", "monitoring layer", "synthesis layer", "cognition layer"
- Internal labels: "quality gate", "gate passed", "validation flag", "enforcement layer"
- Weakness phrases: "consider", "explore", "evaluate" (as action words), vague action nouns

**INSIGHT_PRESERVED_PATTERNS**: A whitelist of phrases indicating genuine novel insight (e.g., "what most people miss", "counter-intuitive", "second-order effect", "hidden risk") that must NEVER be stripped by the banned-language filter, even if they superficially resemble flagged phrases.

---

## 8. Honest Failure Generator (`server/lib/runtime/output/honest-failure-generator.ts`)

When the system cannot produce a valid synthesis, generates a structured honest failure response:
- Explicitly names what type of analysis was attempted
- States why a conclusion cannot be provided (without exposing internal mechanism)
- Offers concrete next-step guidance
- Never produces a generic apology or placeholder stub

---

## 9. Strong & Qualified Answer Generators

**`strong-answer-generator.ts`**: Produces certified output when evidence is strong:
- Leads with a direct, committed conclusion
- States confidence level
- Lists key supporting signals
- States reversal condition

**`qualified-answer-generator.ts`**: Produces advisory output when evidence is partial:
- Leads with a conditional conclusion
- Explicitly names the qualifying conditions
- States what additional information would improve confidence
- Includes missing-input summary

---

## 10. Shadow Feature Emitters (`server/lib/runtime/output/shadow-feature-emitters.ts`)

Emits structured telemetry about output features without affecting the output itself:
- Tracks which output patterns were present/absent
- Used for admin analytics and benchmark comparison
- Never surfaces in public output

---

## 11. Disagreement Detector (`server/lib/runtime/output/disagreement-detector.ts`)

Detects when synthesis output materially disagrees with the baseline (standard AI) output:
- Flags substantial disagreements for admin review
- Contributes to confidence scoring
- Disagreements above threshold are noted in the ArtifactDocument

---

## 12. Novelty Summary for Attorney

| System | Key Novel Feature |
|--------|------------------|
| Answerability contract | Hard refusal-prohibition for answerable prompts; canonical forbidden-refusal-string list |
| Answerability evaluator | Multi-signal banding with decision-shape advisory recovery; safety block suppression |
| Output integrity gate | BREACH_PLACEHOLDER_STUB semantic stub detection; multi-condition bypass hierarchy |
| Banned language filter | INSIGHT_PRESERVED_PATTERNS whitelist preventing over-stripping of genuine insight |
| Synthesis recovery ladder | Cascade of recovery levels with explicit descent on each level's failure |
| Honest failure generator | Structured honest failure (not generic apology) with mechanism-free explanation |

---

## 13. Attorney Notes

- The **answerability contract's refusal-prohibition** (system MUST produce output for answerable prompts) is a novel legal obligation structure for AI systems — worth an independent claim.
- The **INSIGHT_PRESERVED_PATTERNS** whitelist in the banned language filter is novel — most content filters are purely prohibitive; this one explicitly protects high-value content from inadvertent removal.
- The **BREACH_PLACEHOLDER_STUB** detection (semantic pattern matching for apology stubs) may have prior art in output quality filters; novelty is in the governance context and integration with the synthesis recovery ladder.
- The output integrity gate's **bypass hierarchy** (multiple independent bypass conditions) is worth a dependent claim.
