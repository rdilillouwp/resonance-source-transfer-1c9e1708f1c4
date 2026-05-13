> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 34: Synthesis Correction Layer, Four-Layer Contract & Synthesis Infrastructure
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Synthesis Correction Layer (`server/lib/runtime/synthesis-correction-layer.ts`)

### 1.1 Overview

The Synthesis Correction Layer is a post-synthesis enforcement pass that detects and removes protocol-internal language from synthesized output before publication. It operates on structured decision fields (not free-form text) and applies a comprehensive set of prohibited-phrase rules.

### 1.2 Structured Field Correction

The correction layer operates on six structured output fields:
- `decision`, `primaryRisk`, `why`, `whatWouldMakeThisWrong`, `doThisNext`, `confidence`

For each field, it:
1. Checks for banned internal phrases (protocol terminology, methodology labels, validation gate references)
2. Checks for weak action words in the `doThisNext` field ("consider", "explore", "evaluate", "think about", "reflect on", "ponder", "contemplate")
3. Checks for vague action nouns ("progress", "situation", "things", "growth", "results", "outcomes")
4. Checks for generic fallback phrases ("it depends", "various factors", "in general", "typically")
5. Detects decision-abdication phrases ("only you can decide", "consider your values", "no one-size-fits-all")

### 1.3 Semantic Hardening Audit

Each correction pass produces a `SemanticHardeningAudit`:
- `constraintCanonicalized`: whether dominant constraint text was canonicalized
- `canonicalizationMethod`: `deterministic` | `raw_fallback` | `failed`
- `whySourceFieldsUsed`: which source fields contributed to the `why` output
- `whyForbiddenSourceDetected`: whether a forbidden source was detected in `why` construction
- `whySemanticIsolationPassed`: whether the `why` field is semantically isolated from the decision text
- `crossFieldDuplicatesDetected`: fields that duplicated content across output sections
- `singleActionPurityPassed`: whether `doThisNext` contains exactly one action
- `singleMonitorPurityPassed`: whether the monitoring condition is singular

### 1.4 Hard Fail Conditions

Corrections that cannot be resolved cause a `hardFail = true` result with a specific `hardFailReason`. Hard fail is reported to the caller — not thrown — so the caller can route to synthesis recovery or advisory output.

---

## 2. Synthesis Correction Cache (`server/lib/runtime/synthesis-correction-cache.ts`)

An in-memory, content-addressed cache for synthesis correction results:
- Cache key: SHA-256 of (sessionId, decisionState fingerprint, synthesized output hash)
- Prevents redundant correction passes on retry/resume when synthesized output has not changed
- Cache is process-local and session-scoped (not persisted)
- Test-only reset function exported (`__resetForTests`) — never callable in production

---

## 3. Synthesis Warm Start (`server/lib/runtime/synthesis-warm-start.ts`)

Provides prior synthesis output as context for re-synthesis attempts:
- On synthesis retry, passes the prior (failed or incomplete) output as warm-start context to the synthesis prompt
- Enables the model to self-correct against its prior attempt rather than starting from scratch
- Warm-start context is clearly labeled in the prompt to prevent circular reasoning

---

## 4. Synthesis Normalization (`server/lib/runtime/synthesis-normalization.ts`)

Normalizes synthesis output to a canonical structure:
- Ensures all six structured fields are present (fills with structured null-equivalents if absent)
- Normalizes confidence labels to `High` | `Medium` | `Low` (rejects out-of-range values)
- Applies length normalization (truncates overlong fields; flags underlong fields)
- Produces the normalized `CorrectedOutput` structure consumed by the artifact quality system

---

## 5. Synthesis Quality Utils (`server/lib/runtime/synthesis-quality-utils.ts`)

Utility functions for synthesis quality assessment:
- Field completeness checks
- Cross-field duplication detection
- Length-to-complexity ratio scoring
- Structured quality score production for admin analytics

---

## 6. Synthesis Progress Tracker (`server/lib/runtime/synthesis-progress.ts`)

Real-time synthesis progress reporting during the finalization phase:
- Emits controlled progress events to the client (not raw phase output)
- During synthesis (finalizing state), non-admin users see a synthesis placeholder (checklist of reasoning/integrity/synthesis steps) instead of raw output
- Admin users see raw synthesis progress
- Progress events are rate-limited to prevent UI flooding

---

## 7. Four-Layer Contract (`server/lib/runtime/four-layer-contract.ts`)

### 7.1 Overview

The Four-Layer Contract defines the four mandatory enforcement passes that must complete before any output is considered publishable:

**Layer 1 — ADES Enforcement**: Absolute decision enforcement validation (7 structural checks)

**Layer 2 — Synthesis Correction**: Removal of protocol-internal language from structured fields

**Layer 3 — Output Integrity Gate**: BREACH_OUTPUT_COLLAPSE and BREACH_PLACEHOLDER_STUB checks

**Layer 4 — Publication Decision**: Canonical publication state resolution (certified/advisory/withheld)

### 7.2 Enforcement Ordering

Layers are **strictly ordered** — no layer can be skipped or reordered. Failure at any layer triggers recovery before proceeding, not bypass.

### 7.3 Layer Result Aggregation

Each layer produces a structured result that feeds into the next layer. The final layer (publication decision) has access to the cumulative state of all prior layers.

---

## 8. Synthesis-Isolation Harness

Tools for independent testing and auditing of the synthesis engine without running the full multi-phase pipeline:
- Can inject arbitrary phase outputs as synthesis input
- Produces the same correction and quality-gate checks as a live run
- Used for benchmark regression testing and synthesis prompt development

---

## 9. Inter-Phase Packer (`server/lib/runtime/inter-phase-packer.ts`)

A canonical schema for packing and unpacking phase outputs between phases:
- `HANDOFF_VERSION` exported constant — bumping forces phase cache invalidation for all downstream phases
- Ensures consistent data types across phase boundaries
- Prevents schema drift between upstream producers and downstream consumers

---

## 10. Novelty Summary for Attorney

| System | Key Novel Feature |
|--------|------------------|
| Synthesis correction layer | INSIGHT_PRESERVED_PATTERNS exceptions to prohibition; semantic hardening audit; single-action purity check |
| Synthesis correction cache | Content-addressed cache keyed on decisionState fingerprint |
| Synthesis warm start | Prior attempt as self-correction context in retry prompts |
| Four-layer contract | Strictly ordered four-pass enforcement before any publication |
| Synthesis isolation harness | Independent testability of synthesis without full pipeline |
| Inter-phase packer | Versioned schema with cache invalidation on version bump |

---

## 11. Attorney Notes

- The **Four-Layer Contract** is a novel structural enforcement mechanism — the idea that AI output must pass four independently defined enforcement layers before publication (not just one quality check) is a strong independent claim.
- The **synthesis correction layer's semantic hardening audit** (with `whySemanticIsolationPassed`, `singleActionPurityPassed`, etc.) constitutes a novel structural output validation schema.
- The **synthesis warm-start** (using prior failed attempt as self-correction context) may have prior art in conversational AI refinement systems; novelty is in the structured governance context.
- Trade secret: the specific banned-phrase list and threshold values in quality utils.
