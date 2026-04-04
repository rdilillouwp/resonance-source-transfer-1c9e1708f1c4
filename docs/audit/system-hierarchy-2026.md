# System Hierarchy Audit — Resonance Protocol
**Document ID:** system-hierarchy-2026  
**Audit Date:** 2026-04-04  
**Task Reference:** Task #517 — System Re-Centering & Hierarchy Audit  
**Scope:** Execution Governor, Phase Controller, Phase Executor, IDM gate, route tier integrity, test strategy alignment

---

## 1. Executive Summary

This audit traces the full execution path of the Resonance Protocol runtime from session ingestion through phase execution, synthesis, and output finalization. It identifies the authoritative hierarchy of components, maps all phase families and route profiles, verifies IDM activation integrity, confirms route-tier phase-set completeness, and documents test coverage gaps.

**Overall finding:** The system hierarchy is coherent and the IDM four-criteria gate is correctly implemented. Two structural issues were identified and documented: (1) a discrepancy between IDM minimal route phase count documentation and the actual injected route, and (2) gaps in test coverage for non-IDM full-route and tier-truncation scenarios. No critical misalignments were detected in the execution path itself.

---

## 2. Component Hierarchy

### 2.1 Authority Pyramid (top → bottom)

```
┌─────────────────────────────────────────────────────────────┐
│                    EXECUTION GOVERNOR                        │
│  execution-governor.ts                                       │
│  • Sole routing authority (registered delegate pattern)      │
│  • Classifies input into GovernorTier: LOW / MEDIUM / HIGH  │
│  • Applies TIER_BUDGETS and CONTENT_TYPE_SKIP_MAP            │
│  • Calls Decision-Route-Authority before returning route     │
└───────────────────────────┬─────────────────────────────────┘
                            │ emits GovernorRouteSelection
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                  PHASE CONTROLLER                            │
│  phase-controller.ts (4 141 lines)                          │
│  • Orchestrates the full session lifecycle                   │
│  • Drives phase-executor per phase in route order           │
│  • Calls finalizeSession() for synthesis + decision pipeline │
│  • Enforces IDM route override at pre-execution             │
└───────────────────────────┬─────────────────────────────────┘
                            │ per-phase calls
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                   PHASE EXECUTOR                             │
│  phase-executor.ts                                           │
│  • Executes a single phase: model call + validator loop      │
│  • Repass / repair retry up to retryLimit per phase          │
│  • Writes phase_passed / phase_failed audit logs             │
└─────────────────────────────────────────────────────────────┘
```

### 2.2 Decision Path Sub-Components

```
Decision-Route-Authority (decision-route-authority.ts)
  classifyDecisionInput()          ← called by Governor pre-route
  enforceDecisionRoute()           ← strips forbidden families, adds core phases
  validateDecisionRouteAuthority() ← double-check after enforcement

Inevitability Evaluator (inevitability-evaluator.ts)
  evaluateDecisionInevitability()  ← LLM call (gpt-4.1-mini)
  applyDecisionExecutionOverride() ← replaces route with minimal IDM route

Inevitable Decision Mode (inevitable-decision-mode.ts)
  InevitableDecisionModeState      ← flag carried through session lifecycle

Decision State (decision-state.ts)
  extractDecisionStateFromSynthesis()
  enforcePostSynthesisContract()
  reconcileWithProgressiveState()

Decision Serializers (decision-serializers.ts)
  serializePublicDecisionOutput()
  buildValidatorFailsafeOutput()
  LOCKED_FAILURE_RESPONSE         ← terminal locked output string
```

---

## 3. Phase Family Registry

Phase families are loaded at startup from `protocol/generated/protocol.phases.json` via `loadPhaseRegistryFromProtocol()`. A static fallback exists in `decision-route-authority.ts` but is only invoked if the JSON file is unreadable (non-phaseFamily errors surface as thrown exceptions, not fallbacks).

