---
name: resonance-002-runtime-philosophy
description: Load when making decisions about runtime behavior, phase logic, or synthesis strategy to ensure changes align with RESONANCE's governing philosophy.
---

# RESONANCE Runtime Philosophy

## Purpose
Communicates the core philosophical constraints that govern all runtime behavior decisions.

## When To Invoke
- When designing new runtime behavior
- When evaluating whether a proposed optimization is architecturally sound
- When deciding where responsibility belongs (synthesis vs. finalization vs. quality gate)
- When evaluating whether to add an LLM call to any code path

## When Not To Invoke
- For purely data-layer changes with no runtime logic impact
- For UI-only changes

## Required Reading Before Action
- `resonance-engineering-os/02_CANONICAL_SYSTEM_MANIFEST.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `server/lib/runtime/feature-flags.ts` — runtime behavior switches
- `server/lib/runtime/adaptive-intelligence-guards.ts`
- `server/lib/runtime/finalization-gate.ts` — publication state computation

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `server/lib/runtime/feature-flags.ts` (when adding runtime flags) |
| SAFE TO MODIFY | Feature flags file for adding new flags only |
| READ ONLY | `server/lib/runtime/adaptive-intelligence-guards.ts`, `server/lib/runtime/finalization-gate.ts`, provider files |
| REQUIRES HUMAN APPROVAL | Any change to phase budget overrides, Anthropic failover policy, adversarial firewall default behavior |

## Core Invariants
1. RESONANCE governs; it does not generate primary analysis
2. Synthesis produces candidates; finalization gate is the publication authority
3. LLMs must not be invoked from sweeper, retry, migration, backfill, or background maintenance paths without explicit task authorization
4. Provider failover to Anthropic is emergency/BYOK-only — transient OpenAI errors do not trigger it
5. No feature flag may permanently replace completing a fix
6. Recovery paths do not bypass the quality gate or sharpening layer
7. Phase budget is a hard ceiling enforced by the execution governor — not advisory

## Downstream Consumers
- **All synthesis code** — runtime philosophy governs what synthesis may and may not do
- **Finalization gate** — philosophy governs what finalization may and may not do
- **Feature flags** — philosophy governs which object each flag belongs to
- **Anthropic integration** — philosophy governs when failover is triggered
- **Background jobs** — philosophy forbids LLM calls in maintenance paths
- **Recovery paths** — philosophy forbids bypassing quality gate in recovery

## Required Search Procedure
```bash
# Confirm no LLM in background paths
grep -rn "openai\|anthropic\|gemini\|callProvider" server/lib/background/ 2>/dev/null | head -10

# Confirm Anthropic failover choke-points are not broadened
grep -rn "anthropic\|failover\|BYOK" server/lib/runtime/providers/anthropic.ts | head -20

# Confirm feature flags in correct object
grep -n "export const featureFlags\|export const benchKillSwitches" server/lib/runtime/feature-flags.ts
```

## Implementation Rules
- Never add LLM calls to background maintenance, sweeper, or retry paths
- Never use a feature flag as a permanent substitute for completing a fix
- Never let recovery paths emit output that bypasses the sharpening layer
- Failover to Anthropic only when: credits exhausted OR user is BYOK-Anthropic
- Phase budget must be enforced by execution governor — no soft bypasses

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: npx vitest run --config vitest.unit.config.ts → all pass
Level 3 — INTEGRATION TESTS: N/A unless background jobs modified
Level 4 — REGRESSION TESTS: New test for any new LLM call path added
Level 5 — GOLDEN CASES: N/A unless synthesis behavior changed
Level 6 — BENCHMARKS AFFECTED: Note if failover policy changed
Level 7 — DOCUMENTATION: Update feature-flags skill if new flag added
Level 8 — COMPLETION REPORT: Document any new LLM paths and authorization
```

## Required Documentation Updates
- If a new LLM call path is added, document the path and its authorization in the completion report
- If failover conditions change, update `anthropic-failover-policy.md` memory file

## Common Wrong Fixes

❌ **Adding Anthropic as fallback for transient OpenAI timeouts**
Anthropic is expensive and reserved for emergencies (credits exhausted) or BYOK sessions. Using it for transient errors burns quota and masks the real problem.

❌ **Adding LLM calls to background maintenance/cron paths**
Background paths are not authorized for LLM calls. They run unsupervised and their cost is invisible to the session budget.

❌ **Using a feature flag to skip quality gate enforcement**
A flag that permanently disables a quality requirement is not a feature — it is undoing a design decision. Fix the underlying issue instead.

❌ **Soft-bypassing the phase budget**
"Adding 2 more calls when needed" without governor enforcement is a budget violation. The governor enforces hard limits; respect them.

❌ **Recovery path that skips sharpening**
Recovery produces content just like synthesis — it must go through the same quality enforcement pipeline.

## Forbidden Shortcuts
- Do not add `process.env.SKIP_QUALITY_GATE` style overrides
- Do not invoke LLMs from cron/background tasks without explicit task authorization

## Completion Checklist
- [ ] No new LLM calls in forbidden paths
- [ ] Failover logic restricted to emergency/BYOK
- [ ] Feature flags in `featureFlags` object, not `benchKillSwitches`
- [ ] Phase budget enforced, not soft-bypassed
- [ ] Recovery paths go through sharpening stack

## Completion Report Requirements
Document any new LLM invocation paths, their authorization, and their fallback behavior.
