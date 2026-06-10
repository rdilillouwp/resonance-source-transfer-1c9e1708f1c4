---
name: Routing observability — all govAdapt call sites
description: All 4 governorAdaptRoute call sites are instrumented; mergeRoutingDecisionTrace is the write primitive; traceComplete written at finalization for all paths
---

# Routing Observability — govAdapt Call Sites

## Rule
All four `governorAdaptRoute` call sites in `routes.ts` now emit a `mergeRoutingDecisionTrace` write when `midRunEscalation?.fired` is true. The write includes `midRunEscalationApplied: true`, `escalationReason`, and `finalRoute` (the escalated tier label computed from `midRunEscalation.escalatedRouteLabel`).

**Why:** The initial implementation only covered the sequential path. The IIFE paths (parallel-dispatch, main-run, comparison-run) were missed, causing incomplete traces for sessions that escalate mid-run via concurrent execution.

## Call sites (all in routes.ts)
1. Sequential path — inside the phase loop govAdapt block
2. IIFE parallel-dispatch path — `_govAdapt` inside inner parallel callback
3. IIFE main-run path — `govAdapt` inside the IIFE session loop
4. IIFE comparison-run path — `govAdapt` inside the comparison session loop

## What IS covered for all terminal paths
- `traceComplete: true` + `timestamp` written in `persistTerminalOutcome.ts` via `mergeRoutingDecisionTrace` — this is the single chokepoint for both sequential and IIFE finalization.
- Initial `routingDecisionTrace` written after session creation for all paths.

## Key design
- `mergeRoutingDecisionTrace` uses pure SQL JSONB merge (no read-modify-write); safe to call fire-and-forget.
- `midRunEscalation.escalatedRouteLabel` maps governor tier to canonical route label: LOW→express, MEDIUM→standard, HIGH→deep.
- A trace write failure NEVER affects session execution (`.catch(warn)` pattern throughout).
