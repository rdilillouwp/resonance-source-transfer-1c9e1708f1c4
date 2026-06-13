---
name: Exhaustive audit security fixes
description: Critical/high/medium bugs fixed in the June 2026 exhaustive codebase audit. Documents what was fixed and what patterns to watch for.
---

# Exhaustive Audit Security Fixes (June 2026)

## Context
After the 785-file audit report was lost (gitignored .local/downloads not merged),
6 parallel re-audit subagents covered all 397 server+shared files and identified
the remaining unfixed bugs. All critical and high findings were fixed inline.

## Critical Patterns Fixed

### SQL injection via sql.raw (publication-invariant-check.ts)
**Rule:** Never use sql.raw() with string interpolation. Always use sql template literals
with parameterized values: `sql\`WHERE col = ${value}\`` or `sql.join(arr.map(x => sql\`${x}\`), sql\`, \`)`.
**Why:** sql.raw() bypasses Drizzle's parameterization entirely.

### Fail-open gates (adversarial-challenge, evidence-alignment-gate, output-integrity-gate)
**Rule:** Any safety or quality gate that catches an error must default to the RESTRICTIVE
outcome, not the permissive one. "repairable" on error → "invalid_alignment". "passed:true"
on not_reached → "passed:false". survivesChallenge !== false → === true.
**Why:** Fail-open gates can be triggered by LLM timeouts or parse errors, producing
false passes on every concurrent request.

### Unbounded in-memory caches (ip-lookup, research-data-service)
**Rule:** Every module-level Map used as a cache MUST have a maximum size cap and/or
TTL eviction. Add a cachePut() helper that evicts before inserting.
**Why:** Long-running process + unique cache keys = OOM. Maps never shrink themselves.

## High Patterns Fixed

### Budget enforcement only logs, doesn't enforce (execution-governor.ts)
Fixed: now trims effectiveAdaptation.added when projectedPhaseCount > budget.maxCalls.

### Float comparison for currency (paypal-service.ts)
Fixed: Math.round(parseFloat(x) * 100) !== Math.round(parseFloat(y) * 100).

### Audit log + status update not atomic (hardlock-manager.ts)
Fixed: audit log failure now returns an error and aborts the status update.

### Evidence gate error proceeds as certified (four-layer-contract.ts)
Fixed: catch block now sets certificationBlocked:true when _wouldCertify.

### setTimeout not cleared in Promise.race (final-output-quality-gate.ts)
Fixed: raceTimeout now uses p.finally(() => clearTimeout(timerId)).

## Medium Patterns Fixed

### RegExp global flag shared lastIndex (ades-containment.ts)
Fixed: create fresh `new RegExp(pattern.source, pattern.flags.replace("g",""))` per call.

### Silent exception swallowing (mutation-tracer.ts)
Fixed: catch now console.error()s instead of silently swallowing.

### ECPE sections slice cap bypasses later content (ecpe/pipeline-hook.ts)
Fixed: removed sections.slice(0, 10) — all sections now audited.

### LLM-generated content stored without sanitization (routes.ts)
Fixed: strip HTML tags + length cap applied to landing page greeting/description/prompts.

## Still-Open (by design or scope)
- rewards.ts TOCTOU: existing onConflictDoNothing + SQL expression atomic updates provide
  adequate idempotency semantics. Full transaction wrapping requires refactoring grantReward
  to accept a tx parameter — deferred.
- live-input-analyzer.ts: Promise.race with unmanaged setTimeout is acceptable since
  the timeout resolves to "timeout" and is handled by the caller within the same function.
- session-state-transitions.ts optional expectedStatus: architectural concern, not an
  active exploit path given other terminal-state guards.