### 3.1 Family Map (36 canonical phases)

| Phase ID | Family | Notes |
|---|---|---|
| phase_1 | decision | Core — required on every decision route |
| phase_2 | decision | Core |
| phase_3 | decision | Core |
| phase_4 | decision | |
| phase_5 | decision | Core |
| phase_6 | decision | Core |
| phase_7 | literal_observation | **IDM-forbidden** — skippable (no lyric/song signals) |
| phase_8 | content_object | **IDM-forbidden** — skippable (no platform/social signals) |
| phase_9 | decision | |
| phase_9b | decision | System phase |
| phase_10 | content_object | **IDM-forbidden** |
| phase_11 | content_object | **IDM-forbidden** |
| phase_12 | symbolic_interpretation | **IDM-forbidden** — skippable (no music signals) |
| phase_13 | media_analysis | **IDM-forbidden** |
| phase_14 | content_object | **IDM-forbidden** |
| phase_15 | content_object | **IDM-forbidden** |
| phase_15b | symbolic_interpretation | **IDM-forbidden** — System phase |
| phase_16 | symbolic_interpretation | **IDM-forbidden** |
| phase_17 | packaging | IDM-allowed |
| phase_18 | packaging | IDM-allowed |
| phase_19 | packaging | IDM-allowed — included in IDM minimal route |
| phase_20 | packaging | IDM-allowed |
| phase_21 | packaging | IDM-allowed |
| phase_22 | packaging | IDM-allowed |
| phase_23 | decision | **Core** — required on every decision route |
| phase_24 | decision | **Core** — required on every decision route |
| psych_1–10 | psychological | Only active when isPsychEligibleInput() is true |

**IDM-forbidden families:** `literal_observation`, `symbolic_interpretation`, `media_analysis`, `content_object`  
**IDM-allowed families:** `decision`, `packaging`

### 3.2 DECISION_CORE_PHASES

```typescript
["phase_1", "phase_2", "phase_3", "phase_5", "phase_6", "phase_23", "phase_24"]
```

These seven phases are unconditionally added/retained on any session classified as `isDecision = true` by `classifyDecisionInput()`.

---

## 4. Execution Path Trace

### 4.1 Session Initialization → Route Selection

```
1. Input received by server/routes.ts
2. Phase Controller: classifyDecisionInput(input) → DecisionClassification
3. Governor: preflightSufficiency(input) → PreflightResult
4. Governor: classifyInput(input) → ClassificationResult (tier: LOW|MEDIUM|HIGH)
   a. Hard overrides: HIGH_RISK_DOMAIN → force HIGH; SIMPLE_FACTUAL (≤12 words) → force LOW
   b. Deployment bias: LOW tier bumped to MEDIUM if composite within 0.05 of lowCeiling
5. Governor: governorDetectRoute() calls _legacyDetect() (phase-controller delegate)
6. If isDecision=true: enforceDecisionRoute() strips forbidden families, adds DECISION_CORE_PHASES
7. Governor: pre-skips optional phases with content_type_mismatch or psych_not_eligible
   a. REQUIRED phases (from phase-classification.ts) are exempt from all skip logic
8. GovernorRouteSelection returned → stored as session.phaseRoute
```

### 4.2 Pre-Execution IDM Gate

Before phase execution begins, Phase Controller evaluates IDM:

```
1. evaluateDecisionInevitability(input, classification) → InevitabilityEvaluation
   a. If !isDecisionRequest → immediately returns decisionInevitable=false
   b. Calls gpt-4.1-mini with INEVITABILITY_EVAL_PROMPT
   c. On LLM failure → returns decisionInevitable=false (fail-safe default)
2. IDM active only if ALL five conditions true:
   - criteria.dominantConstraintIdentifiable = true
   - criteria.nonRecoverableDownside = true
   - criteria.timeSensitive = true
   - criteria.noCompetingFactorOutranks = true
   - criteria.isDecisionRequest = true
3. If IDM active: applyDecisionExecutionOverride() replaces phaseRoute with DECISION_OVERRIDE_MINIMAL_ROUTE
4. IDM route validated: max 6 phases (DECISION_OVERRIDE_MAX_PHASES), all families must be in DECISION_OVERRIDE_ALLOWED_FAMILIES
5. If injected route violates family or max-phase constraints → override aborted, original route retained
```

