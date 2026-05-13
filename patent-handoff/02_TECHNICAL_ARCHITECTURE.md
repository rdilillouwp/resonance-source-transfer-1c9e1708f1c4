> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Technical Architecture — RESONANCE Runtime Engine

## Architecture Overview

RESONANCE is a layered execution governance system organized into five functional zones:

1. **Input Classification & Routing** — Execution Governor, route detection, depth calibration
2. **Phase Execution Loop** — Phase Controller, executors, BYOK sidecar, providers
3. **State Accumulation & Enforcement** — DecisionState, constraint selection, four-layer contract, evidence grounding
4. **Post-Analysis Governance** — Cross-phase contradiction referee, ADES containment, delivery gate
5. **Certification & Publication** — Terminal Authority, certificate generator, output bundle assembler

```mermaid
flowchart TD
    A[User Input] --> B[Execution Governor]
    B -->|complexity tier + route profile| C[Phase Controller]
    C -->|phase sequence| D[Phase Executor]
    D -->|AI call| E[Provider: OpenAI / Anthropic / Gemini]
    E -->|raw output| F[Phase Validator]
    F -->|validated output| G[DecisionState Accumulator]
    G -->|state delta| H[Constraint Selection Engine]
    H -->|dominant constraint| G
    D -->|parallel path| I[BYOK Sidecar Baseline]
    G -->|complete state| J[Four-Layer Contract Check]
    J -->|pass/degrade| K[Cross-Phase Contradiction Referee]
    K -->|pass/withhold| L[Final Answer Synthesizer]
    L -->|synthesis candidate| M[ADES Containment + Delivery Gate]
    M -->|approved artifact| N[Terminal Authority]
    N -->|internal verdict| O[Publication State Translator]
    O -->|certified/advisory/withheld| P[Certificate Generator]
    P --> Q[Output Bundle Assembler]
    Q --> R[User Response]
    
    F -->|hardlock condition| S[Hardlock Manager]
    S -->|terminal state| T[Audit Logger]
```

## Runtime Layers

### Layer 1: Input Classification & Routing

**Files:** `server/lib/runtime/execution-governor.ts`, `server/lib/runtime/route-detection.ts`, `server/lib/depth-calibration.ts`, `server/lib/route-governance.ts`

The Execution Governor is the sole routing authority. It receives user input and produces:
- `ComplexityTier`: `express | low-depth | standard | deep`
- `RouteProfile`: `full | creative | analysis | psych | express`
- Phase list: ordered sequence of phase IDs for execution
- `GovernorTier`: `LOW | MEDIUM | HIGH` (maps to cognitive intensity)

**Classification logic** (`execution-governor.ts: classifyInput()`):
- Weighted scoring over five dimensions: input length, constraint count, entity count, ambiguity score, domain flag
- Weights: w1=0.15 (length), w2=0.20 (constraints), w3=0.15 (entities), w4=0.25 (ambiguity), w5=0.25 (domain)
- `LOW` tier → bypass cognitive enrichment
- `MEDIUM/HIGH` tier → full four-layer contract enforcement

**Protected category floor** (`server/lib/route-governance.ts: getProtectedCategoryFloor()`):
- Inputs matching trauma, identity, legal, medical, psychological, or financial patterns receive a minimum complexity floor
- Prevents express-route shortcuts for high-sensitivity content

**Depth calibration** (`server/lib/depth-calibration.ts`):
- Secondary evaluation for ambiguous inputs
- Checks: multi-interpretation risk, abstract domain ambiguity, hidden depth risk, context sensitivity, compression risk, low confidence
- Can force upgrade to full-protocol route

### Layer 2: Phase Execution Loop

**Files:** `server/lib/runtime/phase-controller.ts`, `server/lib/runtime/executors/phase-executor.ts`, `server/lib/runtime/deep-shield.ts`, `server/lib/runtime/byok-sidecar.ts`

