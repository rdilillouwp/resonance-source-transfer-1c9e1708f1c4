# PUBLICATION STATE INVARIANTS
**RESONANCE Runtime Engine — Epic #1325 / Child Task #1325F**
**Version**: 1.0.0 | **Status**: APPROVED FOR IMPLEMENTATION
**Generated**: 2026-05-06

---

## 1. Purpose

This document formally defines the four publication states and their associated invariants, failure cases, edge-case handling, and enforcement strategy. It is the authoritative contract for the hardening of `persist-terminal-outcome.ts`.

---

## 2. Publication State Taxonomy

The system uses exactly four terminal publication states. These states are mutually exclusive and exhaustive — every terminal session must be in exactly one state.

| State | Session Status | User-Visible Meaning | Internal Terminal State |
|---|---|---|---|
| `certified` | `completed` | Full validated analysis delivered | `VALID_DECISION` |
| `advisory` | `completed_with_errors` | Partial analysis delivered with caveats | `DEGRADED_DECISION` |
| `withheld` | `knowledge_gap` | Output suppressed (policy/safety/data quality) | `FAILED` |
| `failed` | `failed` | Runtime/infrastructure failure | `HARDLOCK` |

---

## 3. Formal Invariant Definitions

### PI-1: `failed` State Invariant
**Definition**: A session persisted in `failed` state must have null or empty synthesized output.

**Formal**: `publicationState = "failed" → (synthesizedOutput IS NULL OR LENGTH(synthesizedOutput) = 0)`

**Rationale**: A runtime failure means no output was produced by the synthesis engine. Persisting any output in `failed` state would create a contradictory row where a failure carries a result, misleading downstream consumers and audit readers.

**Enforcement point**: `persist-terminal-outcome.ts`, within `enforcePipelineInvariants()`, before the database write transaction begins.

**Violation response**: Throw `PublicationInvariantError("PI-1: failed state with non-empty synthesized output")`. Route to emergency advisory with synthesized output preserved under `advisory` state. Emit `PI_VIOLATION` audit log entry with invariant code and observed values.

---

### PI-2: `withheld` State Invariant
**Definition**: A session persisted in `withheld` state must have null, empty, or safety-blocked synthesized output.

**Formal**: `publicationState = "withheld" → (synthesizedOutput IS NULL OR LENGTH(synthesizedOutput) = 0 OR synthesizedOutput = CANONICAL_WITHHOLD_BODY)`

**Rationale**: Withheld sessions represent policy suppression — the system explicitly decided not to surface the content. Any substantive synthesized output in a `withheld` row indicates a suppression failure.

**Enforcement point**: `persist-terminal-outcome.ts`, `enforcePipelineInvariants()`.

**Violation response**: If synthesized output is substantive (≥300 chars) and state is `withheld`, this is a policy bypass — hard error. Do NOT promote to advisory. Emit `PI_VIOLATION` audit log with severity `CRITICAL`. Block the write. Fail the session with `failed` state and empty output.

---

### PI-3: `advisory` State Invariant
**Definition**: A session persisted in `advisory` state must have substantive synthesized output AND at least one logged degradation reason.

**Formal**:
```
publicationState = "advisory" →
  (LENGTH(synthesizedOutput) ≥ 300
   AND advisoryCauses IS NOT NULL
   AND ARRAY_LENGTH(advisoryCauses, 1) ≥ 1
   AND advisoryCauses[1] IS NOT NULL
   AND advisoryCauses[1] ≠ '')
```

**Rationale**: An advisory without substantive content is a fake advisory — it appears to deliver analysis while delivering nothing. The degradation reason is required for auditability and user transparency.

**Enforcement point**: `persist-terminal-outcome.ts`, `assertValidPublicationOutcome()` (upgrade existing 200-char check to 300-char).

**Violation response**:
- If output length is 1–299 chars: attempt rescue via `finalization-rescue.ts` with `ADVISORY_TOO_SHORT` trigger. If rescue produces ≥300 chars, persist as advisory. If rescue fails, persist as `withheld` with cause `INSUFFICIENT_ADVISORY_CONTENT`.
- If output is null/empty: persist as `withheld`.
- If `advisoryCauses` is empty: inject synthetic cause `"Degraded output — reason not recorded by pipeline"`. Emit `PI_VIOLATION` audit log (severity `WARN`).