### 4.3 Phase Execution Loop

```
For each phaseId in session.phaseRoute:
  1. Governor.shouldSkipPhase() consulted (runtime gate — REQUIRED phases exempt)
  2. Phase executor invoked with phase definition loaded from protocol.phases.json
  3. LLM call → output collected
  4. Validators applied per phase.validators array
  5. If validation fails:
     a. Repass up to phase.retryLimit (strategy: repair_only | rehydrate_then_repair)
     b. Hardlock triggers checked — may abort phase with terminal failure
  6. phase_passed or phase_failed written to audit log
  7. Decision-family phases: decisionState updated progressively (if isDecisionSession)
  8. Psych phases: only executed if isPsychEligibleInput() remains true at runtime
```

### 4.4 Finalization Pipeline

```
finalizeSession():
  1. Final Answer Synthesizer called (final-answer-synthesizer.ts)
     a. Tier-specific synthesis budget applied: LOW=single_shot, MEDIUM=bounded_retry(3), HIGH=full_ladder(5)
  2. Claim classification via evidence-grounding (post-synthesis)
  3. If !isDecisionSession → skips decision state pipeline entirely
  4. If isDecisionSession:
     a. extractDecisionStateFromSynthesis()
     b. reconcileWithProgressiveState() (if progressive state exists)
     c. enforcePostSynthesisContract()
     d. serializePublicDecisionOutput()
     e. runAllDecisionValidators() (up to 2 constraint recomputation loops)
     f. If validators exhausted → completed_with_errors, graceful fallback output
  5. Evidence Alignment Gate (decision sessions only)
  6. Value-per-run score computed
  7. Route trace timing logged to audit
```

---

## 5. Governor Tier Specifications

| Parameter | LOW | MEDIUM | HIGH |
|---|---|---|---|
| Composite score range | ≤ 0.25 | 0.25–0.55 | ≥ 0.55 |
| maxCalls (budget) | 8 | 18 | 36 |
| maxTimeMs | 120 000 | 300 000 | 600 000 |
| Synthesis policy | single_shot | bounded_retry | full_ladder |
| Synthesis maxAttempts | 1 | 3 | 5 |
| Synthesis uncertaintyFallback | true | false | false |
| Legacy tier mapping | express | standard | deep |

**Classifier weights (defaults, env-overridable):**
- w1 input length: 0.15
- w2 constraint count: 0.20
- w3 entity count: 0.15
- w4 ambiguity score: 0.25
- w5 domain flag: 0.25

**Runtime sufficiency escalation** (first 4 phases only):
- LOW tier + sufficiency score ≤ 2 → escalate to MEDIUM
- MEDIUM tier + sufficiency score ≤ 3 → escalate to HIGH

---

## 6. IDM Gate — Four-Criteria Verification

### 6.1 Gate Definition (inevitability-evaluator.ts lines 243–248)

```typescript
const allCriteriaMet =
  criteria.dominantConstraintIdentifiable &&
  criteria.nonRecoverableDownside &&
  criteria.timeSensitive &&
  criteria.noCompetingFactorOutranks &&
  criteria.isDecisionRequest;
```

**Finding: Correctly implemented.** IDM activates only when all five flags are `true`. The `isDecisionRequest` flag is set to `true` inside the evaluator (not from the upstream classification), but the first guard at line 180 already returns `decisionInevitable=false` immediately if `!isDecisionRequest`, making it logically equivalent to a five-criteria AND gate.

