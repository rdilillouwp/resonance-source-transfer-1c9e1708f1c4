# Admin Mode Routing Analysis Report
**Date:** March 27, 2026
**System:** RESONANCE Protocol v1.1

---

## Question

Does admin mode force deep execution and bypass express routing?

## Answer: Yes — completely.

Admin test-run mode hardcodes full execution across all 36 phases and entirely bypasses the routing/classification system that governs normal user sessions.

---

## 1. Does admin mode override route selection to always use the full analysis/deep path?

**Yes.**

The admin test-run endpoint (`POST /api/admin/test-run`) creates sessions with a hardcoded phase list:

```
File: server/routes.ts, line 4548-4556

const session = await storage.createSession({
  protocolId: protocol.id,
  provider,
  phaseRoute: ALL_PHASE_IDS,      // ← hardcoded to ALL 36 phases
  routeProfile: "test_mode",      // ← fixed label, no classification
  executionMode: "admin",         // ← admin flag
  accountId: testAuthAccount?.id ?? null,
});
```

`ALL_PHASE_IDS` includes all 26 `phase_*` IDs and all 10 `psych_*` IDs (36 total). The routing function `detectPhaseRoute()` is never called.

---

## 2. Does admin mode disable early exit conditions?

**Yes.**

`runTestMode()` in `server/lib/runtime/test-mode-executor.ts` (lines 7-46) takes every phase from the protocol definition and executes all of them via `Promise.allSettled`. There is no short-circuit, no early exit, no complexity gate.

```
File: server/lib/runtime/test-mode-executor.ts, line 34

const results = await Promise.allSettled(phaseContexts.map(ctx => executePhase(ctx)));
```

Every phase runs to completion (or timeout). The only exit condition is individual phase failure, which is recorded but does not stop other phases.

---

## 3. Does admin mode force all modules/phases to run regardless of prompt complexity?

**Yes.**

A simple factual question ("What is the capital of France?") and a deeply ambiguous decision prompt both receive identical treatment in admin mode: all 36 phases, full psych pipeline, full closing sequence.

In contrast, a user session for a simple factual question would receive the **express route** (2 phases: phase_1 + phase_24).

---

## 4. Does admin mode prevent use of express or shallow routes?

**Yes.**

Express routing logic exists exclusively inside `detectPhaseRoute()` (line 1097). This function is called for user sessions (line 7660) but is never called in the admin test-run path. The express route (`phase_1` + `phase_24`) is therefore impossible in admin mode.

---

## 5. Flags Involved

| Flag | Location | Value | Purpose |
|------|----------|-------|---------|
| `phaseRoute` | routes.ts:4551 | `ALL_PHASE_IDS` (36 phases) | Forces all phases |
| `routeProfile` | routes.ts:4552 | `"test_mode"` | Fixed label, skips classification |
| `executionMode` | routes.ts:4554 | `"admin"` | Marks session as admin-initiated |
| `isAdminRun` | test-mode-executor.ts:31 | `true` | Passed to each phase execution context |

There is no `forceDeep`, `adminOverride`, `fullExecution`, or `bypassRouting` flag. The bypass is structural — admin mode simply never calls the routing function.

---

## 6. Code Path Summary

### Admin Test Run Path
```
POST /api/admin/test-run
  → routes.ts:4501
  → session created with phaseRoute = ALL_PHASE_IDS (line 4551)
  → detectPhaseRoute() is NEVER called
  → runTestMode() executes all 36 phases in parallel (test-mode-executor.ts:34)
  → Promise.allSettled — no early exit
  → synthesis runs after all phases complete
```

### Normal User Session Path
```
POST /api/sessions (user-facing)
  → detectPhaseRoute(input, contentType, analysisType) called (line 7660)
  → classifyComplexity() determines tier: express / standard / deep
  → runDepthCalibration() may override express → standard
  → Phase list computed based on complexity + content signals
  → Result: 2 phases (express) to 36 phases (full)
```

---

## 7. User Route Options (what admin mode skips)

| Route | Phases | When Used |
|-------|--------|-----------|
| Express | 2 | Simple factual, low-complexity prompts |
| Standard | ~12-18 | Moderate complexity, no psych signals |
| Deep | 20+ | High complexity or psych-eligible content |
| Full | 36 | Explicit full-protocol selection |
| Psych | 10 psych + closers | Music-psych or psych-eligible type |

Admin mode always runs Full (36), regardless of input.

---

## Conclusion

Admin mode is the reason test runs are always 34-module executions (36 phases, with M19 and M20 as near-instant pass-throughs). The bypass is by design — no flag toggles it, no configuration changes it. The routing system is simply not invoked in the admin code path.
