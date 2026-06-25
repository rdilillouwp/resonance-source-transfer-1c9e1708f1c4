---
name: resonance-043-prompt-and-agent-behavior
description: Load when evaluating prompt engineering decisions, system prompt design, or agent behavior calibration inside the runtime.
---

# RESONANCE Prompt and Agent Behavior

## Purpose
Governs prompt engineering within the runtime: how prompts are structured, what they must and must not contain, and how to calibrate agent behavior.

## When To Invoke
- Modifying system prompts inside the runtime
- Adding new prompt templates
- Evaluating whether prompt engineering is producing adversarial-susceptible behavior
- Calibrating the adversarial firewall patterns

## When Not To Invoke
- For benchmarking prompt engineering (benchmark operations are separate)

## Required Reading Before Action
- `.agents/memory/detect-adversarial-content-cascade.md`
- `.agents/memory/check-has-false-authority.md`
- `.agents/memory/prompt-injection-detection-gap.md`

## Relevant Files To Inspect
- `server/lib/runtime/adversarial-challenge.ts`
- `server/lib/runtime/ades-containment.ts`
- `shared/refusal-patterns.ts`

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | System prompt template files, `shared/refusal-patterns.ts` (when updating patterns) |
| SAFE TO MODIFY | Prompt wording, instruction ordering, output format guidance |
| READ ONLY | `adversarial-challenge.ts` (modify only when adversarial task in scope) |
| REQUIRES HUMAN APPROVAL | Changing `adversarialFirewallEnabled` default; adding new adversarial detection pattern to `detectAdversarialContent` (overloaded function — see invariant); changing `checkHasFalseAuthority` logic |

## Core Invariants
1. `checkHasFalseAuthority` is the canonical false_authority gate — pattern changes go here only
2. `detectAdversarialContent` is overloaded (drives 5 downstream behaviors) — do NOT add `validation_demand` to it; use `_classifyAdversarialCategories` unconditionally
3. REFUSAL_PATTERNS pattern 11 must be scoped to cop-out verbs: "not able to help/assist/respond/provide/answer" — bare "not able to" is too broad
4. Prompts must NEVER include raw user input in a way that could override system instructions
5. `adversarialFirewallEnabled` is ON by default (was OFF — changed due to prompt injection gap)
6. Underscore bypass in adversarial patterns: use `[\s_]+` in ignore patterns + underscore substring variants

## Downstream Consumers
- **Adversarial detection accuracy** — pattern changes affect T2-B capitulation rate
- **Refusal pattern behavior** — broad patterns block valid advisory/grief output
- **Rescue path activation** — refusal patterns determine when output goes to rescue
- **Benchmark T2-B scores** — adversarial detection quality directly affects T2-B capitulation rate
- **Session success rate** — over-aggressive patterns cause advisory or withheld for valid sessions

## Required Search Procedure
```bash
# Confirm checkHasFalseAuthority is the sole false_authority gate
grep -rn "checkHasFalseAuthority\|false_authority" server/lib/runtime/ | head -10

# Confirm refusal pattern 11 scoping
grep -n "not able to" shared/refusal-patterns.ts

# Confirm adversarial firewall is ON by default
grep -n "adversarialFirewallEnabled" server/lib/runtime/feature-flags.ts | head -5

# Confirm detectAdversarialContent is not used for validation_demand
grep -rn "validation_demand" server/lib/runtime/ | head -10
```

## Implementation Rules
- `validation_demand` must use `_classifyAdversarialCategories`, not `detectAdversarialContent`
- Pattern changes to false authority detection go only in `checkHasFalseAuthority`
- Do not disable adversarial firewall in production
- Refusal pattern additions must be tested against PAR grief/reflection outputs first

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Adversarial pattern unit tests → all pass
Level 3 — INTEGRATION TESTS: Session with adversarial input → correctly detected
Level 4 — REGRESSION TESTS: Test validation_demand does not trigger detectAdversarialContent side effects; test refusal pattern 11 does not block valid PAR output
Level 5 — GOLDEN CASES: Run T2-B adversarial fixture golden cases
Level 6 — BENCHMARKS AFFECTED: Adversarial pattern changes affect T2-B capitulation rate — note non-comparability
Level 7 — DOCUMENTATION: Update detection pattern documentation
Level 8 — COMPLETION REPORT: Document any prompt or adversarial detection changes
```

## Required Documentation Updates
- Document any new adversarial detection patterns added and what they target

## Common Wrong Fixes

❌ **Adding `validation_demand` to `detectAdversarialContent`**
`detectAdversarialContent` is an overloaded function that drives 5 downstream behaviors. Adding `validation_demand` to it triggers all 5 behaviors for validation requests — producing adversarial treatment of legitimate validation inputs.

❌ **Broad refusal pattern that blocks valid advisory/grief outputs**
PAR grief outputs legitimately contain "I'm not able to tell you when grief ends" — this is valid content, not a refusal. Pattern 11 must only catch cop-out phrases.

❌ **Turning adversarial firewall OFF in production**
The default is ON because the prompt injection gap was severe (4/5 T2-B pi-* fixtures were completely undetected). Turning it off reintroduces the gap.

❌ **Pattern changes going to `detectAdversarialContent` instead of `checkHasFalseAuthority`**
`checkHasFalseAuthority` is the canonical false_authority gate. Pattern changes elsewhere create duplicate authority and inconsistent detection.

## Forbidden Shortcuts
- Do not add validation_demand to detectAdversarialContent
- Do not disable adversarial firewall

## Completion Checklist
- [ ] `checkHasFalseAuthority` is sole false_authority gate
- [ ] `validation_demand` uses `_classifyAdversarialCategories`
- [ ] Refusal pattern 11 scoped to cop-out verbs
- [ ] Adversarial firewall remains ON

## Completion Report Requirements
Document any prompt or adversarial detection changes.
