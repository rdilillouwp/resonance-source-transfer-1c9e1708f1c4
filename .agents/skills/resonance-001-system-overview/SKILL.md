---
name: resonance-001-system-overview
description: Load when starting any task on RESONANCE to get oriented on what the system is, its invariants, and its architectural identity before touching code.
---

# RESONANCE System Overview

## Purpose
Establishes foundational understanding of RESONANCE's identity, purpose, and non-negotiable invariants before any engineering work begins.

## When To Invoke
- First task on this codebase
- After any major architectural change
- When unsure whether a proposed change violates a system-level invariant
- When onboarding to a new subsystem

## When Not To Invoke
- Mid-implementation when context is already loaded
- For cosmetic or copy changes with no architectural impact

## Required Reading Before Action
1. `resonance-engineering-os/02_CANONICAL_SYSTEM_MANIFEST.md`
2. `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md`
3. `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`
4. `resonance-engineering-os/03_ARCHITECTURE_HANDBOOK.md`

## Relevant Files To Inspect
- `replit.md` — operating constitution
- `threat_model.md` — trust boundaries
- `shared/terminal-state.ts` — terminal state definitions
- `shared/publication-contract.ts` — publication state semantics

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | None — this is an orientation skill; no files are owned by it |
| SAFE TO MODIFY | `.agents/skills/resonance-001-system-overview/SKILL.md` (this file) |
| READ ONLY | `replit.md`, `shared/terminal-state.ts`, `shared/publication-contract.ts`, `shared/terminal-outcome.ts` |
| REQUIRES HUMAN APPROVAL | Any change to `replit.md` or any master document in `resonance-engineering-os/` |

## Core Invariants
1. No `certified` output when trust extraction fails
2. No null `publication_state` on terminal sessions
3. `publication_state` is set once and immutable
4. Public output never contains internal protocol markers
5. Admin-only data never reaches non-admin endpoints
6. All user inputs are untrusted
7. All model strings come from `model-defaults.ts`
8. New terminal states require 20+ update sites

## Downstream Consumers
This skill produces orientation, not output. But getting orientation wrong affects every downstream system:
- **Phase engine** — misunderstood phase semantics produces wrong pass/fail logic
- **Synthesis pipeline** — misunderstood route families produces wrong synthesis shells
- **Finalization gate** — misunderstood publication states produces wrong certification logic
- **UI components** — misunderstood certified/advisory/withheld produces wrong badge rendering
- **All benchmarks** — misunderstood output contract produces wrong scoring

## Required Search Procedure
```bash
# Confirm current terminal states
grep -n "TERMINAL_STATES\|TerminalState" shared/terminal-state.ts | head -20

# Confirm publication state semantics
grep -n "certified\|advisory\|withheld" shared/publication-contract.ts | head -30

# Confirm model name SSOT
grep -n "OPENAI_DEFAULT_MODEL\|OPENAI_MINI_MODEL" server/lib/runtime/providers/model-defaults.ts

# Confirm invariant enforcement
grep -rn "tryClaimFinalization" server/lib/runtime/finalization-gate.ts | head -5
```

## Implementation Rules
- RESONANCE reasons through, executes, and repairs its own analytical work; certification is a subordinate assurance layer applied to that work, not the definition of what RESONANCE does.
- Never describe certified as a truth guarantee — it is an internal governance outcome
- Never describe advisory as a failure — it is a valid publication state
- `withheld` is not an error state — it means no safe publishable output exists

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: N/A (orientation skill)
Level 3 — INTEGRATION TESTS: N/A
Level 4 — REGRESSION TESTS: N/A
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: N/A
Level 7 — DOCUMENTATION: Confirm master docs are consistent
Level 8 — COMPLETION REPORT: Confirm orientation completed
```

## Required Documentation Updates
None (orientation skill). If orientation reveals a stale master document, update it and note in the completion report.

## Common Wrong Fixes

❌ **Treating `withheld` as equivalent to `failed`**
`withheld` is a deliberate publication gate outcome. `failed` refers to a session execution failure. They have different causes and different remediation paths.

❌ **Describing `certified` as "the AI verified this is correct"**
Certification attests to internal governance compliance, not external factual accuracy. False-premise inputs can receive `certified` if internally coherent — by design.

❌ **Describing `advisory` as a degraded or lesser result**
Advisory is a valid first-class publication state. It means the output is useful but one or more certification requirements was not met.

❌ **Saying RESONANCE "generates" output**
RESONANCE governs, validates, and certifies output. Initial generation is done by AI providers before RESONANCE's pipeline runs.

❌ **Assuming `session.routeFamily` is always populated**
It is null for advisory/general sessions. Always use `adaptiveIntelligence.lockedRouteFamily` for effective family.

## Forbidden Shortcuts
- Do not assume file paths exist — verify with `ls` before reading
- Do not skip reading the Canonical System Manifest before any task

## Completion Checklist
- [ ] System purpose understood: adaptive reasoning/execution/repair architecture, with certification as a subordinate assurance layer (see canonical manifest)
- [ ] Three publication states memorized: certified / advisory / withheld
- [ ] Non-negotiable invariants loaded
- [ ] Trust boundaries understood
- [ ] Key authoritative files identified for the task's subsystem

## Completion Report Requirements
Note in the completion report that system orientation was completed. No code changes from this skill.