### 6.2 IDM Fail-Safe

On any LLM call failure inside `evaluateDecisionInevitability()`, the function returns:
```
{ decisionInevitable: false, ... criteria: all false except isDecisionRequest: true }
```
This is the correct fail-safe direction: IDM never activates from uncertainty.

### 6.3 IDM Route Constraints

| Constant | Value | Source |
|---|---|---|
| `DECISION_OVERRIDE_MINIMAL_ROUTE` | `["phase_1","phase_2","phase_3","phase_23","phase_24","phase_19"]` | inevitability-evaluator.ts:37–41 |
| `DECISION_OVERRIDE_MAX_PHASES` | `6` | inevitability-evaluator.ts:35 |
| `DECISION_OVERRIDE_ROUTE_PROFILE` | `"decision_override"` | inevitability-evaluator.ts:33 |

**Note on route length:** `DECISION_OVERRIDE_MINIMAL_ROUTE` contains exactly 6 phases, which equals `DECISION_OVERRIDE_MAX_PHASES`. This is correct — the minimal route occupies the full budget. Any attempt to add a phase to this route would cause `applyDecisionExecutionOverride()` to abort (length > 6), and the override would not apply.

### 6.4 IDM Phase Family Compliance

All six phases in the IDM minimal route:
- `phase_1` → `decision` ✓
- `phase_2` → `decision` ✓
- `phase_3` → `decision` ✓
- `phase_23` → `decision` ✓
- `phase_24` → `decision` ✓
- `phase_19` → `packaging` ✓

All families are in `DECISION_OVERRIDE_ALLOWED_FAMILIES`. **Compliant.**

### 6.5 Post-Execution Forbidden-Family Enforcement

`finalizeSession()` checks the set of executed phase families against `DECISION_OVERRIDE_ALLOWED_FAMILIES` when `routeProfile === "decision_override"`. Any breach fails the session. This is the second enforcement layer after the pre-execution override.

---

## 7. Route Tier Phase-Set Integrity

### 7.1 Skip Logic Rules

The governor applies two skip mechanisms. Both are **blocked** for REQUIRED phases (gated by `isRequiredPhase()` in `phase-classification.ts`):

| Skip Mechanism | Applies To | Condition |
|---|---|---|
| `content_type_mismatch` | phase_7, phase_8, phase_12 | Input lacks relevant signal patterns |
| `psych_not_eligible` | psych_1 through psych_10 | `isPsychEligibleInput(input)` returns false |

Decision sessions (`isDecision=true`) are exempt from the pre-skip loop entirely — `shouldSkipPhase()` is only called for non-decision sessions.

### 7.2 Budget Enforcement at Route Detection

If the constructed phase route exceeds `TIER_BUDGETS[tier].maxCalls`, the governor logs a warning but **does not trim phases**. The implementation comment states: "all phases retained (no budget trimming)". This is intentional: the budget is a planning signal, not a hard execution cap at the route selection stage. The `maxCalls` cap is enforced by the Phase Controller's execution loop if a hard-stop condition is triggered.

**Finding:** Route tiers do not silently truncate phase sets. All phases reaching the execution loop are executed unless a REQUIRED-exempt skip condition is met at runtime.

### 7.3 Non-Decision Session Phase Execution

For non-decision sessions, decision-state extraction, validators, and constraint recomputation are entirely skipped (Phase Controller line ~1054):
```typescript
if (!synthIsDecisionSession) {
  // skips decision pipeline
  clearSessionTransitionLogs(sessionId);
}
```
This is correct — non-decision sessions have no `publicDecisionOutput` and no `LOCKED_FAILURE_RESPONSE` path.

---

## 8. Misalignment Findings

### 8.1 FINDING-001: IDM Minimal Route Phase Count = Max Phase Budget (Acceptable)

