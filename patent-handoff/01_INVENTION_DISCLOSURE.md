> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Invention Disclosure — RESONANCE Runtime Engine

## Technical Field

The invention relates to computer systems and methods for governing, validating, certifying, and auditing the outputs of artificial intelligence language models through a multi-phase execution pipeline with structured enforcement contracts, deterministic constraint selection, cryptographic proof chains, and publication-state gating. The invention operates as a post-model decision enforcement layer — distinct from the AI model itself — that wraps AI inference calls with mandatory governance infrastructure.

## Inventor Notes

*[ATTORNEY FLAG: Confirm actual inventor(s), conception date, and whether any work was performed under employment agreement, contractor relationship, or collaborative arrangement. The following represents technical description only.]*

The system was conceived and implemented as a solution to a specific commercial and technical problem: the complete absence of trustworthy, auditable, reproducible infrastructure for AI-generated conclusions. The inventor identified that existing AI platforms treat model output as the terminal artifact, with no enforcement layer between the model and the user. RESONANCE inverts this: the model is a computation primitive; the governance engine is the product.

The implementation is grounded in the codebase at paths including `server/lib/runtime/`, `shared/`, and `client/src/`. The git history confirms sequential development across hundreds of discrete engineering tasks (Tasks #199 through #1477 visible in commit log).

## Problem Statement

### The Core Technical Problem

AI language models produce outputs that are:

1. **Non-deterministic** — the same input produces different outputs across runs without any formal mechanism for detecting, comparing, or certifying the difference.
2. **Unauditable** — there is no standard infrastructure for recording which model, which prompt, which temperature setting, and which execution path produced a given output.
3. **Unverifiable** — no cryptographic or structural proof exists that a stated "AI conclusion" was actually produced by a specific pipeline rather than fabricated, altered, or selectively chosen.
4. **Unvalidated at the structural level** — existing AI APIs return raw text; there is no enforcement of required fields, required reasoning sections, or minimum confidence thresholds.
5. **Unconstrained at the decision level** — for decision-type inputs (e.g., "should I quit my job"), AI systems either hedge without selection or assert without evidence of a structured constraint-evaluation process.

### What Conventional Systems Lack

Conventional AI orchestration systems (LangChain, LlamaIndex, Semantic Kernel, etc.) address sequencing of AI calls but do not implement:

- Deterministic constraint selection with an auditable elimination tournament
- Formal hardlock states with recovery semantics and credit restoration
- Cryptographic proof chains verifiable by third parties
- Artifact class delivery gates preventing diagnostic state from reaching users
- Cross-phase contradiction detection with rule-specific disposition lifecycle
- Publication state translation with a single internal-to-public mapping chokepoint
- Four-layer cognitive enforcement contracts with degraded-certification fallback

### Historical Context

Prior to RESONANCE, the only available approach for ensuring AI output quality was:
- Prompt engineering (unreliable, no structural enforcement)
- Human review (not scalable)
- Fine-tuning (addresses model behavior, not governance layer)
- Retrieval-augmented generation (addresses knowledge gaps, not decision integrity)

None of these approaches provide the structural, auditable, reversible, and cryptographically verifiable governance layer that RESONANCE implements.

## Implementation Summary

### Core Architecture

RESONANCE is a server-side system implemented in TypeScript on Node.js/Express with PostgreSQL persistence (Drizzle ORM). The system receives a user input, classifies it through the Execution Governor, routes it through a sequence of AI model calls (phases), enforces validation at each phase, accumulates a shared `DecisionState` object, performs post-analysis contradiction checking, generates a synthesis, gates the synthesis through the Terminal Authority, and produces a cryptographically signed certificate.

### Key Modules (VERIFIED IMPLEMENTATION)

**Execution Governor** (`server/lib/runtime/execution-governor.ts`)
- Sole routing authority; classifies inputs by complexity tier (express/low-depth/standard/deep)
- Assigns route profiles (full/creative/analysis/psych/express)
- Manages phase-skip decisions via `shouldSkipPhase()`
- Maintains classifier weights via environment-configurable parameters
- VERIFIED: Contains `classifyInput()`, `governorShouldSkipPhase()`, `evaluateTerminalExitDecision()`

**Phase Controller** (`server/lib/runtime/phase-controller.ts`)
- Orchestrates the entire session lifecycle (10,264 lines — the largest module)
- Manages parallel phase group dispatch (Task #1403)
- Implements the `DecisionState` per-session mutex (`_withDecisionStateLock`)
- Calls `executePhase()` for each route step
- VERIFIED: Contains `parseCanonicalShell()`, `classifyDeterministicCognitionFailure()`

**Decision State** (`server/lib/runtime/decision-state.ts`)
- Defines the shared runtime state object (`DecisionState`) built incrementally across phases
- Authority-tier system: Tier 1 (phases 1-16) owns governing fields; Tier 2 and 3 have limited write authority
- Terminal state resolution via `resolveTerminalState()`
- VERIFIED: Contains complete type definitions for `ConstraintSelection`, `DecisionTerminalState`, `UserInstructionFlags`

**Hardlock Manager** (`server/lib/runtime/hardlock-manager.ts`)
- Implements terminal lockout with dual write path (V1 legacy / V2 unified)
- `triggerHardlock()`: writes terminal state, restores tokens, logs audit record
- `overrideHardlock()`: admin override with HMAC-identified audit trail
- VERIFIED: Token restore logic in `restoreTokenUsage()` — checks `hasRun`, calls `tryUnmarkSessionTokenUsed()`, decrements invite code use count

**Constraint Selection Engine** (`server/lib/runtime/constraint-selection-engine.ts`)
- Extracts constraint candidates from AI phase output via LLM call
- Normalizes candidates against semantic cluster map
- Runs pairwise-elimination tournament using `CONSTRAINT_CATEGORY_RANK` (survival=6, dependency=5, time=4, irreversibility=3, structural=2, opportunity=1)
- Cross-validates selection stability across multiple runs
- VERIFIED: Contains `CATEGORY_KEYWORDS`, `SEMANTIC_CLUSTERS`, `PROXY_EXPANSION_MAP`, `NON_CONSTRAINT_KEYWORDS`

**Four-Layer Contract** (`server/lib/runtime/four-layer-contract.ts`)
- Phase entry contract: enforces Layer 1 (grounding) and Layer 2 (knowledge confidence) at phase entry; defers Layers 3-4
- Terminal certification contract: all four layers required for full certification
- Route-family-aware profiles: factual lookup routes have lighter requirements
- VERIFIED: Contains `PhaseEntryContractResult`, `TerminalCertificationContractResult`, `FourLayerId`

**ADES Containment** (`server/lib/runtime/ades-containment.ts`)
- Defines five internal containment states (ades_ok through ades_blocking_withhold_required)
- `runArtifactDeliveryGate()`: rejects non-deliverable artifact classes
- `checkAdesDiagnosticLeak()`: scans for internal diagnostic state strings in output
- `buildWithholdArtifact()`: generates safe user-facing withhold message
- VERIFIED: Contains `ADES_DIAGNOSTIC_LEAK_PATTERNS`, `WITHHOLD_REASON_ENUM`, `scanDecisionSpaceContradictions()`

**Canonical Proof Chain** (`server/lib/runtime/proof/`)
- Computes deterministic SHA-256 step hashes per phase
- Hash includes: phase ID + input + prior context + provider + timestamp
- VERIFIED: `computeCanonicalStepHash()`, `CURRENT_PROOF_VERSION`

**Decision Certificate Generator** (`server/lib/runtime/decision-certificate-generator.ts`)
- 5-step hash chain: session+input → validated fields → output hash → validation results → timestamp chain → optional narration
- Produces self-contained HTML certificate export
- Trust class: `certified` or `degraded` based on phase degradation tracker
- VERIFIED: `buildHashChain()`, `verifyCertificateIntegrity()`, `renderCertificateHtml()`

**Cross-Phase Contradiction Referee** (`server/lib/runtime/cross-phase-contradiction-referee.ts`)
- Six rules: R1 (tier mismatch), R2 (constraint inversion), R3 (tonal drift), R4 (family contamination), R5 (confidence floor), R6 (certificate precondition)
- Blocking rules: R1, R2, R5, R6. Repairable: R3, R4
- Disposition lifecycle: detected → repaired → escalated → blocked → superseded → ignored_by_exception
- VERIFIED: Complete rule enumeration and `CrossPhaseRuleDisposition` type

**Terminal Authority** (`server/lib/runtime/terminal-authority.ts`)
- Single chokepoint mapping four internal terminal states to three public publication states
- Governs: publicationState, finalStatus/outputStatus, synthesizedOutput, terminalAssessment, confidenceLevel
- VERIFIED: `TerminalVerdict` type, `hasCriticalFailure()` logic

**BYOK Sidecar** (`server/lib/runtime/byok-sidecar.ts`)
- Accepts user-supplied Anthropic, Gemini, or OpenAI API keys
- Executes a raw, no-system-prompt baseline call (strict control group)
- Replay config for deterministic re-execution from recorded `BaselineConfig`
- VERIFIED: `runByokBaseline()`, `BaselineConfig` with model + promptHash + temperature

**Synthesis Normalization** (`server/lib/runtime/synthesis-normalization.ts`)
- Canonical schema: 6 required fields (decision, primary_risk, reasoning, reversal_condition, next_action, confidence)
- Maps label drift to canonical fields (e.g., "Main Risk" → primary_risk)
- Normalizes confidence (0-100 int → 0.0-1.0 float)
- VERIFIED: `CANONICAL_SYNTHESIS_FIELDS`, `FIELD_LABEL_MAP`, `CanonicalSynthesisOutput`

**Adaptive Memory Engine** (`server/lib/runtime/adaptive-memory-engine.ts`)
- Decay-scored cross-session memory with `DECAY_RATE = 0.05` and `PRUNE_THRESHOLD = 0.15`
- Membership-gated: only paid-tier users receive memory context
- Weighted retrieval: `impactWeight × confidenceScore × decayScore × log2(recurrenceCount + 1)`
- VERIFIED: `retrieveMemoryForSession()`, `checkMembershipStatus()`, max 10 entries

**Emergence Detector** (`server/lib/runtime/emergence-detector.ts`)
- Detects novel behavioral patterns via behavioral signature hashing
- Classifies into detection classes (E1-E6) and registry buckets (J1-J8)
- Computes user dependency score and generalization score
- VERIFIED: `computeBehavioralSignature()`, `detectConditions()`, `autoClassify()`

## What Makes the System Different

1. **Governance-first architecture**: The system treats AI inference as a commodity primitive, not as the product.
2. **Formal terminal state machine**: Sessions can only exit through named terminal states with documented transition rules.
3. **Cryptographic accountability**: Every production session produces a verifiable hash chain that can be recomputed by any third party.
4. **Adversarial self-testing**: The four-layer contract mandates an adversarial challenge against the system's own output before certification.
5. **Artifact class typing**: Every candidate output carries a typed artifact class; the delivery gate rejects non-deliverable classes before any content check.

## Commercialization Context

RESONANCE is deployed as a SaaS platform. Primary commercial value derives from:
- **Trust infrastructure for high-stakes AI decisions** (financial, legal, medical, psychological)
- **Auditable AI output** for enterprise compliance use cases
- **Reproducible AI execution** for regulated industries where AI decisions must be defensible
- **Baseline comparison tooling** allowing users to see raw AI output vs. governed output side-by-side

## Deployment Assumptions

- Server-side only; no edge or client-side AI execution
- PostgreSQL as the canonical session/audit persistence layer
- Multiple AI provider support (OpenAI, Anthropic, Gemini) with provider-specific routing
- Session tokens as the usage-control primitive
- Invite-code system for controlled access
