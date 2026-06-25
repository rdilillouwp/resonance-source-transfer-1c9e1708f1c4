---
name: resonance-014-feature-flags
description: Load when adding, modifying, or removing runtime feature flags or benchmark kill switches.
---

# RESONANCE Feature Flags

## Purpose
Governs all changes to the feature flag system: adding runtime flags, benchmark kill switches, and deployment toggles.

## When To Invoke
- Adding a new runtime feature flag
- Adding a benchmark kill switch
- Removing a flag after feature stabilization
- Changing flag defaults

## When Not To Invoke
- For pure logic changes with no feature flag involvement

## Required Reading Before Action
- `.agents/memory/feature-flags-object-vs-benchkillswitches.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `server/lib/runtime/feature-flags.ts` — sole source for all flags

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `server/lib/runtime/feature-flags.ts` |
| SAFE TO MODIFY | Flag getter implementations |
| READ ONLY | Code that reads flags (it is the flag file that is owned, not the callers) |
| REQUIRES HUMAN APPROVAL | Changing a flag's default from ON to OFF (may disable a security feature); removing a flag that guards security behavior |

## Core Invariants
1. `featureFlags` and `benchKillSwitches` are TWO separate exported objects
2. New runtime flags MUST go in `featureFlags` — never in `benchKillSwitches`
3. `benchKillSwitches` is strictly for benchmark harness kill switches only
4. TypeScript only catches wrong-object mistakes at call sites — run `tsc --noEmit` after adding
5. Feature flags must not permanently substitute for completing a fix
6. Every flag must have: name, documented default state, documented removal condition, follow-up removal note

## Downstream Consumers
- **All runtime code that reads `featureFlags.X`** — flag change affects every caller simultaneously
- **Benchmark harness** — reads `benchKillSwitches` to disable features during benchmark runs
- **Adversarial firewall** — `adversarialFirewallEnabled` flag (currently ON by default)
- **Feature test environments** — toggle flags to test feature-gated behavior
- **Monitoring** — flag state should be observable in health check responses

## Required Search Procedure
```bash
# Confirm flag is in correct object
grep -n "export const featureFlags\|export const benchKillSwitches" server/lib/runtime/feature-flags.ts

# Find all callers of the new flag
grep -rn "featureFlags\.<newFlagName>\|benchKillSwitches\.<newFlagName>" server/ | head -10

# After adding: confirm tsc has no type errors at call sites
npx tsc --noEmit 2>&1 | grep "featureFlags\|benchKillSwitches" | head -10
```

## Implementation Rules
- Add runtime flags to `featureFlags` object only
- Add benchmark flags to `benchKillSwitches` object only
- Run `npx tsc --noEmit` immediately after adding
- Use getter pattern: `get flagName() { return process.env.FLAG_NAME === 'true'; }`
- Document default state, removal condition, and removal task for every flag

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0 (wrong object produces type error at call sites)
Level 2 — OWNED UNIT TESTS: Flag unit test → confirms default behavior; confirms env var toggle
Level 3 — INTEGRATION TESTS: N/A
Level 4 — REGRESSION TESTS: Test flag default is correct in test environment
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: Note if new benchmark kill switch added (affects benchmark behavior)
Level 7 — DOCUMENTATION: Document flag name, default, removal condition in completion report
Level 8 — COMPLETION REPORT: State which object flag was added to and why
```

## Common Wrong Fixes

❌ **Adding a runtime flag to `benchKillSwitches`**
TypeScript only catches this at call sites. If no call site uses the flag yet, the error is silent. The runtime behavior of a benchmark-only object is different from a runtime feature flags object.

❌ **Using a flag to permanently disable a required behavior**
A flag that says `skipAdversarialFirewall: true` and stays true forever is not a feature flag — it's undoing a design decision. Flags must have removal conditions.

❌ **Changing `adversarialFirewallEnabled` default from ON to OFF**
This flag guards security behavior. Changing it requires human approval. The default is ON for a reason (prompt injection gap).

❌ **Not documenting the removal condition**
A flag without a removal condition accumulates in `feature-flags.ts` indefinitely. Every flag must have a documented condition under which it can be safely removed.

## Forbidden Shortcuts
- Do not add flag to wrong object
- Do not use flags as permanent substitutes for completing a fix

## Completion Checklist
- [ ] Flag added to correct object (`featureFlags` for runtime, `benchKillSwitches` for bench-only)
- [ ] `npx tsc --noEmit` exits 0
- [ ] Default state documented
- [ ] Removal condition documented

## Completion Report Requirements
Document flag name, default state, removal condition, and which object it was added to.
