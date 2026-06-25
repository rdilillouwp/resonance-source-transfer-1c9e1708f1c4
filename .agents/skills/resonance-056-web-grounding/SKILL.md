---
name: resonance-056-web-grounding
description: Load when modifying web grounding logic, the grounded_certified post-finalization promotion, or anything that affects the grounded_certified terminal state.
---

# RESONANCE Web Grounding and Grounded Certification

## Purpose
Governs web grounding: the post-finalization promotion path that upgrades a `certified` session to `grounded_certified` when web-retrieved evidence meets the grounding threshold.

## When To Invoke
- Modifying `server/lib/runtime/web-grounding.ts`
- Changing the conditions under which a session qualifies for `grounded_certified`
- Modifying `storage.updateSessionWebGrounding` or the post-finalization promotion logic
- Investigating why a session is or is not receiving `grounded_certified`

## When Not To Invoke
- For retrieval changes that don't affect the grounded_certified path (see resonance-054)
- For standard certification gate changes (see resonance-006, resonance-007)
- For terminal state additions other than grounded_certified (see resonance-005)

## Required Reading Before Action
- `.agents/memory/grounded-certified-promotion.md` — **CRITICAL**: web grounding runs AFTER `persistTerminalOutcome`; uses a second targeted DB UPDATE via `storage.updateSessionWebGrounding`; bypasses `assertValidPublicationOutcome` intentionally; all non-fatal
- `.agents/memory/new-terminal-state-checklist.md` — `grounded_certified` is already added across all 20+ required sites; do not add it again
- `resonance-engineering-os/06_SKILLS_LIBRARY_INDEX.md` — `grounded_certified` is listed as a known terminal state

## Relevant Files To Inspect
- `server/lib/runtime/web-grounding.ts` — evaluates whether retrieved web evidence meets the grounding threshold; triggers `grounded_certified` promotion
- `server/lib/runtime/retrieval/claim-verification-service.ts` — upstream retrieval that feeds web grounding (see resonance-054)
- `server/lib/runtime/evidence-grounding.ts` — evidence grounding layer that web grounding reads from
- `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` — must run BEFORE web grounding promotion

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `server/lib/runtime/web-grounding.ts` |
| SAFE TO MODIFY | Grounding threshold values (with review), grounding score computation |
| READ ONLY | `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` (sequencing dependency — do not modify) |
| REQUIRES HUMAN APPROVAL | Changing what `grounded_certified` means in user-facing copy; changing the grounding threshold in a way that significantly affects certification rates; adding a new terminal state |

## Core Invariants
1. Web grounding promotion runs AFTER `persistTerminalOutcome` — never before
2. Web grounding uses `storage.updateSessionWebGrounding` — a second targeted DB UPDATE, not a re-run of the full finalization gate
3. `grounded_certified` promotion intentionally bypasses `assertValidPublicationOutcome` — this is by design, not a bug
4. Web grounding failure is non-fatal — the session retains `certified` if web grounding fails or produces insufficient evidence
5. Only `certified` sessions are eligible for promotion — `advisory` and `withheld` sessions cannot be promoted to `grounded_certified`
6. Web grounding must never demote a session — it can promote `certified` → `grounded_certified` but cannot move any session downward

## The Two-Phase Certification Pattern
```
Phase 1 (finalization gate):
  persistTerminalOutcome → writes certified/advisory/withheld
  
Phase 2 (web grounding — runs after Phase 1):
  web-grounding.ts evaluates grounding evidence
  → if threshold met: storage.updateSessionWebGrounding → grounded_certified
  → if threshold not met: session stays certified (non-fatal)
  → if error: session stays certified (non-fatal)
```

## Downstream Consumers
- **Certificate generator** — `grounded_certified` badge displays differently from `certified`
- **Client badge components** — `grounded_certified` renders a distinct grounding badge
- **API session response** — `grounded_certified` is a valid publication state in the API contract
- **Benchmarks** — `grounded_certified` is a quality signal above `certified`
- **Admin exports** — grounded certification rate tracked separately

## Required Search Procedure
```bash
# Confirm web grounding file
ls server/lib/runtime/web-grounding.ts

# Confirm web grounding runs after persistTerminalOutcome
grep -rn "updateSessionWebGrounding\|web.grounding\|webGrounding" server/lib/runtime/ | head -20

# Confirm grounded_certified is in terminal state enum
grep -n "grounded_certified" shared/terminal-state.ts | head -5

# Confirm promotion is non-fatal
grep -n "catch" server/lib/runtime/web-grounding.ts | head -10
```

## Implementation Rules
- Web grounding must always run after `persistTerminalOutcome` — never restructure this sequencing
- All errors in web grounding must be caught and logged; the session must retain `certified` on error
- Do not call `assertValidPublicationOutcome` from the web grounding promotion path — it is intentionally bypassed
- The grounding threshold must be a configurable constant, not hardcoded inline

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Web grounding unit tests → all pass
Level 3 — INTEGRATION TESTS: certified session with sufficient evidence → grounded_certified; without evidence → stays certified
Level 4 — REGRESSION TESTS: Web grounding failure → stays certified (non-fatal); advisory session → not promoted
Level 5 — GOLDEN CASES: grounded_certified fixture golden cases
Level 6 — BENCHMARKS AFFECTED: Grounding threshold changes affect grounded_certified rate
Level 7 — DOCUMENTATION: Update this skill and resonance-engineering-os/02 if grounded_certified semantics change
Level 8 — COMPLETION REPORT: Document threshold changes, sequencing verification, and non-fatal behavior confirmation
```

## Common Wrong Fixes

❌ **Running web grounding before persistTerminalOutcome**
`persistTerminalOutcome` writes the canonical publication state. Web grounding is a promotion layered on top. Running it before persistence means the promotion has no base state to promote from.

❌ **Making web grounding failure block the session**
Web grounding is best-effort. If retrieval fails, the network is slow, or the threshold is not met, the session retains `certified`. It must never produce `withheld` or `advisory` as a side effect of a web grounding failure.

❌ **Calling assertValidPublicationOutcome from the promotion path**
The promotion intentionally bypasses this validation because the state transition (`certified` → `grounded_certified`) is a direct column upgrade, not a full finalization cycle. This is documented in the memory file.

❌ **Allowing advisory or withheld sessions to be promoted**
Only `certified` sessions are eligible. Web grounding evidence does not change the fundamental publication state of non-certified sessions.

## Forbidden Shortcuts
- Do not restructure the sequencing so web grounding runs before persistTerminalOutcome
- Do not let web grounding failure produce withheld or advisory
- Do not call assertValidPublicationOutcome from the promotion path

## Completion Checklist
- [ ] Web grounding runs after persistTerminalOutcome
- [ ] Web grounding failure is non-fatal (certified retained)
- [ ] Only certified sessions eligible for promotion
- [ ] No demotion path exists
- [ ] `npx tsc --noEmit` exits 0

## Completion Report Requirements
Document threshold changes, sequencing, and confirm non-fatal behavior on all error paths.