---

### PI-4: `certified` State Invariant
**Definition**: A session persisted in `certified` state must have substantive synthesized output AND all required validators must have passed.

**Formal**:
```
publicationState = "certified" →
  (LENGTH(synthesizedOutput) ≥ 300
   AND truthIntegrityMetadata IS NOT NULL
   AND truthIntegrityMetadata.validatorPassCount ≥ REQUIRED_VALIDATOR_COUNT
   AND synthesizedOutput ≠ CANONICAL_WITHHOLD_BODY
   AND synthesizedOutput ≠ FAILURE_ENVELOPE_FINAL_ANSWER)
```

**Rationale**: Certification represents the system's highest trust claim. Certifying a short, canned, or unvalidated output damages the core trust proposition of the platform.

**Enforcement point**: `persist-terminal-outcome.ts`, `assertValidPublicationOutcome()`.

**Violation response**: Downgrade to `advisory` with cause `CERTIFICATION_CRITERIA_NOT_MET`. Do not block the write. Emit `PI_VIOLATION` audit log (severity `WARN`).

---

## 4. Invariant Enforcement Architecture

### 4.1 Assertion Layer Location

All four invariants are asserted in `persist-terminal-outcome.ts` at the point **after** sanitization and **before** the database transaction begins. The call sequence is:

```
sanitizeOutput(outcome)
  → assertValidPublicationOutcome(outcome)    // PI-3, PI-4 (existing, strengthened)
  → enforcePipelineInvariants(outcome)         // PI-1, PI-2, PI-3, PI-4 (new hard layer)
  → IStorage.persistTerminalTruthAtomic(...)   // DB write
```

### 4.2 Error Taxonomy

| Code | Severity | Block Write? | Fallback Action |
|---|---|---|---|
| `PI-1-VIOLATION` | `CRITICAL` | YES | Downgrade to advisory; preserve output |
| `PI-2-BYPASS` | `CRITICAL` | YES | Fail session; emit critical alert |
| `PI-3-SHORT` | `WARN` | NO | Attempt rescue; downgrade to withheld if rescue fails |
| `PI-3-NO-CAUSE` | `WARN` | NO | Inject synthetic cause; continue |
| `PI-4-DOWNGRADE` | `WARN` | NO | Downgrade to advisory |

### 4.3 Audit Log Entry Format (PI Violations)

```json
{
  "eventType": "PUBLICATION_STATE_INVARIANT_VIOLATION",
  "eventCategory": "PRODUCT_FAILURE",
  "invariantCode": "PI-1" | "PI-2" | "PI-3" | "PI-4",
  "severity": "CRITICAL" | "WARN",
  "sessionId": "<string>",
  "intendedState": "<certified|advisory|withheld|failed>",
  "actualState": "<state after correction>",
  "synthesizedOutputLength": <number>,
  "advisoryCauseCount": <number>,
  "validatorPassCount": <number>,
  "timestamp": "<ISO8601>"
}
```

---

## 5. Quality Gate Hardening

Quality gates fire before the publication state decision (in the finalization layer, before `persist-terminal-outcome.ts`).

### 5.1 Rejection Codes

| Code | Definition | Detection Logic |
|---|---|---|
| `QG-LISTICLE` | Output is bullet-only with no connective reasoning | Lines starting with `•`, `-`, `*`, or digit+period exceed 70% of non-empty lines AND no sentences ≥40 chars between bullets |
| `QG-FAKE-REFUSAL` | Canned "I cannot determine" with no substantive reasoning | Output matches `FAKE_REFUSAL_PATTERNS` regex AND total substantive content <200 chars |
| `QG-NO-DECISION-BOUNDARY` | Decision-type session lacks an explicit recommendation | Session `analysisType` is decision-shaped AND output contains none of `DECISION_BOUNDARY_MARKERS` |
| `QG-NO-CONDITIONAL-FRAMING` | Conditional output lacks framing markers | Phase requires conditional framing AND output contains none of `CONDITIONAL_FRAMING_MARKERS` |

