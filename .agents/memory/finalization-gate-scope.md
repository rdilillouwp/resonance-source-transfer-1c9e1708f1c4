---
name: finalization-gate function scope isolation
description: extractTrustInputsFromAI and computeFinalizationGate are separate functions; variables in one are not visible in the other; session.userInput requires a cast.
---

## Rule
`extractTrustInputsFromAI` and `computeFinalizationGate` are distinct top-level functions in `finalization-gate.ts`. Local variables declared inside `extractTrustInputsFromAI` (e.g. `_adversarialAssessment`, `hasAdversarialFailure`, `hypotheses`) are **not in scope** inside `computeFinalizationGate`.

## Why
Task #2009 (A-5) attempted to reference `_adversarialAssessment` inside `computeFinalizationGate`, getting a TS2304 "Cannot find name" error. The type cast for `_adversarialAssessment` was at line ~2427 (inside `extractTrustInputsFromAI`), but the cert-forbidden mutation was at line ~2939 (inside `computeFinalizationGate`).

## How to apply
- When adding new certification gate logic in `computeFinalizationGate` that reads from the AI blob, always re-cast from `ai.someField` locally — do not assume a variable from `extractTrustInputsFromAI` is reachable.
- `session.userInput` is a runtime-enriched field not in the TypeScript session type. Use the established cast: `((session as Record<string, unknown>)?.userInput as string | undefined) ?? ""`. This pattern exists at line ~588 in finalization-gate.ts.
