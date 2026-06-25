---
name: resonance-038-runtime-invariants
description: Load when verifying or enforcing runtime invariants, or when a change might violate a system-level runtime guarantee.
---

# RESONANCE Runtime Invariants

## Purpose
Documents and governs all runtime invariants that must hold at all times.

## When To Invoke
- Before any change that touches publication state computation
- Before any change that touches finalization or terminal outcome
- When verifying a change does not break a runtime guarantee

## When Not To Invoke
- For pure UI changes with no runtime impact

## Required Reading Before Action
- `resonance-engineering-os/02_CANONICAL_SYSTEM_MANIFEST.md` — Non-Negotiable Invariants
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md` — Step 1: Understand the Invariant

## Relevant Files To Inspect
- `server/lib/runtime/finalization-gate.ts` — finalization gate (flat file at runtime root)
- `server/lib/runtime/finalization-rescue.ts` — finalization rescue paths (flat file at runtime root)
- `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts`
- `shared/coherence-contract.ts` — coherence invariant
- `shared/governance-contract.ts` — run state consistency

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | None — invariant review produces analysis, not code |
| SAFE TO MODIFY | None during invariant review |
| READ ONLY | All invariant-enforcing files |
| REQUIRES HUMAN APPROVAL | Any change to an invariant itself (not just code that enforces it); any relaxation of a fail-closed requirement |

## Core Runtime Invariants (Never Violate)
1. No `certified` when trust extraction fails
2. No null `publication_state` on terminal sessions
3. `publication_state` is immutable once written (`tryClaimFinalization` is atomic)
4. Public output never contains internal protocol markers
5. Admin-only data never reaches non-admin endpoints
6. All user inputs are untrusted
7. All model strings come from `model-defaults.ts`
8. New terminal states require 20+ update sites
9. Adversarial firewall must run at synthesis and finalization boundaries
10. Fail-open gates are forbidden — error → restrictive outcome
11. ECPE exceptions must surface to adaptiveIntelligence
12. Phase must not be marked passed with null output

## Downstream Consumers
- **All subsystems** — invariants are the contracts that all runtime code must respect
- **Finalization gate** — enforces invariants 1–3
- **ECPE pipeline** — enforces invariant 11
- **Phase engine** — enforces invariant 12
- **Publication state computation** — enforces invariant 2
- **Publication state immutability** — enforces invariant 3
- **Trust extraction** — when fails, enforces invariant 1

## Required Search Procedure
```bash
# Confirm publication state immutability
grep -n "tryClaimFinalization\|finalization_claimed" server/lib/runtime/finalization-gate.ts | head -10

# Confirm no null terminal sessions (post-deploy check)
npx tsx scripts/post-deploy-null-terminal-audit.ts

# Confirm adversarial firewall is active at both boundaries
grep -rn "adversarialFirewallEnabled\|detectAdversarialContent" server/lib/runtime/ | head -15

# Confirm ECPE exception surfaces
grep -rn "ecpePipelineError\|ecpe_pipeline_exception" server/lib/runtime/ | head -10
```

## Implementation Rules
- Any change touching invariants 1–4 requires explicit task authorization
- Invariants 5–12 must be verified before every task completion
- Verify each invariant individually — do not batch them

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — INVARIANT AUDIT: Each of the 12 invariants checked against changed code paths
Level 3 — INTEGRATION TESTS: Full session lifecycle → publication state correct
Level 4 — REGRESSION TESTS: Test for each invariant touched by the change
Level 5 — GOLDEN CASES: Run all golden cases — no invariant violations
Level 6 — BENCHMARKS AFFECTED: Note if any invariant relaxation affects scoring
Level 7 — DOCUMENTATION: Update manifest if an invariant is added or changed
Level 8 — COMPLETION REPORT: Explicitly confirm each invariant is maintained
```

## Required Documentation Updates
- If an invariant changes, update the manifest Non-Negotiable Invariants section

## Common Wrong Fixes

❌ **Trust extraction failure not degrading from certified**
This is invariant #1. A trust extraction failure that produces `certified` output is a silent correctness bug. The finalization gate must always degrade to `advisory` when trust extraction fails.

❌ **ECPE exception swallowed silently**
This violates invariant #11. A swallowed ECPE exception hides phase_8 credibility gate failures — the pipeline continues as if evidence was validated when it was not.

❌ **Phase marked passed with null output**
This violates invariant #12. Synthesis receiving a null phase output produces an incomplete synthesis input — potentially producing withheld output for sessions that should have produced content.

❌ **Relaxing a fail-closed gate for "performance"**
Invariant #10 is the fail-closed requirement. Relaxing it creates a soft failure mode that looks correct in testing but produces wrong outcomes in edge cases.

❌ **Not checking all 12 invariants before claiming completion**
"I only changed synthesis — I don't need to check invariants 1–3." Synthesis changes can affect trust extraction (invariant 1). Always check all invariants against the changed code path.

## Forbidden Shortcuts
- Do not claim all invariants maintained without actually checking
- Do not relax fail-closed gates

## Completion Checklist
- [ ] All 12 invariants checked against changed code paths
- [ ] Publication state computation verified correct
- [ ] Adversarial firewall active at both boundaries
- [ ] ECPE exception surfacing confirmed

## Completion Report Requirements
Explicitly confirm each invariant is maintained by the change.
