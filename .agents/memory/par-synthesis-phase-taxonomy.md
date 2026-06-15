---
name: PAR synthesis phase optional taxonomy
description: phase_19/23/24 are OPTIONAL for PAR sessions; canonical source is SYNTHESIS_PHASE_IDS in phase-classification.ts; adding new synthesis phases requires updating that set and the hoisted _parPolicyCtx in phase-controller.ts
---

## Rule
Synthesis/packaging phases (phase_19, phase_23, phase_24) are classified as `OPTIONAL_ENHANCEMENT_PHASE` for `personal_advisory_reflection` sessions. The exemption requires BOTH conditions: PAR route AND synthesis phase identity. Neither alone is sufficient.

**Why:** Packaging/synthesis transformation of grief or reflective content is structurally expected to diverge from prior analytical blocks. Classifying these phases as REQUIRED caused PAR sessions to terminal-fail (`failed/FAILED_RECOVERABLE`) whenever the semantic verifier found structural divergence during synthesis — even though that divergence was by design.

## Canonical source
`SYNTHESIS_PHASE_IDS` in `server/lib/runtime/phase-classification.ts` is the single source of truth. `PAR_OPTIONAL_SYNTHESIS_PHASES` is re-exported from the same file (currently an alias to `SYNTHESIS_PHASE_IDS`).

**How to apply:** Adding a new synthesis/packaging phase requires:
1. Add the phase ID to `SYNTHESIS_PHASE_IDS` in `phase-classification.ts`.
2. Verify `getEffectivePhaseClassification` returns OPTIONAL for PAR + the new phase.
3. Verify `isRequiredPhaseForRoute` returns false for PAR + the new phase.
4. Add regression tests covering the new phase in `tests/unit/par-grief-session-failure-fix.test.ts`.
5. Check `phase-controller.ts` — the `_parPolicyCtx` is hoisted before the durable idempotency check (line ~11351). The hoisting pattern must be preserved if the idempotency block structure changes.

## Key implementation details
- `_verifyAI`/`_verifyLockedFamily`/`_isPARVerify`/`_isParSynthPhase`/`_parPolicyCtx` are hoisted BEFORE the durable idempotency if/else in `phase-controller.ts` so they are available in both the cache-hit branch AND the fresh-verification branch, AND at the `phaseRequiredForSemantic` check.
- `phaseRequiredForSemantic` uses `isRequiredPhaseForRoute` with `_phaseReqAuth` built from the hoisted `_verifyAI` (NOT `isRequiredPhase` which is route-agnostic).
- Semantic verifier `runInterPhaseSemanticVerification` accepts an optional `policyContext: ParPolicyContext` 8th argument. When `isParOptionalSynthesisPhase=true` and verdict is `major_failure` and output is not genuine corruption/refusal, verdict is downgraded to `repairable`.
- Provider refusal detection in the retry block uses regex patterns to detect `[REFUSAL]:` prefix and common refusal phrases; on match, original output is retained and refusal is NOT used as coherence evidence.

## Audit events added
- `par_optional_synthesis_phase_detected` — emitted when PAR + synthesis phase enters the semantic enforcement gate (any verdict)
- `par_synthesis_phase_semantic_failure_degraded` — emitted when a PAR synthesis phase has `enforcementVerdict=fail` but does not set `phaseEnforcementFailed` (the non-terminal path)
- `semantic_rerun_provider_refusal` — emitted when retry output is a provider refusal
- `original_phase_output_retained_after_refusal` — emitted alongside the above; original content preserved
