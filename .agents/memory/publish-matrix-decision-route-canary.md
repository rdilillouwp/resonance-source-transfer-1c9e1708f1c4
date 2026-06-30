---
name: publish-matrix rule #3 decision-route canary
description: Why the publish-matrix-rule-3-and-5 unit test catches advisory-recovery broadening that leaks into the decision-route contamination contract
---

# publish-matrix rule #3 is the decision-route contamination canary

`tests/unit/publish-matrix-rule-3-and-5.test.ts` asserts that a contaminated
synthesis body on a NON-personal-advisory route (`decision_ethics_tradeoff`,
`research_analysis_evidence`) must be withheld (STRUCTURAL_INCOHERENCE) or
advisory-recovered — it must NEVER be delivered as `canonical_synthesized_output`
or `provisional_baseline_fallback`. The `route_contamination` guard is scoped to
`personal_advisory_reflection` only, so for decision routes the catch comes from
the `structural_candidate_invalid` 3-of-4 candidate contract.

**Resolved regression (FIXED):** the `decision_ethics_tradeoff` (and
`research_analysis_evidence`) case used to deliver the contaminated body as
`canonical_synthesized_output`. Root cause: the substantive-synth
contract-failure rung in `final-answer-resolver.ts` had an nd_par fallback that
reshaped a ≥200-char contaminated body (failing the candidate contract) into a
non-decision advisory delivery, and the Candidate-1 ethics shell-absent branch
direct-delivered without re-checking the substantive-synth contract. Fix:
(1) removed the nd_par fallback from that rung so the path follows the #1256
two-step contract (advisory recovery → strict-coded withhold); (2) gated the
ethics shell-absent direct delivery on `substantiveSynthCandidateContractVerdict()`
— defer to governed downstream when the verdict is non-null. nd_par recovery for
genuinely absent/short synthesis stays at the end-of-resolver rung (the grief/
relationship #2192 fixtures use null/short abort-envelope synth and never reach
the ≥200-char contract pre-check), so those stay green.

**Why this matters / how to apply:** any change that broadens advisory recovery,
the synthesis candidate contract, or non-decision routing must re-run this test —
broadening that relaxes the decision-route candidate contract silently lets
contaminated decision-route output reach users. Treat this test as a cross-route
canary, not a personal-advisory-only test.
