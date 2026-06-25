---
name: resonance-005-terminal-outcomes
description: Load when adding a new TerminalState, changing terminal state semantics, or touching the terminal outcome persistence layer.
---

# RESONANCE Terminal Outcomes

## Purpose
Governs all changes to terminal states and terminal outcome persistence. Adding a new TerminalState is a 20+ file operation.

## When To Invoke
- Adding a new value to `TerminalState` union
- Changing terminal state delivery semantics
- Modifying `persistTerminalOutcome`
- Adding memory-only provenance fields

## When Not To Invoke
- For finalization gate changes that don't add new states
- For synthesis-only changes

## Required Reading Before Action
- `.agents/memory/new-terminal-state-checklist.md`
- `.agents/memory/memory-only-provenance-fields.md`
- `.agents/memory/grounded-certified-promotion.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `shared/terminal-state.ts` — primary definition
- `shared/terminal-outcome.ts` — switch statements and maps
- `shared/governance-contract.ts` — run state consistency
- `shared/coherence-contract.ts` — coherence invariant
- `shared/hardlock-public-contract.ts` — band by public state
- `shared/output-contract-gate.ts` — local PublicationState type
- `shared/artifact-contract.ts` — artifact state union
- `shared/delivery-tier.ts` — delivery tier
- `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts`
- `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts`
- Client components (see checklist)

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `shared/terminal-state.ts`, `shared/terminal-outcome.ts`, `persist-terminal-outcome.ts`, `resolve-terminal-outcome.ts` |
| SAFE TO MODIFY | Client components that render terminal states |
| READ ONLY | `shared/publication-contract.ts` (publication states are a separate axis) |
| REQUIRES HUMAN APPROVAL | Adding a new `TerminalState` value — requires full 20+ site audit before any code is written; any change to publication_state immutability semantics |

## Core Invariants
1. Adding a new `TerminalState` requires updates at ALL 20+ sites in `new-terminal-state-checklist.md`
2. Six memory-only provenance fields MUST be persisted in `persist-terminal-outcome.ts`: `synthesisRoute`, `recommendationDirection`, `recommendationStrength`, `recommendationPosition`, `advisoryRecoveryTriggered`, `publicationRecoveryTriggered`
3. `grounded_certified` post-finalization promotion uses `storage.updateSessionWebGrounding` — bypasses `assertValidPublicationOutcome` intentionally
4. Use named export for flag getters on large object literals (TS inference gaps)
5. `RECOLLECTION_REQUIRED` fields are permanently lost post-session if not persisted

## Downstream Consumers
- **Finalization gate** — reads terminal state to compute final publication state
- **Certificate generator** — renders based on terminal state
- **All client badge components** — `CertificationBadge`, `DeliveryTierBadge`, all result pages
- **Admin report panel** — `DELIVERY_TIER_COLORS` Record
- **`ArtifactView`** — `STATE_COLOR` Record
- **`sessions.tsx`** — counts Record<DeliveryTier, number>
- **`session-view.tsx`** — `publicOutcome.kind` union
- **`buildFullRunReport.ts`** — `publicOutcome.kind` union
- **DB `terminal_assessment` column** — persisted via `persistTerminalOutcome`
- **API responses** — exposed to clients and v1 enterprise consumers
- **Benchmark scoring** — terminal state is a key eligibility filter

## Required Search Procedure
```bash
# Find all TerminalState switch statements
grep -rn "TerminalState\|TERMINAL_STATES" shared/ server/ | head -40

# Find all client-side usages (must be updated for new state)
grep -rn "DeliveryTier\|terminalAssessment\|publicOutcome\.kind" client/src/ | head -30

# Confirm memory-only fields are persisted
grep -n "synthesisRoute\|recommendationDirection\|recommendationStrength\|recommendationPosition\|advisoryRecoveryTriggered\|publicationRecoveryTriggered" server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts
```

## Implementation Rules
- Never add a new TerminalState without completing ALL 20+ update sites
- Always persist the six memory-only provenance fields in `persist-terminal-outcome.ts`
- `grounded_certified` promotion is the only path that bypasses `assertValidPublicationOutcome`
- Use named standalone export functions for getters on large object literals

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0 (primary exhaustiveness check — switch exhaustiveness caught here)
Level 2 — OWNED UNIT TESTS: Terminal outcome unit tests → all pass
Level 3 — INTEGRATION TESTS: Session lifecycle integration test → passes with new state
Level 4 — REGRESSION TESTS: Test new state renders correctly in all client components; test six provenance fields persisted
Level 5 — GOLDEN CASES: Run all golden cases to confirm no unexpected state changes
Level 6 — BENCHMARKS AFFECTED: Note if new state changes eligibility filter (benchmark_eligible flag behavior)
Level 7 — DOCUMENTATION: Update resonance-engineering-os/02 Publication State Model
Level 8 — COMPLETION REPORT: List every file updated, confirm checklist completion
```

## Required Documentation Updates
- Update `resonance-engineering-os/02_CANONICAL_SYSTEM_MANIFEST.md` Publication State Model
- Update client-side copy for new state badge if applicable

## Common Wrong Fixes

❌ **Adding a new TerminalState and only updating 3–5 files**
TypeScript switch exhaustiveness catches most compile-time errors, but client-side `Record<DeliveryTier, ...>` maps cause runtime errors at render time that tsc won't catch.

❌ **Forgetting to persist the six memory-only provenance fields**
These fields exist only in memory during the session run. After the session ends they are permanently lost unless `persist-terminal-outcome.ts` writes them to the DB.

❌ **Using `featureFlags.newProp` on the large `featureFlags` object literal**
TypeScript inference gaps on large object literals mean the property may not be typed correctly. Use named standalone getters exported from the module.

❌ **Bypassing `assertValidPublicationOutcome` for a new state (other than grounded_certified)**
`grounded_certified` is the only documented exception. Any other new bypass must be explicitly reviewed.

❌ **Not running `tsc --noEmit` first when checking 20+ update sites**
The compiler is the fastest way to find missing switch cases and Record entries. Run it before manual inspection.

## Forbidden Shortcuts
- Do not add partial terminal state support (all 20+ sites or none)
- Do not skip client-side Record maps — they cause runtime errors

## Completion Checklist
- [ ] All 20+ sites from `new-terminal-state-checklist.md` updated
- [ ] Six memory-only fields persisted in `persist-terminal-outcome.ts`
- [ ] `npx tsc --noEmit` exits 0
- [ ] Client components render new state correctly
- [ ] Golden cases pass

## Completion Report Requirements
List every file updated, confirm checklist completion, and document any sites deferred.
