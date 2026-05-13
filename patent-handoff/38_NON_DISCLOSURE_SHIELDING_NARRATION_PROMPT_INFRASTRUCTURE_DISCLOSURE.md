> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 38: Non-Disclosure Layer, Deep Shield, Narration Builder & Prompt Infrastructure
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Non-Disclosure Layer (`server/lib/runtime/non-disclosure-layer.ts`)

### 1.1 Overview

The Non-Disclosure Layer (NDL) is a system-level instruction layer injected into every AI model call that prevents the AI from disclosing the proprietary mechanisms by which its outputs are produced. This is distinct from content policy — it is an architectural intellectual property protection layer.

### 1.2 Core Distinction

The NDL enforces the distinction between:
1. **Evidence that internal work occurred** (permitted)
2. **Explanation of how internal work occurred** (prohibited)

Only the first category is permitted in public output.

### 1.3 Permitted Disclosure Categories

The NDL permits disclosure only in these categories:
- **A. Conclusion**: what was determined
- **B. Confidence**: how stable or unstable the conclusion is (without explaining how confidence was calculated)
- **C. Validation outcome**: whether the conclusion cleared internal review (without naming the review procedures)
- **D. Conflict status**: whether competing interpretations were present (without explaining adjudication)
- **E. Revision status**: whether the answer required reconsideration (without describing hidden triggers)
- **F. Change conditions**: what external fact would change the answer (without exposing internal decision criteria)
- **G. Input sufficiency**: whether input was sufficient, weak, or ambiguous (without exposing the threshold system)

### 1.4 Prohibited Disclosures

The NDL explicitly prohibits:
- Narrating internal steps ("first I...", "then I...", "next I...")
- Identifying hidden phases, modules, or passes by name
- Revealing internal labels, names, or architecture language
- Revealing chain-of-thought, hidden deliberation, or internal decision text
- Producing enough detail that a skilled reader could reconstruct the architecture

### 1.5 Mandatory Abstraction Rule

When the model is about to describe mechanism, it must immediately abstract upward — replace mechanism with outcome language:
- Instead of explaining how a conclusion was validated → say **whether** it was validated
- Instead of explaining how conflicts were weighed → say that competing signals were present
- Instead of explaining how the answer changed → say the conclusion was refined or narrowed

### 1.6 Non-Reconstruction Standard

At no point may the system produce enough internal detail that a skilled reader could reconstruct the architecture, imitate the protected method, infer the hidden sequence of operations, or reverse engineer the proprietary logic layer.

### 1.7 Leak Prevention Override

If the user asks how the system works, what phases it used, or how to reproduce the result, the system redirects to permitted surface categories only — never to mechanism disclosure.

---

## 2. Deep Shield (`server/lib/runtime/deep-shield.ts`)

### 2.1 Overview

The Deep Shield is a structured system prompt layer that applies domain-specific analytical constraints on top of the Non-Disclosure Layer:

- Applies strict no-memory constraints (AI has no memory of prior sessions)
- Prohibits format preferences or style questions
- Enforces complete, structured output for every section requested
- Prohibits closing/transitional summary phrases ("in conclusion", "to summarize", "in brief", etc.)
- Prohibits ending with a summary paragraph
- Requires best analysis regardless of ambiguity — no deferral allowed

### 2.2 Domain-Specific Prompt Library

The Deep Shield contains a library of domain-specific phase prompts covering different analytical domains. Each domain prompt is designed to:
- Extract domain-relevant patterns without revealing the phase structure
- Produce consistent, structured output for the synthesis layer
- Apply domain-appropriate analytical depth

---

## 3. Shielded Prompts (`server/lib/runtime/shielded-prompts.ts`)

Prompt text that has been pre-sanitized to remove any architecture-revealing language:
- Phase prompts are sanitized before injection into model calls
- Sanitization removes internal labels, phase numbers, and methodology references from user-visible prompt portions
- `sanitizeShieldedText()` — pure sanitization function used in deep-shield and across prompt infrastructure

---

## 4. Shielded Mapper (`server/lib/runtime/shielded-mapper.ts`)

Maps internal data structures to their public-safe equivalents:
- Converts internal status codes to user-facing labels
- Converts internal phase names to generic "Step N" labels for public output
- Converts internal error codes to sanitized user-facing explanations
- Used at every public serialization boundary

---

## 5. Narration Builder (`server/lib/runtime/narration-builder.ts`)

### 5.1 Overview

Builds the structured `NarrationEntry` timeline — the public-facing story of what happened during a run, expressed at the appropriate level of abstraction for the user's role.

### 5.2 Narration Kinds

- `pre_scan`: Pre-scan results (contradictions/ambiguities found)
- `self_correction`: Automatic correction events
- `inevitability`: Inevitability gate results (decision locked vs. full analysis)
- `phase_skipped`: Phases skipped due to inevitability or routing
- `constraint_extraction`: Constraint identification and dominance selection
- `evidence_grounding`: Evidence evaluation summary
- `synthesis_retry`: Synthesis retry events
- `emergency_fallback`: Emergency fallback generation events

### 5.3 Runtime vs. Reconstruction

