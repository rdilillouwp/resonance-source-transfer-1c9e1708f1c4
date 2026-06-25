---
name: computeSynthesisCoverage per-phase semantics
description: The synthesis artifact gate must track coverage per-phase, not per-artifact. A required phase with both a rejected and an eligible artifact is COVERED.
---

## Rule

`computeSynthesisCoverage` (phase-artifact-validity.ts) must use a per-phase Map/Set to determine structural coverage, not a per-artifact counter. Counting `requiredRejected++` for every rejected artifact from a required phase incorrectly triggers `withhold_structural` even when the same phase produced a clean eligible artifact via a later retry or semantic rerun.

**Why:** A required phase (e.g., phase_19) can emit multiple audit rows — one from a 429-failed first attempt and one from a successful retry. The retry artifact is the usable one. If you count artifacts instead of phases, the failed artifact increments `requiredRejected` and the eligible artifact increments `requiredEligible`, but the gate checks `requiredRejected > 0` → `withhold_structural` fires even though the phase is covered. This was the root cause of 14/15 T2A sessions returning withheld.

**How to apply:**
- First pass: build `phaseEligibleSet` (phases with ≥1 eligible artifact) and `phaseWithholdRejected` (phases with ≥1 withhold/fail-severity rejected artifact AND no eligible counterpart).
- Second pass: per unique required phase — `hasCoverage = phaseEligibleSet.has(phaseId)` wins unconditionally over `phaseWithholdRejected`.
- Only add to `governingRequiredMissing` / `requiredRejected` when `hasCoverage === false`.

**Also:** `PACKAGING_PHASE_IDS` imported from `./types` in phase-controller.ts is typed as `string[]`, not `ReadonlySet<string>`. Use `.includes()` not `.has()` — `.has()` is a TS error there.
