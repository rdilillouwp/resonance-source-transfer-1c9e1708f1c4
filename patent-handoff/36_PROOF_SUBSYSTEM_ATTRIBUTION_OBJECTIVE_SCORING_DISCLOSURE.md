> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 36: Decision Proof Objects, Attribution System & Objective Scoring
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. Decision Proof Object System (`server/lib/runtime/proof/`)

### 1.1 Overview

The Decision Proof Object is a standardized, HMAC-signed, tamper-evident record of a single decision execution. It captures the complete computational provenance of a decision — including inputs, constraints, execution path, model parameters, and decision state — in a form that can be independently verified.

### 1.2 Proof Structure (`decision-proof.ts`)

Each `DecisionProofObject` contains:

| Field | Description |
|-------|-------------|
| `proofVersion` | Version identifier for proof schema compatibility |
| `protocolVersion` | RESONANCE protocol version at execution time |
| `executionVersion` | Execution layer version |
| `inputHash` | SHA-256 of raw user input (normalized for whitespace) |
| `decision` | The committed decision text |
| `primaryRisk` | Primary risk text from the decision output |
| `reasoningFingerprint` | SHA-256 of normalized reasoning text (first 32 hex chars) |
| `constraintMap` | Map of constraint identifiers to their resolved values |
| `confidence` | Numeric confidence score (0–100) |
| `executionHash` | SHA-256 of all proof fields excluding signature |
| `signature` | HMAC-SHA-256 of `executionHash` using server-side secret |
| `timestamp` | Unix timestamp of proof generation |
| `replay.executionPath` | Ordered list of phase identifiers executed |
| `replay.modelParameters` | AI model parameters used during execution |
| `replay.decisionStateSnapshot` | Complete `DecisionState` at proof generation time |
| `sessionId` | Session identifier |
| `runId` | Human-readable run identifier (`RUN-NNNNN`) |

### 1.3 Hash Chain Construction

**`computeInputHash(input)`**: SHA-256 of raw input — stable reference to "what was asked."

**`computeReasoningFingerprint(reasoning)`**: SHA-256 of normalized reasoning text (whitespace collapsed, lowercased) — first 32 hex chars provide a compact reasoning identifier.

**`computeExecutionHash(proof)`**: SHA-256 of 14 canonically ordered proof fields (including sorted `constraintMap` and sorted `replay.modelParameters`) — ensures any field change produces a different hash.

**`computeSignature(executionHash)`**: HMAC-SHA-256 of execution hash using a server-side secret — binds the proof to this specific server instance.

### 1.4 Key Canonicalization

`sortKeys()` recursively sorts all object keys before hashing — ensures the hash is invariant to key insertion order, which could otherwise vary by JavaScript engine.

### 1.5 Proof Verification

`verifyDecisionProof(proof)` performs:
1. Recomputes `executionHash` from proof fields — detects any field tampering
2. Verifies HMAC signature — detects server-secret mismatch
3. Validates `replay.inputHash` matches top-level `inputHash` — detects replay substitution
4. Validates confidence is in range (0–100)
5. Validates timestamp is valid

Returns: `{ valid: boolean, status: "VALID" | "INVALID", mismatches: string[], verifiedAt: ISO-string }`

### 1.6 Step Hash (`proof/step-hash.ts`)

Per-phase cryptographic hash generation:

**Proof versions:**
- `PROOF_VERSION_LEGACY = 1`: Original hash scheme
- `PROOF_VERSION_CANONICAL = 2`: Normalized key sorting
- `PROOF_VERSION_PROVIDER_AWARE = 3`: Includes provider attribution in hash
- `PROOF_VERSION_LOGICAL_PHASE = 4` (current): Full logical-phase-aware hashing

`hashText(text)`: SHA-256 of raw text — used for phase output fingerprinting.

`hashStructuredData(data)`: SHA-256 of deep-sorted JSON — invariant to key order.

### 1.7 Phase Output Parser (`proof/phase-output-parser.ts`)

Extracts structured fields from phase output text for inclusion in the proof chain:
- Parses decision fields (decision, risk, reasoning) from phase output
- Handles multiple output formats (structured JSON, markdown, plain text)
- Produces a canonical parsed form consumed by the step hash

---

## 2. Attribution System

**Key implementation files:**
- `server/lib/runtime/attribution-context.ts`
- `server/lib/runtime/attribution-recorder.ts`
- `server/lib/runtime/attribution-report.ts`

### 2.1 Attribution Context

Defines the execution context for each phase from an attribution perspective:
- Which provider served the call
- Which model version was used
- Which route profile directed execution
- Which constraint was dominant during this phase
- Cost attribution (tokens consumed, estimated cost)

### 2.2 Attribution Recorder

Records per-phase attribution data to the audit log:
- Immutable record of which provider, model, and parameters produced each phase output
- Tied to the phase execution audit row
- Enables post-hoc analysis of which provider contributions to which parts of the protocol

### 2.3 Attribution Report

Aggregates per-phase attribution data into a session-level report:
- Total tokens per provider
- Estimated cost per provider
- Phase completion breakdown by provider
- Route profile vs. actual provider execution comparison

---

## 3. Objective Scoring (`server/objective-scoring.ts`)

### 3.1 Overview

A multi-dimensional scoring system that produces an objective quality score for each completed session.

### 3.2 Score Dimensions

- **Answerability**: Did the system produce a non-empty analysis for an answerable prompt?
- **Evidence grounding**: What share of decision claims are grounded in evidence?
- **Contradiction absence**: Did the session conclude without unresolved contradictions?
- **Constraint satisfaction**: Did the dominant constraint remain consistent throughout?
- **Synthesis completeness**: Did all six structured output fields receive substantive content?
- **Validation passage**: What fraction of validation checks passed?

### 3.3 Score Production

Each dimension is scored 0–100. A weighted composite `objectiveScore` is computed.

The score feeds into:
- Admin session analytics (quality trend tracking)
- Benchmark family calibration
- Certification integrity tier classification (certified / advisory / degraded)
- Outcome feedback loop (user-reported correctness vs. objective score correlation)

---

## 4. Novelty Summary for Attorney

| System | Key Novel Feature |
|--------|------------------|
| Decision proof object | HMAC-signed, multi-field tamper-evident proof with sorted-key canonicalization |
| Proof versions 1–4 | Versioned hash scheme evolution with backward-compatible verification |
| Step hash provenance | Per-phase cryptographic hashing enabling phase-level tamper detection |
| Attribution system | Immutable per-phase provider/model attribution tied to audit log |
| Objective scoring | Multi-dimensional quality score beyond binary pass/fail |

---

## 5. Attorney Notes

- The **Decision Proof Object's HMAC-signed tamper-evident structure** is the core enablement for the "reproducible execution" and "verifiable proof chain" claims. This is arguably the strongest patent element in the system — a complete, verifiable record of a decision computation.
- The **four proof versions** (LEGACY → CANONICAL → PROVIDER_AWARE → LOGICAL_PHASE) demonstrate a coherent evolution of the proof scheme with backward-compatible verification — this is worth noting in the detailed description.
- The **attribution system** providing immutable per-phase provider attribution is novel for AI governance — most systems attribute results to the system as a whole, not per phase.
- The **objective scoring** system's multi-dimensional quality model (not binary pass/fail) may have prior art in academic evaluation frameworks — attorney should check ROUGE/BLEU/G-Eval prior art and distinguish on governance-specific dimensions.