The Phase Controller (`phase-controller.ts`) is the runtime orchestrator. It:
1. Retrieves the session and route from the Governor
2. Iterates through the ordered phase list
3. For each phase, calls `executePhase()` via the executor
4. Accumulates output into `DecisionState` via `mergeStateDelta()`
5. Checks hardlock conditions after each phase
6. Manages the parallel phase group dispatch (Task #1403)

**Phase prompting:** `deep-shield.ts` contains the full prompt library for 24+ phases, organized by domain (music/psych, generic, creative, etc.). Prompts are selected by domain classifier.

**Inter-phase handoff:** `inter-phase-packer.ts` compresses prior phase outputs for next-phase context, with token budget management.

**Canonical shell validation:** Synthesis output is validated for structural completeness — four named block sections (BLOCK_CORE_READ, BLOCK_FULL_ANALYSIS, BLOCK_CONFIDENCE, BLOCK_DEEP_VIEW) must all be present and non-empty.

**BYOK baseline:** Runs in parallel with the protocol pipeline. Uses `runByokBaseline()` with no system prompt, no phase structure — pure raw AI response for comparison.

### Layer 3: State Accumulation & Enforcement

**Files:** `server/lib/runtime/decision-state.ts`, `server/lib/runtime/constraint-selection-engine.ts`, `server/lib/runtime/four-layer-contract.ts`, `server/lib/runtime/evidence-grounding.ts`, `server/lib/runtime/cognitive-model-builder.ts`

**DecisionState** is the central data structure. Built incrementally across phases via `mergeStateDelta()` with authority-tier enforcement:
- Tier 1 fields (phases 1-16): `finalDecision`, `primaryRisk`, `dominantConstraint`
- Tier 2 fields (phases 17-20): advisory enrichment
- Tier 3 fields (closing phases): delivery metadata

Key `DecisionState` sub-objects:
- `stability`: confidenceScore, stabilityVerdict, reversalThreshold, contradictionCount
- `pressure`: pressureVerdict, criticalFailureMode, breakpoint
- `execution`: criticalActions, commitmentVerdict, doThisNow/Next/Not
- `monitoring`: decisionStatus, liveSignals, alertConditions
- `authority`: decisionLocked, lockPhase, overrideTriggered

**Constraint Selection Engine** runs after constraint-relevant phases:
1. Extracts constraint candidates via LLM call
2. Normalizes via semantic cluster map (income_loss, child_impact, mortgage_default, etc.)
3. Expands proxy labels (e.g., "financial stress" → explicit consequence chain)
4. Filters non-constraints (aspirations, preferences, emotions)
5. Runs pairwise-elimination tournament using ranked criteria
6. Cross-validates stability across multiple selection runs
7. Locks dominant constraint into `DecisionState.dominantConstraint`

**Four-Layer Contract** enforces cognitive completeness:
- Layer 1: Grounding & Reality Alignment (always required at phase entry)
- Layer 2: Knowledge Confidence Model (required for MEDIUM/HIGH governor tiers)
- Layer 3: Consequence & Forward Simulation (deferred at phase entry; required at terminal for deep routes)
- Layer 4: Adversarial Hard Mode (deferred at phase entry; required at terminal for deep routes)

### Layer 4: Post-Analysis Governance

**Files:** `server/lib/runtime/cross-phase-contradiction-referee.ts`, `server/lib/runtime/ades-containment.ts`, `server/lib/runtime/delivery-gate.ts`, `server/lib/runtime/hardlock-manager.ts`

**Cross-Phase Contradiction Referee** evaluates six rules in fixed priority order:
```
R6 CERTIFICATE_PRECONDITION_VIOLATION  → BLOCKING
R1 TIER_ASSERTION_MISMATCH             → BLOCKING
R2 CONSTRAINT_INVERSION                → BLOCKING
R5 CONFIDENCE_FLOOR_VIOLATION          → BLOCKING (ADVISORY under IDM)
R3 TONAL_REGISTER_DRIFT               → REPAIRABLE
R4 PHASE_FAMILY_CONTAMINATION          → REPAIRABLE
```
Repairable violations trigger a targeted phase re-execution; if the re-execution still fires, the rule escalates to blocking. One blocking violation is marked `dispositive`; concurrent blockers are `superseded`.

**ADES Containment** (`ades-containment.ts`):
- Five internal states: `ades_ok`, `ades_warning_recoverable`, `ades_contradiction_repairable`, `ades_contradiction_unresolved`, `ades_blocking_withhold_required`
- Delivery gate: only `user_final_answer` and `withhold_message` artifact classes may be committed
- Diagnostic leak scan: 15+ regex patterns detect any internal state string in candidate output
- Decision space contradiction scan: detects overlap between available and prohibited action sets

**Delivery Gate** (`delivery-gate.ts`):
- Blocking checks: empty output, missing required fields, null publicDecisionOutput for decision sessions
- Post-delivery async: certificate generation, quality gate, confidence evaluation, emergence detection
- Delivery state lifecycle: `processing → synthesizing → validating_for_delivery → delivered → post_processing → complete`

**Hardlock Manager** (`hardlock-manager.ts`):
- `triggerHardlock()`: single entry point for terminal lockout
- V2 path (current): routes through `persistTerminalOutcome()` — single atomic writer
- V1 path (legacy): direct `updateSessionStatus()` — preserved for backward compat
- Token restore: attempts to unmark session token and decrement invite code use count

### Layer 5: Certification & Publication

**Files:** `server/lib/runtime/terminal-authority.ts`, `server/lib/runtime/decision-certificate-generator.ts`, `server/lib/runtime/output-bundle-assembler.ts`, `shared/governance-contract.ts`, `shared/coherence-contract.ts`

**Terminal Authority** (`terminal-authority.ts`):
- Input: session row + adaptive intelligence record
- Evaluates: finalStatus, outputStatus, publicationState, integrityScore, terminalAssessment
- Output: `TerminalVerdict` = `certified | advisory | withheld | failed`
- Governs all user-facing fields in a single pass — no other module may rewrite publication state

**Publication State Translation:**
```
Internal State          → Public State
VALID_DECISION          → certified
DEGRADED_DECISION       → advisory
FAILED                  → withheld or advisory (recovery path)
HARDLOCK                → withheld
```
This mapping lives in `shared/governance-contract.ts` as the single source of truth. Any new internal state must update this module first.

**Certificate Generator** (`decision-certificate-generator.ts`):
5-step hash chain:
```
step1 = sha256(sessionId + inputHash + constraintSelectionSnapshot)
step2 = sha256(step1 + validatedFields)
step3 = sha256(step2 + sha256(v2Output))
step4 = sha256(step3 + validationResults)
step5 = sha256(step4 + timestampChain)
[if publicNarration present]: final = sha256(step5 + publicNarration)
```
Certificate is persisted to `decision_certificates` table and exportable as self-contained HTML.

**Output Bundle Assembler** (`output-bundle-assembler.ts`):
- Parses phase outputs into structured `OutputBundle` canonical type
- Extracts: `LiteralObservation`, `SymbolicInterpretation`, `CopyVariants`, `TitleSuggestions`, `TagBlocks`, `IdentityStatus`, `PsychologicalProfile`
- Persists to `output_bundles` table

## Session State Machine

**File:** `shared/session-state-machine.ts`

Canonical status transitions:
```
pending → in_progress → finalizing → completed
                      ↘ hardlocked
                      ↘ failed
                      ↘ completed_with_errors
                      ↘ knowledge_gap
```

Canonical terminal combinations (validated at storage boundary):
- `(completed, certified, delivered)` — full certification
- `(completed_with_errors, degraded, delivered)` — degraded certification
- `(knowledge_gap, knowledge_gap, withheld)` — structured withhold
- `(hardlocked, hardlocked, hardlocked)` — terminal lockout

## Data Flow: Session Creation to Delivery

```mermaid
sequenceDiagram
    participant User
    participant API as Routes (routes.ts)
    participant Gov as Execution Governor
    participant PC as Phase Controller
    participant PE as Phase Executor
    participant DS as DecisionState
    participant CSE as Constraint Selection Engine
    participant CPR as Cross-Phase Referee
    participant DG as Delivery Gate
    participant TA as Terminal Authority
    participant CG as Certificate Generator

    User->>API: POST /api/sessions with userInput
    API->>Gov: classifyInput(userInput)
    Gov-->>API: {tier, profile, phaseList}
    API->>PC: runSessionToCompletion(sessionId)
    loop For each phase in route
        PC->>PE: executePhase(phaseId, context)
        PE->>PE: callModel(provider, prompt)
        PE-->>PC: {output, passed/failed}
        PC->>DS: mergeStateDelta(phaseOutput)
        alt Decision phase
            DS->>CSE: runConstraintSelection()
            CSE-->>DS: dominantConstraint
        end
        alt Hardlock condition
            PC->>PC: triggerHardlock(reason)
        end
    end
    PC->>CPR: runCrossPhaseReferee(context)
    CPR-->>PC: {action: pass/withhold/repair}
    PC->>PC: synthesizeFinalAnswer()
    PC->>DG: runDeliveryGate(payload)
    DG-->>PC: {passed, warnings}
    PC->>TA: runTerminalAuthority(session)
    TA-->>PC: {verdict: certified/advisory/withheld}
    PC->>CG: generateDecisionCertificate(sessionId)
    CG-->>PC: {certificate, hash}
    PC->>User: finalPublicAnswer + certificationStatus
```

## Component Relationships

```mermaid
graph TD
    EG[Execution Governor] -->|routes to| PC[Phase Controller]
    PC -->|calls| PE[Phase Executor]
    PE -->|raw output| PV[Phase Validator]
    PV -->|hardlock check| HM[Hardlock Manager]
    PV -->|valid output| DS[Decision State]
    DS -->|constraint candidates| CSE[Constraint Selection Engine]
    CSE -->|dominant constraint| DS
    DS -->|state| FLC[Four-Layer Contract]
    FLC -->|grounding data| EG2[Evidence Grounding]
    FLC -->|knowledge check| KC[Knowledge Confidence]
    FLC -->|consequence sim| CS[Consequence Simulation]
    FLC -->|adversarial| AC[Adversarial Challenge]
    DS -->|final state| CPR[Cross-Phase Referee]
    CPR -->|approved| FA[Final Answer Synthesizer]
    FA -->|candidate| ADES[ADES Containment]
    ADES -->|artifact| DG[Delivery Gate]
    DG -->|approved| TA[Terminal Authority]
    TA -->|verdict| PST[Publication State Translator]
    PST -->|certified/advisory/withheld| CG[Certificate Generator]
    CG -->|hash chain| OB[Output Bundle Assembler]
    OB -->|structured bundle| DB[(PostgreSQL)]
```

## Governance Contracts (Shared Layer)

**Files in `shared/`:**

| Contract | File | Purpose |
|---|---|---|
| Artifact Quality Contract | `artifact-contract.ts` | Six-section canonical output shape: executive_verdict, confidence_and_trust, core_answer, decision_action_guidance, supporting_proof, export |
| Master Coherence Contract | `coherence-contract.ts` | Single source of truth for certified/advisory/withheld; re-exports from publication-contract |
| Governance Contract | `governance-contract.ts` | Internal terminal states, public translation, integrity score formula, hardlock justification shape, audit trace schema |
| Publication Contract | `publication-contract.ts` | PUBLICATION_STATES enum, PUBLICATION_REASON_CODES, WITHHOLD_REASON_USER_LINES |
| Hardlock Public Contract | `hardlock-public-contract.ts` | Public-safe hardlock reason shapes (no internal labels in user-facing output) |
| Delivery Tier | `delivery-tier.ts` | TerminalAssessment structure, delivery tier taxonomy |
| Truth Integrity | `truth-integrity.ts` | Canonical body-selection gate (truthIntegrityGate) |
| Calibration Contract | `calibration-contract.ts` | Input type / execution mode classification |
| Session State Machine | `session-state-machine.ts` | Canonical terminal status combinations, isCanonicalCombination() validator |

## Memory and Storage Architecture

- **PostgreSQL (Drizzle ORM):** Sessions, phase executions, audit logs, decision certificates, output bundles, adaptive memory entries, emergent functions, symbol extractions
- **In-memory (server process):** Phase reuse cache (hash-keyed, 30-min TTL, 200-entry max), session transition logs, run integrity records, per-session DecisionState mutex queue
- **sessionStorage (browser):** BYOK API keys (Anthropic, Gemini) — never persisted server-side
- **AsyncLocalStorage:** Attribution context for per-phase attribution recording

## Frontend Architecture

**Technology:** React + TypeScript + Vite + Wouter + TanStack Query + Shadcn/ui + Tailwind CSS

Key frontend components:
- `client/src/components/resonance/` — animated engine visualization (gyroscope, wheel, cone, rings)
- `client/src/pages/session-runner.tsx` — main run interface with three-zone layout
- `client/src/pages/admindashboard.tsx` — admin control panel
- Progressive output streaming via `progress-stream.ts` + `streaming-events.ts`
