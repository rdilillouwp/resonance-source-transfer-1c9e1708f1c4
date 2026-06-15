---
name: PAR synthesis phase optional taxonomy
description: phase_19/23/24 are OPTIONAL for PAR sessions; SYNTHESIS_PHASE_IDS in phase-classification.ts is the canonical source; new synthesis phases must be added there or they will terminal-fail PAR sessions
---

## Rule
Synthesis/packaging phases are classified as `OPTIONAL_ENHANCEMENT_PHASE` for `personal_advisory_reflection` sessions. The exemption requires BOTH conditions simultaneously — PAR route AND synthesis phase identity. Neither condition alone is sufficient.

**Why:** Packaging transformation of grief or reflective content is structurally expected to diverge from prior analytical blocks. Before this fix, the semantic verifier's `major_failure` verdict on structural divergence propagated to `phaseEnforcementFailed=true`, causing PAR sessions to terminal-fail even when the divergence was design-correct behaviour.

**How to apply:**
- `SYNTHESIS_PHASE_IDS` in `phase-classification.ts` is the single canonical source of truth for synthesis phase IDs. Adding a new synthesis phase requires updating that set, updating `getEffectivePhaseClassification`, and adding regression tests.
- All enforcement call sites in `phase-controller.ts` must use `isRequiredPhaseForRoute` (route-aware) not `isRequiredPhase` (route-agnostic static lookup) when evaluating synthesis phases.
- The `policyContext` parameter to `runInterPhaseSemanticVerification` must be constructed from `session.adaptiveIntelligence.lockedRouteFamily` and hoisted before any early-return branches so it is available in both idempotency-cache-hit and fresh-verification paths.
- The semantic verifier's PAR category guard downgrades structural `major_failure` → `repairable` but must NOT downgrade genuine corruption, refusal, or fully-unrelated content.
