> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 27: Truth Integrity Arbitration Layer & Terminal Authority
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Truth Integrity Arbitration Layer

**Key implementation file:** `shared/truth-integrity.ts`

### 1.1 Overview

The Truth Integrity Arbitration Layer (TIAL) is a **mandatory, non-bypassable** gate through which every public response must pass. No output is externally observable without passing through this layer.

**Patent anchor (verbatim from codebase):**
> "The truth integrity arbitration layer is executed as a mandatory, non-optional stage in the output pipeline, and no output may be externally observable without passing through said layer."

### 1.2 The Six-Stage Output Filter Pipeline (`OUTPUT_FILTER_PIPELINE`)

The pipeline is a **locked, ordered** sequence. Stages are not reorderable.

| Stage | Name | Function |
|-------|------|----------|
| 1 | `source_validation` | Validates that candidate sources are from approved origins |
| 2 | `corruption_repair` | Applies `repairCorruption()` to remove structural corruption |
| 3 | `substantive_check` | Verifies output is substantive (not blank, canned, or templated) |
| 4 | `sanitization` | Applies `sanitizePublicOutput()` — protocol leak removal, banned language |
| 5 | `source_candidate_collection` | Collects candidate bodies (synth, recovery) for arbitration |
| 6 | `truth_integrity_gate` | Runs claim-overlap analysis and selects the winning candidate |

### 1.3 Candidate Type Taxonomy

Only two candidate types may be collected for arbitration:

| Type | Description |
|------|-------------|
| `synth` | The primary synthesized output from the Synthesis Isolation Harness |
| `recovery` | The advisory recovery output from the verified-phase rescue mechanism |
| `none` | Reserved for the WITHHOLD path (no candidate) |

**Critical: `baseline` is excluded.** The `standardOutput` (baseline vanilla-AI comparison) is **never** a candidate for the proof answer. It is comparison-only. Removing the `baseline` type from the taxonomy makes any future reintroduction a compile error.

### 1.4 Claim-Overlap Arbitration

When multiple candidates are present (e.g., synth + recovery), the arbitration layer runs **claim-overlap analysis** to select the surviving candidate:
- Each candidate body is parsed for claim propositions
- Overlapping claims (present in both) are identified
- The candidate with higher claim density and lower contradiction rate wins
- The winning candidate's posture and confidence are forced downstream — no override upward

### 1.5 Posture and Confidence Forcing

The gate forces two downstream signals based on the surviving candidate:
- **Posture** — the epistemic posture of the output (certain/hedged/qualified/withheld)
- **Confidence** — the confidence tier (high/medium/low/none)

**Forcing rule:** Downstream code may further **downgrade** posture and confidence but **never override them upward**. This prevents synthesis or post-processing steps from inflating the confidence of a marginally passing output.

### 1.6 Content Character Classification

The gate classifies each candidate body's **content character**:
- Identifies when a candidate is using template abstain output (the legacy "I cannot fully resolve…" envelope)
- Prevents template abstain output from masquerading as a real synth or recovery candidate
- Template abstain → classified as `none` → WITHHOLD path

---

## 2. Terminal Authority Layer

**Key implementation file:** `server/lib/runtime/terminal-authority.ts`

### 2.1 Overview

The Terminal Authority Layer (TAL) runs **after synthesis and before persistence/response serialization**. It is the single source of truth for the final verdict governing all user-facing session fields.

### 2.2 Four-Verdict Taxonomy

| Verdict | Meaning | Public Effect |
|---------|---------|---------------|
| `certified` | Every required gate passed | Full output released with certification badge |
| `advisory` | Output produced but at least one gate fell back | Output released with advisory notice |
| `withheld` | No deliverable answer produced | Structured withhold message released |
| `failed` | Session failure (system error, hardlock, etc.) | Error state; no content released |

### 2.3 Field Consistency Enforcement

The TAL guarantees that exactly one verdict governs **six session fields simultaneously**:
1. `publicationState`
2. `finalStatus`
3. `outputStatus`
4. `synthesizedOutput` (the body the user reads)
5. `terminalAssessment.delivery_tier / certification_passed / blocking_failures`
6. `adaptiveIntelligence.confidenceLevel / confidenceJustification`

