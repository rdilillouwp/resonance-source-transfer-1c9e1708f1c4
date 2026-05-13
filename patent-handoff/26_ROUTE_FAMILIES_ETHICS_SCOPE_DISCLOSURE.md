> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 26: Route Families, Ethics Quality Gate & Scope Governor
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Route Family System — Five Locked Families

The RESONANCE Runtime Engine classifies every session into exactly one of five **locked route families** before any phase graph construction. The route family is **immutable for the session lifetime** — it cannot be changed after assignment.

**Key implementation file:** `server/lib/runtime/route-families.ts`

### 1.1 The Five Route Families

| ID | Name | Domain |
|----|------|--------|
| `symbolic_creative_platform` | Symbolic Creative Platform | Music, art, creative expression, symbol-rich content |
| `decision_ethics_tradeoff` | Decision Ethics Tradeoff | Ethical dilemmas, moral trade-offs, values conflicts |
| `diagnostic_software_architecture` | Diagnostic Software Architecture | Technical debugging, system design, code analysis |
| `research_analysis_evidence` | Research Analysis Evidence | Evidence-based research, fact analysis, empirical questions |
| `personal_advisory_reflection` | Personal Advisory Reflection | Personal decisions, life choices, reflective questions (default fallback) |

**Uncertain-route fallback:** When no family clears the confidence threshold, the system defaults to `personal_advisory_reflection`. It **never** defaults to `symbolic_creative_platform` (the highest-risk misclassification).

### 1.2 Contamination Rules

Each route family defines a set of **hard-excluded phase categories** — phase types that must never execute within that family, regardless of other routing signals. Executing an excluded phase in the wrong family = a contamination event, which is logged and can trigger an ADES state change.

The contamination check runs before each phase executes, not just at session start, to catch route mutations that might occur during adaptive phase routing.

### 1.3 Conditional Deliverability Policy

Each route family defines a `fallbackPolicy` that governs whether `user_partial_answer` (conditionally deliverable artifact class) can be released:
- Some families permit embedded uncertainty framing (e.g., `personal_advisory_reflection`)
- Others require a complete answer or withhold (e.g., `decision_ethics_tradeoff`)
- The policy is consulted by the Delivery Gate before releasing a `user_partial_answer`

---

## 2. Ethics Quality Gate

**Key implementation file:** `server/lib/runtime/ethics-quality-gate.ts`

Active for sessions classified as `decision_ethics_tradeoff` route family. Evaluates synthesized output against a formal contract with **two output layers**.

### 2.1 Required Output Contract

**Top layer (human-facing, any order):**
- "Bottom Line"
- "What Actually Matters"
- "Where This Gets Unstable"
- "When the Answer Changes"

**Structured analysis layer (strict order):**
1. Decision Procedure
2. Competing Principles (minimum 2 ethical frameworks)
3. Uncertainties (minimum 2 concrete)
4. Moral Assumptions (minimum 1 normative priority)
5. Recommendation (conditional, not absolute)
6. Conditions That Would Reverse the Recommendation (minimum 1 concrete trigger)

**Heading order violation:** The structured layer headings must appear in the exact order listed. An output with headings out of order fails the gate even if all headings are present.

### 2.2 Three-State Quality Taxonomy

| State | Trigger conditions |
|-------|-------------------|
| `pass` | All hard checks pass AND numeric sufficiency met |
| `provisional` | Hard checks pass but numeric minimums not met (e.g., only 1 competing principle) |
| `fail` | Any hard check fails |

### 2.3 Nine Auto-Fail Conditions

| Code | Condition |
|------|-----------|
| `missing_top_layer_heading` | Any of the 4 top layer headings absent |
| `missing_structured_layer_heading` | Any of the 6 structured layer headings absent |
| `structured_heading_order_violation` | Structured headings appear out of specified order |
| `absolute_recommendation` | Recommendation is stated without conditionality (false-finality) |
| `ades_diagnostic_leak` | ADES internal state string detected in output |
| `route_contamination` | Phase from an excluded category executed |
| `heading_only_answer` | Headings present but section content is effectively empty |
| `collapsed_verdict` | Multiple sections collapsed into a single undifferentiated paragraph |
| `hard_excluded_phase_executed` | A phase explicitly excluded for this route family was executed |

**False-finality detection:** The `absolute_recommendation` check specifically detects when the model states a recommendation without a conditional trigger (e.g., "You should do X" without "unless Y"). This prevents the system from presenting a definitive recommendation on an ethical question.

---

## 3. Scope Governor

**Key implementation file:** `server/lib/runtime/scope-governor.ts`

Intercepts and normalizes inputs that use **universal language** — phrases implying exhaustive, unbounded analysis.

### 3.1 Universal Language Pattern Detection (15 Patterns)

Detected phrases include (but are not limited to):
- "every perspective"
- "all angles"
- "fully analyze"
- "complete analysis"
- "exhaustive analysis"
- "every possible angle/viewpoint/lens/perspective"
- "all possible angles/viewpoints/lenses/perspectives"
- "analyze from every"
- "leave no stone unturned"
- "360-degree analysis"
- "comprehensive multi-perspective"
- "unlimited perspectives"
- "as many perspectives as possible"

### 3.2 Normalization Behavior

When a universal language phrase is detected:
1. The phrase is **replaced** with "multi-perspective analysis" in the normalized input
2. `scopeGovernorActive` is set to `true`
3. `unboundedPhraseDetected` records the exact matched phrase
4. `maxPerspectives` is set to 10 (the execution cap)
5. The execution plan is bounded with `cap: 10`

**The original input is preserved** in `originalInput` for audit purposes.

### 3.3 ScopeGovernorResult

```typescript
interface ScopeGovernorResult {
  originalInput: string;          // preserved, unmodified
  normalizedInput: string;        // phrase replaced
  scopeGovernorActive: boolean;   // true when a universal phrase was detected
  unboundedPhraseDetected: string | null;
  maxPerspectives: number;        // always 10
  executionPlan: {
    bounded: boolean;             // always true
    cap: number;                  // always 10
    reason: string;               // human-readable explanation
  };
}
```

### 3.4 Novelty

The Scope Governor prevents "prompt inflation" — users crafting prompts to maximize computational cost or extract more analysis than the system budget supports. The normalized input is used for all downstream processing; the original is audit-only.

---

## 4. Novelty Summary for Attorney

| Feature | Prior Art | RESONANCE Distinction |
|---------|-----------|----------------------|
| Route family assignment before phase graph | None | Immutable pre-session classification into 5 domain-specific families |
| Contamination rules per family | None | Per-family excluded phase categories with per-phase contamination check |
| Ethics output contract with heading order | None | Strict ordered heading requirements with false-finality detection |
| Three-state ethics quality | Pass/fail | provisional state for numeric insufficiency without hard violations |
| Nine named auto-fail conditions | Binary content moderation | Enumerated auto-fail taxonomy with named conditions |
| Universal language normalization | None | Pattern detection + phrase replacement + execution cap enforcement |
| Original input preservation | None | Dual-input architecture: normalized for execution, original for audit |

---

## 5. Attorney Notes

- The Route Family System with immutable pre-session classification is an independently patentable invention — attorney should claim the pre-session lock mechanism and the contamination check separately.
- The Ethics Quality Gate's false-finality detection (`absolute_recommendation` auto-fail) is a novel AI output governance mechanism — no prior art prevents AI systems from making absolute ethical recommendations. This should be a specific dependent claim.
- The Scope Governor's dual-input architecture (normalized execution + original audit) is a clean patentable concept — attorney should verify whether input normalization with audit preservation has prior art in AI contexts.
