---
name: resonance-049-ssot-enforcement
description: Load when identifying or fixing a SSOT violation — duplicate constants, duplicate type definitions, or multiple authoritative sources for the same value.
---

# RESONANCE SSOT Enforcement

## Purpose
Governs identification and resolution of Single Source of Truth (SSOT) violations.

## When To Invoke
- When a value, constant, or type is defined in more than one place
- Before introducing a new shared constant
- When resolving an import conflict

## When Not To Invoke
- For isolated values used in only one file (SSOT not applicable)

## Required Reading Before Action
- `resonance-engineering-os/07_GOVERNANCE_MANUAL.md` — Single Source of Truth Rule

## Relevant Files To Inspect
- The SSOT table below — authoritative locations for all major values

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | The file where the duplicate lives (being removed) |
| SAFE TO MODIFY | The caller files that need to import from SSOT instead |
| READ ONLY | The SSOT file itself (adding to SSOT is allowed; breaking existing SSOT exports is not) |
| REQUIRES HUMAN APPROVAL | Moving an SSOT to a different file (changes all imports); removing an SSOT export that has callers |

## Authoritative Locations (reference)
| Value | SSOT Location |
|-------|---------------|
| Model names | `server/lib/runtime/providers/model-defaults.ts` |
| Feature flags | `server/lib/runtime/feature-flags.ts` → `featureFlags` object |
| Benchmark kill switches | `server/lib/runtime/feature-flags.ts` → `benchKillSwitches` object |
| Terminal states | `shared/terminal-state.ts` |
| Publication states | `shared/publication-contract.ts` |
| Refusal patterns | `shared/refusal-patterns.ts` |
| Public state maps | `shared/public-mappings.ts` |
| Route shell labels | `shared/route-shell-labels.ts` |
| Provider params | `server/lib/runtime/providers/param-normalizer.ts` |
| False authority gate | `checkHasFalseAuthority` in `final-answer-synthesizer.ts` |
| Adversarial detection | `server/lib/runtime/adversarial-challenge.ts` |

## Core Invariants
1. Never duplicate an authoritative value — import it
2. Before creating a new constant used in multiple subsystems, create a named authoritative module
3. Duplicate definitions cause subtle divergence over time — one definition gets updated, the other doesn't
4. `featureFlags` and `benchKillSwitches` are TWO separate exported objects — new runtime flags go in `featureFlags`; TypeScript only catches the mistake at call sites, not at the object

## Downstream Consumers
- **All subsystems** — SSOT violations create silent divergence when one definition is updated and others are not
- **TypeScript** — duplicate types can cause inference gaps when one is updated and the other is not
- **Model selection** — duplicate model strings bypass the adoption waterfall in `model-defaults.ts`
- **Refusal pattern behavior** — a copy of refusal patterns in a non-SSOT file will not receive updates

## Required Search Procedure
```bash
# Find all definitions of a constant before adding
grep -rn "CONSTANT_NAME" server/ shared/ client/ | head -20

# Find all usages before changing SSOT location
grep -rn "import.*model-defaults\|import.*terminal-state\|import.*publication-contract" server/ client/ | head -20

# Confirm no duplicate model string literals
grep -rn '"gpt-4o"\|"gpt-5-mini"\|"claude-3"\|"gemini-' server/lib/ | grep -v model-defaults | head -10
```

## Implementation Rules
- When finding a duplicate: remove the copy, import from SSOT
- When creating new SSOT: name clearly, put in the most appropriate shared module, document in governance manual
- After consolidation: `npx tsc --noEmit` must confirm no new import errors

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0 (confirms imports resolved correctly)
Level 2 — UNIT TESTS: Tests that use the value → all pass
Level 3 — GREP VERIFICATION: grep confirms no remaining duplicate definitions
Level 4 — N/A
Level 5 — N/A
Level 6 — N/A
Level 7 — DOCUMENTATION: Update SSOT table in this skill if a new SSOT is created
Level 8 — COMPLETION REPORT: Document which SSOT violation was fixed and which file now holds the authority
```

## Common Wrong Fixes

❌ **Adding a new model string constant in a file instead of adding to `model-defaults.ts`**
A model string outside `model-defaults.ts` bypasses the adoption waterfall. When OpenAI releases a new model version, the migration function updates `model-defaults.ts` automatically — but the duplicate string in the other file stays stale.

❌ **Defining publication state labels in component code instead of importing from `public-mappings.ts`**
Component-local label definitions diverge from the canonical map. A label change in `public-mappings.ts` doesn't update the component.

❌ **Putting a new runtime feature flag in `benchKillSwitches` instead of `featureFlags`**
`benchKillSwitches` is for benchmark-specific kill switches. Runtime flags go in `featureFlags`. TypeScript only catches this at call sites — the object itself accepts any property.

❌ **Moving a SSOT file location without updating all imports**
Callers import from the old path. After moving the SSOT, `npx tsc --noEmit` will show all broken imports. Fix them all — don't use `as any` to silence errors.

❌ **Creating a "shared" local copy for "convenience" to avoid an import**
This is how SSOT violations start. Import the authoritative value. If the import chain is inconvenient, fix the module structure — don't copy the value.

## Forbidden Shortcuts
- Do not define a value that already has a SSOT location
- Do not leave duplicate definitions after adding a SSOT

## Completion Checklist
- [ ] All usages of duplicated value point to SSOT after fix
- [ ] Original duplicate removed
- [ ] `npx tsc --noEmit` exits 0

## Completion Report Requirements
Document which SSOT violation was fixed and which file now holds the authority.