**Observed:** `DECISION_OVERRIDE_MINIMAL_ROUTE` has 6 elements. `DECISION_OVERRIDE_MAX_PHASES` = 6.  
**Impact:** The minimal route fully saturates the max budget. Any future addition of a phase to `DECISION_OVERRIDE_MINIMAL_ROUTE` will cause `applyDecisionExecutionOverride()` to abort with `overrideFailureReason: "Injected route has N phases — exceeds max 6"`.  
**Resolution:** Document the intentional tight coupling. If `DECISION_OVERRIDE_MINIMAL_ROUTE` is ever extended, `DECISION_OVERRIDE_MAX_PHASES` must be incremented in lockstep.  
**Status:** No code change required. Documented.

### 8.2 FINDING-002: `DECISION_CORE_PHASES` Does Not Include phase_4 or phase_9

**Observed:** `DECISION_CORE_PHASES = ["phase_1","phase_2","phase_3","phase_5","phase_6","phase_23","phase_24"]`. Both phase_4 (family: `decision`) and phase_9 (family: `decision`) are excluded.  
**Impact:** A decision session route that does not already contain phase_4 or phase_9 will not have them added by `enforceDecisionRoute()`. They are not guaranteed on decision routes.  
**Resolution:** This is intentional — `DECISION_CORE_PHASES` defines the minimum required set, not all eligible decision-family phases. Phase_4 and phase_9 appear in routes assembled by `_legacyDetect()` where appropriate. No misalignment.  
**Status:** Verified intentional. Documented.

### 8.3 FINDING-003: Static Fallback Mismatch on phase_9b

**Observed:** In `STATIC_PHASE_FAMILY_FALLBACK`, `phase_9b` is mapped to family `"decision"`. In `protocol.phases.json`, phase_9b has `phaseFamily: "decision"`. These match. However, `phase_15b` is mapped to `"symbolic_interpretation"` in the static fallback, and `"symbolic_interpretation"` in the JSON. These also match.  
**Status:** No mismatch. Static fallback is consistent with JSON registry.

### 8.4 FINDING-004: `applyDecisionRouteAuthority()` vs `enforceDecisionRoute()` Dual Invocation

**Observed:** `governorDetectRoute()` calls `enforceDecisionRoute()` directly (line ~604), while `applyDecisionRouteAuthorityToSession()` (called separately in Phase Controller) calls `applyDecisionRouteAuthority()` which also calls `enforceDecisionRoute()`. If both are called for the same session, enforcement runs twice.  
**Impact:** Double enforcement is idempotent — running `enforceDecisionRoute()` on an already-compliant route produces no changes. The validation check inside both paths catches any residual errors.  
**Status:** Idempotent duplicate — not a functional bug. Acceptable.

---

## 9. Test Strategy Alignment

### 9.1 Verified Test Coverage

| File | What it covers |
|---|---|
| `tests/rc-486-regression.test.ts` | IDM four-criteria gate, inevitability evaluator behavior, decision classification signals |
| `tests/route-governance.test.ts` | Governor tier thresholds, skip logic, budget enforcement, decision route authority |
| `tests/goal-validation.test.ts` | Goal classification, input classification upstream of routing |
| `tests/decision-serializers-cleanliness.test.ts` | Decision output cleanliness, LOCKED_FAILURE_RESPONSE, serializer format |
| `tests/public-serializers.test.ts` | Public decision output field validation |
| `tests/serializer.test.ts` | Serializer round-trips |
| `tests/e2e/protocol.spec.ts` | End-to-end decision session flow |

### 9.2 Test Gaps Identified

**GAP-001: No test for non-IDM full-route execution integrity**  
No test verifies that a non-IDM, non-decision session executes all phases in its route without silent truncation. A regression in the governor's budget enforcement or the Phase Controller's loop could silently drop phases with no failing test.  
**Recommendation:** Add an integration test that sends a standard (non-decision) input, verifies the session `phaseRoute` length matches the governor's output, and confirms `phase_passed` audit log entries for every route phase.

