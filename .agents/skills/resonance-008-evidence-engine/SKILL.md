---
name: resonance-008-evidence-engine
description: Load when modifying evidence collection, evidence credibility evaluation, the ECPE pipeline, or the four-layer contract.
---

# RESONANCE Evidence Engine

## Purpose
Governs all changes to evidence collection, credibility evaluation, ECPE pipeline, and the four-layer contract.

## When To Invoke
- Modifying evidence collection or retrieval
- Changing evidence credibility gate behavior
- Touching ECPE pipeline hook
- Modifying four-layer contract enforcement

## When Not To Invoke
- For synthesis changes that don't touch evidence evaluation
- For pure phase changes with no evidence gate impact

## Required Reading Before Action
- `.agents/memory/ecpe-exception-surfacing.md`
- `.agents/memory/ecpe-cap-and-benchmark-guards.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `server/routers/evidence.ts` — evidence API routes
- ECPE pipeline hook (NEEDS CODEBASE CONFIRMATION — exact path in `server/lib/runtime/`)
- `server/lib/falsifiability/` — falsifiability assessment
- `shared/coherence-contract.ts` — coherence invariant including evidence checks

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | ECPE pipeline hook, `server/routers/evidence.ts`, four-layer contract implementation |
| SAFE TO MODIFY | Evidence scoring weights, credibility threshold values (with review) |
| READ ONLY | `shared/coherence-contract.ts`, `shared/phase-output-schema.ts` |
| REQUIRES HUMAN APPROVAL | Any change to ECPE error → advisory downgrade behavior; any change that alters when `certified` is blocked by evidence failure |

## Core Invariants
1. ECPE exceptions must surface to adaptiveIntelligence — catch block patches `ecpePipelineError` + emits `ecpe_pipeline_exception` audit log; never swallows silently
2. ECPE error downgrades `certified` → `advisory`; `benchmark_eligible` flag protects sessions from stale cleanup
3. Four-layer contract catch block: must set `certificationBlocked: true` when `_wouldCertify`
4. Evidence alignment gate errors produce `invalid_alignment` — never `repairable` (fail-closed)
5. All evidence sections must be audited — no `sections.slice(0, N)` cap
6. ECPE cap was removed — do not re-add

## Downstream Consumers
- **Finalization gate** — reads `ecpePipelineError` flag and four-layer contract result to compute publication state
- **Adaptive intelligence** — receives `ecpePipelineError` flag from ECPE catch block
- **Publication state** — ECPE error causes `certified` → `advisory` downgrade
- **Benchmark eligibility** — `benchmark_eligible` flag guards sessions from stale cleanup after ECPE error
- **Audit logs** — `ecpe_pipeline_exception` event recorded for investigation
- **Terminal outcome** — evidence failures affect final publication state

## Required Search Procedure
```bash
# Confirm ECPE catch block patches ecpePipelineError AND emits audit log
grep -rn "ecpePipelineError\|ecpe_pipeline_exception" server/lib/runtime/ | head -10

# Confirm evidence gate fail-closed
grep -rn "invalid_alignment\|repairable" server/lib/ | head -10

# Confirm four-layer catch behavior
grep -rn "certificationBlocked\|_wouldCertify" server/lib/ | head -10

# Confirm no sections slice cap
grep -rn "sections\.slice" server/lib/ | head -10
```

## Implementation Rules
- Evidence gates must fail-closed — error → restrictive outcome
- ECPE catch block must always patch `ecpePipelineError` AND emit audit log
- Do not add back any `sections.slice(0, N)` cap in ECPE
- Four-layer contract errors must block certification when `_wouldCertify`

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Evidence engine unit tests → all pass
Level 3 — INTEGRATION TESTS: Full session with evidence evaluation → pass
Level 4 — REGRESSION TESTS: Test ECPE exception → ecpePipelineError set; test gate error → invalid_alignment
Level 5 — GOLDEN CASES: Run evidence-heavy fixture golden cases
Level 6 — BENCHMARKS AFFECTED: Note if evidence credibility threshold changed (affects certification rate)
Level 7 — DOCUMENTATION: Update architecture handbook if new evidence gate added
Level 8 — COMPLETION REPORT: Document all evidence gate changes and fail-closed verification
```

## Required Documentation Updates
- Document any new evidence gate in the finalization gate flow

## Common Wrong Fixes

❌ **Catching ECPE exceptions and logging them without patching `ecpePipelineError`**
The exception must propagate its effect to `adaptiveIntelligence` via the flag. Logging alone leaves the pipeline running as if evidence credibility was never assessed.

❌ **Making evidence gates fail-open for "non-critical" evidence**
There is no such thing as non-critical evidence in the four-layer contract. Every gate either passes or restricts. Fail-open is forbidden.

❌ **Re-adding `sections.slice(0, 10)` cap for performance**
This cap was removed because it caused incomplete evidence auditing — sessions with >10 sections passed evidence gates on incomplete data. Performance is not a valid reason to re-introduce partial auditing.

❌ **Returning `repairable` from evidence alignment gate on exception**
The alignment gate exception path must return `invalid_alignment`. `repairable` implies the issue can be recovered — an exception means the gate could not run at all.

❌ **Not setting `certificationBlocked: true` in four-layer catch when `_wouldCertify`**
This allows sessions that would have been certified to still receive `certified` even when the four-layer contract could not complete. A partial check must block certification.

## Forbidden Shortcuts
- Do not silently catch ECPE exceptions
- Do not make evidence gates fail-open
- Do not re-add sections slice cap

## Completion Checklist
- [ ] ECPE catch block patches flag AND emits audit log
- [ ] Evidence gates fail-closed
- [ ] No sections slice cap
- [ ] Four-layer contract errors block certification
- [ ] Tests cover exception paths

## Completion Report Requirements
Document any changes to evidence gate behavior and their fail-closed verification.
