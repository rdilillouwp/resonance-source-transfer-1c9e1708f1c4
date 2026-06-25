---
name: resonance-050-master-orchestrator
description: Load when beginning any complex multi-subsystem task requiring coordination across multiple skills and subsystems.
---

# RESONANCE Master Orchestrator

## Purpose
Orchestrates complex multi-subsystem tasks by identifying which skills to load, in what order, and how to sequence work safely.

## When To Invoke
- Starting a task that touches 3 or more subsystems
- When unsure which skills apply to a task
- When coordinating a large refactor or multi-phase implementation

## When Not To Invoke
- For single-subsystem tasks (load that subsystem's skill directly)
- For read-only orientation

## Required Reading Before Action
- `resonance-engineering-os/05_MASTER_AGENT_BOOT_SEQUENCE.md` — full boot sequence
- `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md` — articles I–X
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md` — 8-step execution loop

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | None — the orchestrator loads skills and coordinates; it does not own files |
| SAFE TO MODIFY | None by default — the orchestrator delegates ownership to loaded skills |
| READ ONLY | Governance documents, skill files, task description |
| REQUIRES HUMAN APPROVAL | Designating a subsystem as owned that was not listed in the task ownership table |

## Skill Selection Guide

### By Change Type

**New terminal state:**
→ Load: resonance-005, resonance-006, resonance-019, resonance-023

**New route family:**
→ Load: resonance-004, resonance-010, resonance-016, resonance-023

**New database migration:**
→ Load: resonance-013, resonance-042, resonance-033

**Security fix:**
→ Load: resonance-031, resonance-027, resonance-034 (hotfix)

**Benchmark run:**
→ Load: resonance-020, resonance-022, resonance-021

**New provider model:**
→ Load: resonance-011, resonance-014

**Publication state change:**
→ Load: resonance-006, resonance-007, resonance-005, resonance-019

**Adversarial / synthesis change:**
→ Load: resonance-010, resonance-043, resonance-041

**Performance / memory:**
→ Load: resonance-030, resonance-023

**Release / deployment:**
→ Load: resonance-033, resonance-032, resonance-013

**Governance OS update:**
→ Load: resonance-025, resonance-026, resonance-048, resonance-036

### By File Being Changed

| File | Skills |
|------|--------|
| `shared/terminal-state.ts` | 005, 019 |
| `shared/publication-contract.ts` | 006, 007 |
| `server/lib/runtime/finalization-gate.ts`, `server/lib/runtime/finalization-rescue.ts` | 006, 041 |
| `server/lib/runtime/providers/` | 011 |
| `server/lib/runtime/feature-flags.ts` | 014 |
| `server/lib/schema-health.ts` | 042, 013 |
| `shared/schema.ts` | 013 |
| `server/auth-routes.ts` | 031, 015 |
| `server/v1-routes.ts` | 015, 031 |
| Certificate generator | 007, 031 |
| Synthesis pipeline | 010, 046, 043 |
| Phase dispatch | 003 |
| Route classifier | 004 |
| Benchmarks | 020, 022, 021 |
| Skill files / governance docs | 025, 036 |
| `server/lib/runtime/behavioral-event-emitter.ts`, `session-events.ts`, `snapshot-events.ts` | 051 |
| `server/lib/runtime/byok-sidecar.ts` | 052, 011 |
| `server/lib/runtime/retry-manager.ts`, `concurrency-throttle.ts` | 053 |
| `server/lib/runtime/retrieval/` | 054, 008 |
| `server/lib/runtime/output/output-integrity-gate.ts`, `advisory-vocabulary.ts` | 055, 041 |
| `server/lib/runtime/web-grounding.ts` | 056, 006 |

## Execution Sequence for Multi-Subsystem Tasks

```
1. Load resonance-050 (this skill) — identify affected subsystems
2. Load resonance-001 (system overview) — orient
3. Load resonance-002 (runtime philosophy) — invariant orientation
4. Load resonance-011 (runtime reasoning protocol) — read this document
5. Load all subsystem skills identified above
6. Complete pre-task analysis (resonance-047 for checklist)
7. Implement in dependency order: database → shared types → server logic → client
8. Verify each subsystem's checklist independently
9. Run npx tsc --noEmit
10. Run all applicable test suites
11. Load resonance-026 (definition of done) — final verification
12. Produce completion report (resonance-048)
```

## Downstream Consumers
- **All agents on multi-subsystem tasks** — this skill determines the skill loading sequence
- **Skill-loading order** — incorrect order causes agents to miss constraints from related skills
- **Dependency ordering** — implementing client before server contracts causes rework
- **Checklist completeness** — loading all applicable skills ensures all subsystem checklists are run

## Required Search Procedure
```bash
# Identify files being changed
git diff --name-only main...HEAD

# Cross-reference against the file-to-skills table above
# Load all applicable skills before writing any code
```

## Implementation Rules
- Load all applicable skills BEFORE writing any code
- Never skip a subsystem's checklist because "it's just a small change"
- Dependency order: database schema changes first, then shared types, then server logic, then client
- The reasoning protocol (resonance-011) applies within every loaded skill's scope

## Verification Hierarchy
```
Level 1 — SKILL LOADING: All applicable skills loaded per Skill Selection Guide
Level 2 — SUBSYSTEM CHECKLISTS: Each subsystem's checklist completed independently
Level 3 — COMPILATION: npx tsc --noEmit → exit 0
Level 4 — UNIT TESTS: All applicable test suites pass
Level 5 — INTEGRATION TESTS: Full session lifecycle → correct outcome
Level 6 — GOLDEN CASES: If synthesis/publication changed → run all golden cases
Level 7 — DOCUMENTATION: All affected skill files updated
Level 8 — COMPLETION REPORT: Skills loaded, subsystems touched, checklists completed
```

## Common Wrong Fixes

❌ **Loading only 1 skill for a 4-subsystem change**
Each subsystem has invariants unknown to the other skills. A change to the synthesis pipeline that also introduces a new terminal state needs BOTH the synthesis skills AND the terminal state checklist (20+ update sites).

❌ **Implementing client before server contracts are stable**
Client code that runs before the server types are final will need to be rewritten. Build database → shared types → server logic → client in that order.

❌ **Missing schema-health registration for a new table added during a larger task**
This is the most commonly missed item in multi-subsystem tasks. The primary task skill doesn't mention schema-health; only resonance-042 does. Load it.

❌ **Not running the reasoning protocol for each subsystem**
The 8-step reasoning protocol (resonance-011) applies within every loaded skill's scope, not just once at the start. Each subsystem change requires its own root-cause → ownership → behavioral change assessment.

## Forbidden Shortcuts
- Do not start implementation before loading all applicable skills
- Do not skip dependency order (database → types → server → client)

## Completion Checklist
- [ ] All applicable skills loaded
- [ ] Each subsystem's checklist completed
- [ ] Dependency order followed
- [ ] `npx tsc --noEmit` exits 0
- [ ] All test suites passing
- [ ] Completion report produced

## Completion Report Requirements
List every skill loaded, which subsystems were touched, and which checklists were completed.
