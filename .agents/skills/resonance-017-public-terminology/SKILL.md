---
name: resonance-017-public-terminology
description: Load when reviewing or updating the canonical terminology used in any RESONANCE-facing copy, documentation, or code comments.
---

# RESONANCE Public Terminology

## Purpose
Establishes the canonical terminology for all RESONANCE-facing contexts. Prevents semantic drift from internal implementation concepts into user-facing language.

## When To Invoke
- Reviewing whether terminology in a PR is accurate
- Writing documentation or copy about RESONANCE
- Updating code comments in public-facing code paths

## When Not To Invoke
- For pure implementation changes with no copy/terminology impact

## Required Reading Before Action
- `resonance-engineering-os/07_GOVERNANCE_MANUAL.md` — Terminology Authority section

## Relevant Files To Inspect
- `shared/public-mappings.ts` — public state label mappings
- `shared/terminal-state.ts` — `TERMINAL_STATE_BANNERS`
- `.agents/specs/product-public-output-spec.md`

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `shared/public-mappings.ts` (when adding new state labels) |
| SAFE TO MODIFY | Banner text in `TERMINAL_STATE_BANNERS`, state label text |
| READ ONLY | Terminal state union type (see resonance-005 for ownership) |
| REQUIRES HUMAN APPROVAL | Any change to the meaning of "certified" or "advisory" in public mappings |

## Core Invariants (Canonical Terms)

| Canonical Term | Meaning | Forbidden Synonyms |
|---|---|---|
| `certified` | Analysis cleared governance requirements | "approved", "verified", "correct", "true", "passed" |
| `advisory` | Useful output; certification degraded | "partial", "limited", "conditional", "failed" |
| `withheld` | Not publishable | "failed", "refused", "blocked", "error" |
| `terminal state` | Final publication disposition | "final state", "end state", "result status" |
| `route family` | Session classification | "session type", "mode", "template", "category" |
| `finalization gate` | Publication state computation | "publication gate", "final check", "validation" |
| `synthesis` | Transformation of phase outputs to public answer | "generation", "output assembly", "AI response" |
| `phase` | One validation step (use "step" in UI) | "stage", "layer", "check" |
| `proof chain` | Cryptographic hash chain | "audit trail", "verification record" |
| `hardlock` | Terminal failure with no recovery | "shutdown", "crashed", "terminated" |

## Downstream Consumers
- **All copy files** — copy must use canonical terms
- **Documentation** — docs must use canonical terms
- **Code comments** — internal code comments should use canonical terms
- **Agent communication** — agents reading these skills adopt this vocabulary
- **Marketing** — marketing must not introduce terms that conflict with canonical semantics

## Required Search Procedure
```bash
# Check for forbidden synonym usage in copy files
grep -rn "AI verified\|AI confirmed\|approved\|result status\|AI response" client/src/ | grep -v ".test." | head -20

# Check for "failed" being used for withheld
grep -rn "Analysis failed\|AI failed\|withhold.*failed\|failed.*withheld" client/src/ | head -10
```

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0 (if changing public-mappings types)
Level 2 — OWNED UNIT TESTS: N/A (terminology review, minimal code)
Level 3 — INTEGRATION TESTS: N/A
Level 4 — REGRESSION TESTS: N/A
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: N/A
Level 7 — DOCUMENTATION: Update governance manual Terminology Authority table if new term added
Level 8 — COMPLETION REPORT: Document any new terms introduced
```

## Common Wrong Fixes

❌ **Introducing "partially certified" as a state**
There is no partial certification. The correct term is `advisory`. "Partially certified" implies certification was attempted and partially succeeded — that is not the semantics.

❌ **Calling the session completion status "result" in code**
The canonical term is `publication_state` or `terminal_state` depending on context. "Result" is too vague and leads to confusion between the synthesis output and the publication state.

❌ **"Not able to generate a result"**
RESONANCE does not "generate" — it governs. And `withheld` is not a generation failure.

## Completion Checklist
- [ ] All new copy uses canonical terms or documented simplified equivalents
- [ ] Forbidden synonyms not introduced

## Completion Report Requirements
Document any new terminology introduced.