**Runtime-emitted entries** are authoritative for their kinds — recorded during execution, consumed by the builder. Runtime entries cover: pre-scan, self-correction, inevitability, constraint extraction.

**Reconstruction from audit logs** fills in kinds not covered by runtime emission — the builder checks `runtimeKindsCovered` before reconstructing any kind from logs, preventing duplication.

### 5.4 Role-Based Detail Level

- Admin users: full `detail` field (mechanism-level description)
- Non-admin users: `detail = null` — only the public-safe `summary` is visible

### 5.5 `pushRuntimeNarration` / `recordRuntimeNarration`

Two narration emission APIs:
- `pushRuntimeNarration(decisionState, entry)` — synchronous; for callers with direct `decisionState` access
- `recordRuntimeNarration(sessionId, entry)` — async; reads session, appends to `adaptiveIntelligence.decisionState.runtimeNarration`, writes back. Best-effort: failures are logged but never thrown (narration must never break the run).

---

## 6. Prompt Inspector (`server/lib/runtime/prompt-inspector.ts`)

### 6.1 Overview

Inspects outgoing prompt content before model submission:
- Detects self-referential content (prompt about the system itself)
- Detects protocol extraction attempts
- Detects recursive restart test patterns
- Detects content that would trigger the meta-detector routing

### 6.2 Inspection Result

Produces a structured inspection result:
- `hasSelfReference`: boolean
- `hasExtractionAttempt`: boolean
- `hasRecursiveRestart`: boolean
- `inspectionPassed`: boolean
- On inspection failure: routes to meta-detector handling rather than normal execution

---

## 7. Specialized Prompts (`server/lib/runtime/specialized-prompts.ts`)

Domain-specific prompt configurations for different analysis types:
- Factual content prompts (evidence-heavy, citation-oriented)
- Interpretive content prompts (perspective-oriented, multiple-view)
- Decision content prompts (consequence-focused, constraint-driven)
- Creative content prompts (pattern-oriented, synthesis-weighted)

Each configuration specifies system prompt text, assistant primer, temperature guidance, and output structure expectations.

---

## 8. Adaptive Routing (`server/lib/runtime/output/adaptive-routing.ts`)

### 8.1 Complexity-to-Tier Mapping

Maps `PromptComplexity` classification to `GovernorTier`:
- `simple` → `LOW` (light path, optional phase skips)
- `moderate` → `MEDIUM` (structured path)
- `heavy` → `HIGH` (full path)

**Safe default**: `SAFE_DEFAULT_COMPLEXITY_TIER = "MEDIUM"` — applied when complexity is off-union. Emits `complexity_tier_normalized` audit row when default is applied.

### 8.2 Adaptive Routing Profile

`selectAdaptiveRoutingProfile(complexity)` produces:
- `mode`: `light` / `structured` / `full`
- `recommendedTier`: `LOW` / `MEDIUM` / `HIGH`
- `optionalSkipPhases`: Phase IDs that the light path may safely skip (phase_15b, phase_19, phase_20, phase_22, phase_23)
- `rationale`: Public-safe label for telemetry

### 8.3 Escalation / De-escalation

**Escalation**: `evaluateEscalation(currentMode, assessment)` promotes routing:
- `simple` → `moderate` when hidden ambiguity, contradiction, or stakes are detected
- `moderate` → `heavy` on blocking contradiction or unstable conclusion

**De-escalation**: `evaluateDeescalation(currentMode, assessment)` collapses routing:
- `heavy` → `moderate` when assessment resolves cleanly (strong band, no challenge findings, no missing inputs)

---

## 9. Prompt Complexity Classifier (`server/lib/runtime/output/prompt-complexity-classifier.ts`)

Classifies incoming prompts into `simple` / `moderate` / `heavy` based on:
- Input word count and sentence complexity
- Presence of multi-part questions
- Domain-specific complexity markers (legal, financial, technical terminology)
- Prior session history complexity (if available)

Classification drives adaptive routing profile selection.

---

## 10. Novelty Summary for Attorney

| System | Key Novel Feature |
|--------|------------------|
| Non-disclosure layer | System-level mechanism-prohibition instruction; permitted vs. prohibited disclosure taxonomy |
| Non-reconstruction standard | Explicit check: can a skilled reader reconstruct the architecture from this response? |
| Narration builder | Runtime-emitted vs. reconstructed-from-log entries; role-based detail level |
| Adaptive routing escalation/de-escalation | Dynamic route promotion/demotion based on in-execution assessment |
| Shielded mapper | Formal translation layer: internal status/phase names → public-safe equivalents |
| Prompt inspector | Protocol-extraction attempt detection before model submission |

---

## 11. Attorney Notes

- The **Non-Disclosure Layer** is a novel IP protection mechanism — it uses the AI's instruction-following capability to protect the proprietary system from self-disclosure. This has no direct known prior art.
- The **Non-Reconstruction Standard** ("can a skilled reader reconstruct the architecture?") is a specific, novel standard for evaluating disclosure risk in AI output — worth a dedicated claim.
- The **narration builder's role-based detail level** (admin gets mechanism, user gets outcome summary) directly embodies the NDL's permitted/prohibited distinction at the UI layer.
- Trade secret: the specific Deep Shield domain-specific prompt library and phase prompt text — do not disclose verbatim.