**GAP-002: No test for tier escalation triggering additional phases**  
The runtime sufficiency escalation (LOW → MEDIUM, MEDIUM → HIGH) is exercised in unit tests but no E2E test verifies that an escalated tier actually runs the expanded phase set.  
**Recommendation:** Add a test that mocks a LOW-tier assignment, triggers a sufficiency score ≤ 2 during execution, and verifies the session transitions to MEDIUM with the expanded phase budget.

**GAP-003: No test for IDM override abort path**  
`applyDecisionExecutionOverride()` has an abort path when the injected route contains a forbidden-family phase or exceeds `DECISION_OVERRIDE_MAX_PHASES`. Neither path has a direct test.  
**Recommendation:** Add unit tests for both abort conditions in the override function.

**GAP-004: No test for psych phase gating at runtime**  
The `psych_not_eligible` skip is exercised in governor unit tests but no test verifies that psych phases are correctly absent from the audit log when `isPsychEligibleInput()` returns false during actual execution.

---

## 10. Feature Hierarchy Map

```
Resonance Protocol Runtime
│
├── Input Classification Layer
│   ├── classifyDecisionInput()          → isDecision, confidence, signals
│   ├── classifyInput()                  → GovernorTier (LOW/MEDIUM/HIGH)
│   └── preflightSufficiency()           → PreflightResult (pass, estimatedComplexity)
│
├── Route Assembly Layer
│   ├── governorDetectRoute()            → GovernorRouteSelection (sole authority)
│   │   ├── _legacyDetect() (delegate)  → base phase list
│   │   ├── enforceDecisionRoute()       → strips forbidden families
│   │   └── shouldSkipPhase() (pre)      → content_type/psych skips
│   └── IDM Gate (pre-execution)
│       ├── evaluateDecisionInevitability() → 4-criteria LLM evaluation
│       └── applyDecisionExecutionOverride() → minimal route injection
│
├── Execution Layer
│   ├── Phase Controller               → session lifecycle orchestrator
│   │   ├── Phase Executor (per phase) → model call + validator loop
│   │   └── shouldSkipPhase() (runtime) → REQUIRED-exempt skip gate
│   └── Sufficiency Gate               → runtime escalation (first 4 phases)
│
├── Synthesis Layer
│   ├── Final Answer Synthesizer       → tier-budget synthesis
│   ├── Evidence Grounding             → claim classification
│   └── Evidence Alignment Gate        → decision-output repair
│
└── Decision Pipeline (decision sessions only)
    ├── extractDecisionStateFromSynthesis()
    ├── enforcePostSynthesisContract()
    ├── serializePublicDecisionOutput()
    ├── runAllDecisionValidators()      → up to 2 constraint recompute loops
    └── validateCompletionTruth()      → provenance + format + factual checks
```

---

## 11. Conclusion

The Resonance Protocol runtime hierarchy is correctly structured with a single authoritative routing component (Execution Governor) that delegates phase detection to a registered legacy delegate and enforces decision-route constraints before returning a final phase list. The IDM four-criteria inevitability gate is correctly implemented: all five conditions (four structural criteria + `isDecisionRequest`) must be simultaneously true, and failure of any criterion or failure of the LLM call defaults to IDM inactive.

Route tier execution integrity is maintained: phase sets are not silently truncated, REQUIRED phases are exempt from all skip logic, and decision sessions bypass the skip loop entirely. The post-execution forbidden-family enforcement provides a second safety layer for decision_override sessions.

Four test gaps were identified (GAP-001 through GAP-004), none of which represent current production bugs but all of which create blind spots for future regressions. Addressing these gaps is recommended before the next routing refactor.

No code changes were required during this audit. All identified findings are either intentional design decisions or idempotent duplications with no functional impact.

---

*Audit produced by Task #517 — System Re-Centering & Hierarchy Audit. Resonance Protocol.*
