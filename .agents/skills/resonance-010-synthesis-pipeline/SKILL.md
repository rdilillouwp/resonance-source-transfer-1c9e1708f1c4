---
name: resonance-010-synthesis-pipeline
description: Load when modifying the synthesis pipeline, final answer synthesizer, PAR quality gate, final language sharpening, or rescue paths.
---

# RESONANCE Synthesis Pipeline

## Purpose
Governs all changes to the synthesis pipeline: final answer synthesis, PAR quality gate, rescue paths, final language sharpening, and answer candidate selection.

## When To Invoke
- Modifying `synthesizeFinalAnswer`
- Changing PAR quality gate behavior
- Modifying rescue path logic
- Changing final language sharpening
- Adding or modifying answer candidate selection

## When Not To Invoke
- For phase engine changes that don't touch synthesis
- For finalization-only changes

## Required Reading Before Action
- `.agents/memory/par-synthesis-pipeline-deepdive.md`
- `.agents/memory/sharpening-resolver-gap.md`
- `.agents/memory/rescue-path-emit-coverage.md`
- `.agents/memory/par-grief-session-fix.md`
- `.agents/memory/refusal-pattern11-scoping.md`
- `.agents/memory/synthesis-input-field-name.md`
- `resonance-engineering-os/11_RUNTIME_REASONING_PROTOCOL.md`

## Relevant Files To Inspect
- `server/lib/runtime/final-answer-synthesizer.ts` — final answer synthesizer (contains `synthesizeFinalAnswer`)
- `server/lib/runtime/final-language-sharpening.ts` — final language sharpening (contains `resolveRouteFamily`)
- `server/lib/runtime/personal-advisory-quality-gate.ts` — PAR quality gate
- `shared/refusal-patterns.ts` — `REFUSAL_PATTERNS` array (SSOT)

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | Final answer synthesizer, final language sharpening, PAR quality gate, synthesis candidate selector |
| SAFE TO MODIFY | Sharpening tone/style rules, PAR opener pattern additions, refusal patterns (with review) |
| READ ONLY | `shared/refusal-patterns.ts` (SSOT — changes must follow SSOT process) |
| REQUIRES HUMAN APPROVAL | Any change to `checkHasFalseAuthority` logic (canonical false_authority gate); any new rescue path; any change to the canonical shell structure; any change to PAR settlement barrier behavior |

## Core Invariants
1. Field name is `originalUserInput` — not `userInput`; sanitization at `synthesizeFinalAnswer` entry must use `originalUserInput`
2. Rescue paths must call `validateAndGateOutput` (BUG-007 FIXED — must not regress)
3. `resolveRouteFamily()` must handle every route family in the synthesizer — missing family falls through to "general" with quality enforcement disabled
4. PAR grief sessions require settlement barrier awaited in `finalizeSession` before `collectPhasePassedCandidates`
5. Listicle detection runs before canonical shell fast-pass for PAR route
6. Binary career decisions require directional recommendation — not conditional framing
7. REFUSAL_PATTERNS pattern 11: scope to cop-out verbs only — bare "not able to" is too broad and blocks rescue paths for PAR

## Downstream Consumers
- **Finalization gate** — receives `synthesizedOutput` and `finalPublicAnswer` from synthesis
- **PAR quality gate** — validates synthesis output before finalization for PAR sessions
- **Final language sharpening** — refines word-level output quality per route family
- **Terminal outcome persistence** — stores `synthesized_output` and `final_public_answer`
- **API session response** — exposes synthesized output to clients
- **Benchmarks** — synthesized output is the primary scored artifact
- **Output sanitizer** — strips internal markers from synthesis output before public delivery
- **Certificate generator** — body quality check runs on synthesized output

## Required Search Procedure
```bash
# Confirm field name at synthesis entry
grep -rn "originalUserInput\|\.userInput" server/lib/runtime/ | grep -i "sanitiz\|synthesiz\|entry" | head -10

# Confirm resolveRouteFamily handles all families
grep -rn "resolveRouteFamily" server/lib/runtime/ | head -10
# Then check the function body — confirm personal_advisory_reflection and decision_ethics_tradeoff are handled

# Confirm rescue path calls validateAndGateOutput
grep -rn "RESCUE_PATH\|rescue.*path\|validateAndGateOutput" server/lib/runtime/ | head -20

# Confirm refusal pattern 11 scope
grep -n "not able to" shared/refusal-patterns.ts
```

## Implementation Rules
- Use `originalUserInput` — never `userInput` — at synthesis entry
- Every new route family added to the synthesizer must also be added to `resolveRouteFamily()` in sharpening
- Rescue paths must call `validateAndGateOutput` — do not skip
- PAR grief sessions need settlement barrier before phase candidate collection
- Pattern 11 scope: "not able to help/assist/respond/provide/answer" — not bare "not able to"

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Synthesis pipeline unit tests → all pass
Level 3 — INTEGRATION TESTS: Full session integration → output correctly synthesized
Level 4 — REGRESSION TESTS: Test rescue path calls validateAndGateOutput; test new route family gets correct sharpening; test originalUserInput used
Level 5 — GOLDEN CASES: Run all golden cases — synthesis quality must meet contract
Level 6 — BENCHMARKS AFFECTED: ANY synthesis change affects benchmark scores — note non-comparability if output format changes
Level 7 — DOCUMENTATION: Update route family list in manifest; document rescue path gaps if any remain
Level 8 — COMPLETION REPORT: Document synthesis pipeline changes and route family coverage
```

## Required Documentation Updates
- Update route family list in manifest when new family added
- Document any remaining rescue path gaps if any remain after changes

## Common Wrong Fixes

❌ **Using `userInput` instead of `originalUserInput` at synthesis entry**
`userInput` does not exist in the synthesis input type — this produces a TypeScript error. The correct field is `originalUserInput`. Using the wrong field name will cause a compile error.

❌ **Adding a new route family to the synthesizer without updating `resolveRouteFamily()`**
The new family silently falls through to "general" sharpening, which disables all route-specific quality enforcement. The output will look fine in unit tests but fail quality checks.

❌ **Rescue path that skips `validateAndGateOutput`**
Rescue paths produce alternative content when the primary synthesis fails. This content is just as likely to have quality issues — it must go through the same gate.

❌ **Using broad "not able to" as a refusal pattern**
PAR grief outputs legitimately say things like "I'm not able to tell you when grief ends." This is valid content, not a refusal. Only cop-out phrases like "not able to help/assist/respond" are refusals.

❌ **Removing the PAR settlement barrier to speed up finalization**
The settlement barrier prevents collecting phase candidates before PAR grief processing is complete. Removing it causes incomplete synthesis input, producing withheld outputs for grief sessions.

## Forbidden Shortcuts
- Do not use `userInput` — always `originalUserInput`
- Do not skip `validateAndGateOutput` on rescue paths
- Do not add broad "not able to" patterns to REFUSAL_PATTERNS

## Completion Checklist
- [ ] `originalUserInput` used at synthesis entry
- [ ] New route families added to `resolveRouteFamily()`
- [ ] Rescue paths call `validateAndGateOutput`
- [ ] PAR grief settlement barrier in place
- [ ] Refusal pattern 11 scoped correctly

## Completion Report Requirements
Document any synthesis pipeline changes, rescue path gaps, and route family additions.