**Problem solved (Task #1009/#1016):** Prior to the TAL, the certified-delivery write shortcut in `phase-controller.ts` bypassed trust-degradation signals, resulting in sessions being stamped `certified` when they should have been `advisory`. The TAL closes this by being the **only allowed write site for the verdict**.

### 2.4 Critical Failure Detection

The TAL's `hasCriticalFailure()` function checks conditions that disqualify `certified` delivery:
- `finalStatus` ≠ `certified` or `finalStatus` ≠ `delivered`
- `outputStatus` does not indicate successful delivery
- `adaptiveIntelligence.hardlockActive` is true
- ADES state is `ades_blocking_withhold_required` or `ades_contradiction_unresolved`
- Required phase degradation detected (at least one REQUIRED_ENFORCEMENT_PHASE degraded)
- Execution coverage below minimum threshold

---

## 3. Canonical Governance Contract

**Key implementation file:** `shared/governance-contract.ts`

A **pure module** (no I/O, no storage, no network calls) that serves as the single source of truth for the structural governance layer.

### 3.1 What the Contract Owns

1. **Internal terminal state vocabulary (4 states):** `VALID_DECISION | DEGRADED_DECISION | FAILED | HARDLOCK`
2. **Internal→public translation mapper** (`translateToPublic`): the only allowed producer of user-facing trust copy (3 public states: `certified | advisory | withheld`)
3. **Integrity score formula** (locked weights + locked version)
4. **Hardlock justification structural shape** (no free-text user data)
5. **Audit trace entry shape** (write-once log records)
6. **Run-state consistency validator** (rejects illegal tuples before they leave the system)
7. **System-version constants** (attest deterministic run)

### 3.2 What the Contract Deliberately Does Not Own

- DB writes (only the storage layer does that)
- Output text (only `translateToPublic` produces user-facing labels)
- Status transitions (owned by `session-state-machine.ts`)
- Route families (owned by `route-families.ts`)

This separation of concerns is a formal architectural decision documented in the contract file.

### 3.3 Internal→Public Translation Layer

The translation is **the only allowed producer** of user-facing trust copy:

| Internal State | Public State | User-Facing Copy |
|---------------|-------------|-----------------|
| `VALID_DECISION` | `certified` | Trust copy from `PUBLICATION_TRUST_COPY` |
| `DEGRADED_DECISION` | `advisory` | Advisory-qualified trust copy |
| `FAILED` | `withheld` | Withhold message |
| `HARDLOCK` | `withheld` | Hardlock-specific message |

---

## 4. Session State Machine

**Key implementation file:** `shared/session-state-machine.ts`

Defines the canonical triple `(SessionStatus, FinalStatus, OutputStatus)` and the allowed combinations. The governance contract's run-state validator calls `isCanonicalCombination()` before any write to reject illegal state tuples.

---

## 5. Novelty Summary for Attorney

| Feature | Prior Art | RESONANCE Distinction |
|---------|-----------|----------------------|
| Mandatory non-bypassable output gate | Content moderation (bypassable) | Contractually non-bypassable gate with patent anchor verbatim in code |
| Claim-overlap candidate arbitration | None | Multi-candidate bodies arbitrated by claim proposition overlap |
| Posture/confidence forcing | None | Gate forces downstream signals; downstream may only downgrade, never upgrade |
| Template abstain detection | None | Content character classification prevents template output from masquerading as real answer |
| Four-verdict terminal authority | Binary pass/fail | certified/advisory/withheld/failed with field consistency enforcement across 6 fields |
| Internal→public translation layer | None | Sole permitted producer of user-facing trust copy; pure module, no I/O |
| Run-state consistency validator | Database constraints | Semantic validator rejecting illegal state triples before persistence |
| Locked governance contract | None | Pure module (no I/O) serving as single source of truth for governance |

---

## 6. Attorney Notes

- The Truth Integrity Arbitration Layer's patent anchor ("no output may be externally observable without passing through said layer") is already written into the codebase in a patent-aware comment. Attorney should ensure the claim language tracks this formulation.
- The baseline exclusion from candidate types (type-level enforcement, not just runtime check) is a novel software engineering approach to preventing future regressions — attorney should consider claiming both the exclusion rule and the compile-time enforcement mechanism.
- The governance contract's pure-module architecture (no I/O, no storage, no network) is patent-worthy because it creates a formal separation between governance logic and infrastructure — analogous to a formal contract in software law.
