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

**Observed regression (unfixed as of this note):** the
`decision_ethics_tradeoff` case delivers the contaminated body as
`canonical_synthesized_output`. It fails deterministically on main and is NOT
caused by the Wave 4 FOQG/PAR recovery work (verified by running the test against
HEAD with those changes reverted). It appears to be a side effect of the
Decision-Shape Systemic Debiasing change that globally broadened non-decision
advisory recovery / candidate-contract handling.

**Why this matters / how to apply:** any change that broadens advisory recovery,
the synthesis candidate contract, or non-decision routing must re-run this test —
broadening that relaxes the decision-route candidate contract silently lets
contaminated decision-route output reach users. Treat this test as a cross-route
canary, not a personal-advisory-only test.