### 5.2 Repair Pass Constraints

The repair pass, when triggered, is **structurally constrained**:
- Allowed: whitespace normalization, paragraph joining, removing orphan bullets
- Allowed: converting bullet lists to prose where bullets are sub-clauses
- NOT allowed: adding new conclusions, facts, or reasoning steps
- NOT allowed: changing the semantic content or overriding a knowledge gap
- NOT allowed: inventing decision recommendations for `QG-NO-DECISION-BOUNDARY` — this must route to `advisory` with appropriate cause

### 5.3 Fake Refusal vs. Genuine Knowledge Gap

A genuine knowledge gap is distinguished from a fake refusal by:
1. Length: genuine knowledge gaps are typically ≥150 chars explaining what is unknown and why
2. Specificity: genuine gaps reference the specific missing information
3. Reasoning trace: genuine gaps show reasoning up to the limit of available information

A fake refusal (`QG-FAKE-REFUSAL`) routes to `withheld` with cause `FAKE_REFUSAL_DETECTED`. A genuine knowledge gap routes normally to `advisory` or `withheld` with cause `KNOWLEDGE_GAP`.

---

## 6. Failure Cases

| Case | Trigger | Handling |
|---|---|---|
| **FC-1: PI-1 violation** | `failed` state written with non-empty synthesized output | Block write; downgrade to advisory; emit `PI-1-VIOLATION` |
| **FC-2: PI-2 bypass** | `withheld` state written with substantive output | Block write; hard-fail session; emit `PI-2-BYPASS` CRITICAL |
| **FC-3: PI-3 short advisory** | `advisory` output <300 chars | Rescue attempt; downgrade to withheld on rescue failure |
| **FC-4: PI-4 unvalidated certified** | `certified` state without validator pass count | Downgrade to advisory |
| **FC-5: Concurrent writes** | Two writers race to persist terminal state | `persistTerminalTruthAtomic` uses transaction; second writer gets constraint violation; idempotency check added |
| **FC-6: Invariant assertion throws** | Uncaught exception in the assertion layer itself (not a violation — the assertion code crashes) | Catch; emit `INVARIANT_ASSERTION_ERROR` audit log with full stack trace and severity `CRITICAL`; route session to `failed` state with empty synthesized output; block original write. Do NOT proceed with the intended state — an unknown assertion failure is treated as an unknown invariant state, and the safe default is `failed`. |

---

## 7. Edge Cases

| Case | Handling |
|---|---|
| Advisory output is exactly 300 chars | Passes PI-3 (≥300, not >300) |
| Certified output is exactly 300 chars | Passes PI-4 |
| Advisory with multiple causes, first is empty string | Cause count check uses non-empty cause count |
| Withheld with `CANONICAL_WITHHOLD_BODY` as synthesized output | Passes PI-2 |
| Failed session where synthesis engine produced partial output | PI-1 fires; partial output preserved under emergency advisory |
| Session hardlocked mid-phase | Maps to `failed` state; PI-1 enforced at finalization |

---

## 8. Test Strategy

### Unit Tests (per-merge CI)
- `publication-invariants.test.ts`:
  - Assert PI-1: failed + non-empty body → write blocked, advisory emitted
  - Assert PI-2: withheld + substantive body → write blocked, critical audit log
  - Assert PI-3: advisory + 299-char body → rescue attempted; 300-char body passes
  - Assert PI-4: certified without validators → downgraded to advisory
  - Assert QG-LISTICLE: bullet-only string → rejection code emitted
  - Assert QG-FAKE-REFUSAL: canned string → routes to withheld

### Contract Tests
- `publication-state-contracts.test.ts`: Assert all four states produce correct `sessionStatus` mapping.

---

## 9. Rollback Criteria

| Trigger | Action |
|---|---|
| PI-3 rescue throws for legitimate advisory sessions | Revert 300-char floor to 200-char; adjust rescue logic before re-deploying |
| PI-2 block incorrectly fires on legitimate withheld sessions | Add debug logging; compare `synthesizedOutput` against `CANONICAL_WITHHOLD_BODY` exact match |
| Publication invariant layer adds >50ms latency per session | Profile assertion layer; move non-blocking assertions to async audit-only path |
