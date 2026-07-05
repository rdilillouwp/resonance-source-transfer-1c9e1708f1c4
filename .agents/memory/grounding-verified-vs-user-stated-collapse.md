---
name: Grounding-verified vs user-stated claim collapse
description: Why epistemicGroundingPassed cannot answer "was this externally verified" and what a caller must check instead.
---

`epistemicGroundingPassed` (and any `LayerPresence.layer1Present`-style boolean derived
directly from it) only tells you the grounding gate's aggregate pass/fail state. It
cannot tell you *why* it passed — specifically it cannot distinguish a claim that was
genuinely checked against external evidence from one that was merely auto-classified as
`user_stated` and waved through. Both collapse into the same "grounded" bucket in
`mapGroundingClassToType()` (evidence-grounding.ts).

**Why:** A guard meant to enforce "this session's certification rests on real evidence"
will be a structural no-op if you feed it the same boolean the gate itself already used
— any downstream formula like `x === false ? false : layer1Present` degenerates back to
`layer1Present` whenever `x` is derived from the same source bit. This exact mistake was
proposed as the literal task spec for wiring `layer1EvidenceVerified` and was proven to
be mathematically identical to the pre-existing field before being caught.

**How to apply:** When a caller needs to know "was verification real, not just claimed,"
read the underlying `groundingCoverage` counts (`verified_claims`, `user_stated_claims`,
`total_decision_relevant_claims`) and `externalEvidenceRequirement.required` off the
persisted grounding artifact, not the collapsed pass/fail boolean. Treat a pass as
"not genuinely verified" only when: external evidence was required, at least one
decision-relevant claim existed, and zero of those claims were in the `verified` bucket
(i.e., the pass rested entirely on `user_stated`/unverified claims). This is the pattern
implemented in `deriveLayer1EvidenceVerified()` (phase-controller.ts, Task #2238).

Separately: as of Task #2238, the terminal four-layer contract's certification verdict
(`terminalCertificationContract.certificationEligible` / `cogCertificationBlocked`) is
still only written into `adaptiveIntelligence.cognitiveTrustAssessment` — it is not read
by `isCertificationForbidden` (phase-classification.ts) or the live publication-state
decision (canonical-publication-decision.ts). So even a correctly-computed Layer-1
failure has no live effect on whether a session can be delivered as "certified" until
that consumer wiring exists.
