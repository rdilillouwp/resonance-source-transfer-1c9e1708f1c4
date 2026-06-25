---
name: resonance-006-publication-engine
description: Load when modifying the finalization gate, publication state computation, canonical publication decision, or anything that determines certified/advisory/withheld.
---

# RESONANCE Publication Engine

## Purpose
Governs all changes to the finalization gate, publication state computation, and canonical publication authority.

## When To Invoke
- Modifying finalization gate logic
- Changing publication state computation
- Adding or changing publication authority guards
- Modifying `assertCanonicalPublicationStateTuple`

## When Not To Invoke
- For synthesis-only changes that don't affect publication state
- For terminal outcome persistence changes (see resonance-005)

## Required Reading Before Action
- `.agents/memory/publication-authority-remediation.md`
- `.agents/memory/finalization-claim-gate.md`
- `.agents/memory/finalization-gate-scope.md`
- `.agents/memory/cert-gate-stochasticity.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `server/lib/runtime/finalization-gate.ts` — main finalization gate logic
- `server/lib/runtime/finalization-rescue.ts` — finalization rescue paths
- `server/lib/runtime/terminal-outcome/` — persistence layer (8 files: persist-terminal-outcome.ts, resolve-terminal-outcome.ts, finalization-watchdog.ts, publication-tuple-integrity.ts, index.ts, feature-flag.ts, legacy-fallback.ts, view-projector.ts)
- `shared/publication-contract.ts` — publication state semantics

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `server/lib/runtime/finalization-gate.ts`, `server/lib/runtime/finalization-rescue.ts` |
| SAFE TO MODIFY | Trust extraction input helpers |
| READ ONLY | `shared/publication-contract.ts`, `shared/terminal-state.ts` |
| REQUIRES HUMAN APPROVAL | Any change to `tryClaimFinalization` atomic mechanism; any change that could produce `certified` when it previously would not; any addition of LLM calls to finalization; any change to `assertCanonicalPublicationStateTuple` |

## Core Invariants
1. `tryClaimFinalization` is an atomic UPDATE — prevents double-finalization; soft-swallows if migration 0076 not applied
2. `extractTrustInputsFromAI` and `computeFinalizationGate` are separate functions — variables in one are NOT in scope of the other
3. `session.userInput` requires `Record<string,unknown>` cast in finalization gate (runtime-enriched field not in TS type)
4. `certified + failed` combination is forbidden — guarded by pre-read throw
5. COALESCE stale certified must not override new advisory result
6. LLM-based gates (sem_val, ec_rres) are removed from certification forbidden/degraded checks — they cause stochastic certification degradation
7. Fail-open gates are forbidden — error → restrictive outcome always

## Downstream Consumers
- **Terminal outcome persistence** — receives publication state from finalization gate
- **Certificate generator** — only generates certificate when publication state is certified
- **API responses** — `publication_state` field exposed to all session consumers
- **Client badge components** — render certified/advisory/withheld badge based on publication state
- **Benchmark scorer** — reads `pub=certified/advisory/withheld` to score quality
- **Admin exports** — include publication state in audit exports
- **Audit logs** — finalization events permanently recorded
- **Migration compatibility** — any change to publication state semantics requires migration planning
- **Analytics** — publication state is a primary quality metric

## Required Search Procedure
```bash
# Confirm finalization gate files exist at their correct flat locations
ls server/lib/runtime/finalization-gate.ts server/lib/runtime/finalization-rescue.ts

# Confirm tryClaimFinalization is atomic
grep -rn "tryClaimFinalization\|finalization_claimed" server/lib/runtime/finalization-gate.ts | head -10

# Confirm no LLM gates in forbidden/degraded checks
grep -rn "sem_val\|ec_rres\|isCertificationForbidden\|shouldForceDegraded" server/lib/runtime/finalization-gate.ts | head -10

# Confirm fail-open patterns are absent
grep -rn "catch.*true\|catch.*certified\|catch.*pass" server/lib/runtime/finalization-gate.ts | head -10
```

## Implementation Rules
- Fail-open gates are forbidden — any error in a safety gate must produce the restrictive outcome
- Never add LLM calls inside the finalization gate (stochasticity corrupts publication state)
- `certified + failed` must throw before writing — no partial state allowed
- Trust extraction failure must degrade from certified to advisory
- V2 coherence path must still go through the publication gate

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Finalization gate unit tests → all pass
Level 3 — INTEGRATION TESTS: Full session integration test → publication state correct
Level 4 — REGRESSION TESTS: Test fail-open scenario → restrictive outcome; test certified+failed → throws
Level 5 — GOLDEN CASES: Run all golden cases — publication state must match expected
Level 6 — BENCHMARKS AFFECTED: Any gate change affects certification rate — note impact
Level 7 — DOCUMENTATION: Update resonance-engineering-os/02 if certification conditions change
Level 8 — COMPLETION REPORT: Document all gate condition changes
```

## Required Documentation Updates
- Any change to certification conditions must update the completion report
- Update `resonance-engineering-os/02_CANONICAL_SYSTEM_MANIFEST.md` if certification semantics change

## Common Wrong Fixes

❌ **Making a phase optional to unblock certification**
This lowers the certification bar without addressing the underlying quality issue. Fix the phase, not the bar.

❌ **Lowering certification thresholds when sessions fail certification too often**
Frequent certification failures are signal. The correct fix is to investigate WHY sessions are failing certification, not to move the goalposts.

❌ **Returning advisory directly from a catch block**
This is a fail-open pattern. The catch block must produce the most restrictive correct outcome given the known inputs, not an optimistic default.

❌ **Changing benchmark expectations to match a gated publication state change**
Benchmarks test real behavior. If certification conditions change, document the non-comparability — don't silently update benchmark expectations.

❌ **Removing validation to speed up finalization**
Finalization is not a hot path. Its job is correctness. Removing validation to improve latency is trading safety for performance.

❌ **Moving publication logic outside the finalization gate**
The gate is the single authority. Publication state must never be determined by synthesis, recovery, or any other upstream code.

❌ **Adding sem_val or ec_rres LLM gates back to certification checks**
These were explicitly removed because they cause stochastic degradation. The reason for removal is documented — do not re-add.

## Forbidden Shortcuts
- Do not add LLM calls to finalization gate
- Do not use `certified` as a default when publication state computation throws

## Completion Checklist
- [ ] No LLM calls in finalization gate
- [ ] Fail-open guards produce restrictive outcome on error
- [ ] `tryClaimFinalization` remains the sole atomic finalization mechanism
- [ ] `certified + failed` combination guarded
- [ ] `npx tsc --noEmit` exits 0

## Completion Report Requirements
Document any changes to certification conditions, trust extraction behavior, or publication authority guards.
