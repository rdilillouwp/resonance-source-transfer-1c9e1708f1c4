> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# Continuation / CIP Claim Set — DRAFT (32 claims, 6 independents)

This is the operative claim set for the continuation/CIP. The six independents (Claims 1, 2, 3, 8, 9, 10) are carried forward verbatim from `patent/specification/claims-trimmed.md`. Parent Cat-A dependents at parent Claims 4–7 are **replaced** by R3-tightened versions at the same numbers (Claims 4–7). Four additional R3-tightened Cat-A dependents are added at Claims 11–14. The Cat-B dependents from the parent (parent Claims 11–22 and 23) are carried forward verbatim and renumbered to Claims 15–27. Three new R1 dependents are added at Claims 28, 29, 30 and one new R2 dependent at Claim 31. One new continuation dependent (cross-session pattern recognition under Claim 9, anchored to parent §5.10) is added at Claim 32. Final consolidated set: 32 claims, 6 independents.

For brevity, only the **new and replaced** claims are reproduced in full below; carried-forward claims are referenced by their parent identifier.

## Independents (carried forward verbatim from `claims-trimmed.md`)

- **Claim 1** — Cat-A Method (parent Claim 1)
- **Claim 2** — Cat-A System (parent Claim 2)
- **Claim 3** — Cat-A Computer-Readable Medium (parent Claim 3)
- **Claim 8** — Cat-B Method (parent Claim 8)
- **Claim 9** — Cat-B System (parent Claim 9)
- **Claim 10** — Cat-B Computer-Readable Medium (parent Claim 10)

## R3 — Tightened Cat-A dependents (replace parent Claims 4–7)

- **Claim 4** — Iterative Resonance Refinement (full text: `refinements/R3_dependent_claim_tightening.md` §Claim 4'). Dependent on Claim 2. Cat-A priority May 12, 2025.
- **Claim 5** — Five-Family Phase Taxonomy (full text: §Claim 5'). Dependent on Claim 2. Cat-A.
- **Claim 6** — Symbolic & Tonal Context Propagation (full text: §Claim 6'). Dependent on Claim 2. Cat-A.
- **Claim 7** — Audit-Log Per-Phase Provenance (full text: §Claim 7'). Dependent on Claim 2. Cat-A.

## R3 — New Cat-A dependents

- **Claim 11** (new — was 8' in R3 file) — Validator Chain Enumeration. Dependent on Claim 2. Cat-A.
- **Claim 12** (new — was 9' in R3 file) — Retry Strategy Enumeration. Dependent on Claim 2. Cat-A.
- **Claim 13** (new — was 10' in R3 file) — Method-class counterpart of Symbolic & Tonal Context Propagation. Dependent on Claim 1. Cat-A.
- **Claim 14** (new — was 11' in R3 file) — CRM-class counterpart of Audit-Log Per-Phase Provenance. Dependent on Claim 3. Cat-A.

## Cat-B dependents (renumbered, carried forward verbatim from parent)

- **Claim 15** — parent Claim 11 (governor hard-overrides + sufficiency-score escalation). Dependent on Claim 9.
- **Claim 16** — parent Claim 12 (IDM behavioral exemptions). Dependent on Claim 9.
- **Claim 17** — parent Claim 13 (IDM route validation). Dependent on Claim 9.
- **Claim 18** — parent Claim 14 (canonical hash serialization). Dependent on Claim 9.
- **Claim 19** — parent Claim 15 (provider-id in proof chain). Dependent on Claim 9.
- **Claim 20** — parent Claim 16 (proof-chain verification). Dependent on Claim 9.
- **Claim 21** — parent Claim 17 (decision-space contradiction repair). Dependent on Claim 9.
- **Claim 22** — parent Claim 18 (withhold artifact). Dependent on Claim 9.
- **Claim 23** — parent Claim 19 (certificate idempotency). Dependent on Claim 9.
- **Claim 24** — parent Claim 20 (route family registry). Dependent on Claim 9.
- **Claim 25** — parent Claim 21 (named route families). Dependent on Claim 24.
- **Claim 26** — parent Claim 22 (deterministic cognition pipeline). Dependent on Claim 9.
- **Claim 27** — parent Claim 23 (route adaptation budget enforcement). Dependent on Claim 8.

## R1 / R2 — New Cat-B+ dependents

> **Production-verification note (per task #827):** Claims 28, 29, and 30 recite subject matter (tone-code enumeration, TC4 affective-marker density threshold, six-rule cross-phase contradiction set) for which **no production correlate exists** at the continuation drafting date. They are filed as aspirational/CIP-only matter that becomes prosecution-binding on the continuation filing date. Claim 31 recites W2–W5 step functions that have been **production-aligned** (see Claim 31 below and `refinements/R2_execution_governor_thresholds.md`).

### Claim 28 (R1.b — codified tone-code vocabulary; dependent on Claim 9)

The system of Claim 9, wherein the instructions further configure the processor to assign to the user input text string a tone code drawn from a fixed enumeration consisting of: a declarative-neutral tone code, a directive-imperative tone code, an exploratory-reflective tone code, an emotional-expressive tone code, an adversarial-challenging tone code, a creative-generative tone code, an analytic-decisional tone code, and a meta-systemic tone code; to record the assigned tone code in an audit-log entry for a symbolic-interpretation-family phase; and to incorporate the assigned tone code into a phase-context object made available to subsequently executed phases such that subsequently executed phases produce output consistent with the assigned tone code.

**Effective date:** Continuation/CIP filing date (Cat-B+).

### Claim 29 (R1.b — TC4 affective-marker density threshold; dependent on Claim 28)

The system of Claim 28, wherein the emotional-expressive tone code is assigned when an affective-marker density of the user input text string equals or exceeds a configurable threshold of one affective marker per twenty-five words.

**Effective date:** Continuation/CIP filing date (Cat-B+).

### Claim 30 (R1.d — cross-phase contradiction rules; dependent on Claim 9)

The system of Claim 9, wherein the instructions further configure the processor to evaluate, after a final analytical phase completes and before a delivery gate, a set of cross-phase contradiction rules consisting of at least: a tier-assertion-mismatch rule that detects a phase asserting an identity-tier or legal-risk-tier value that contradicts the tier assigned by a classification phase; a constraint-inversion rule that detects a recommendation that violates a dominant constraint identified by a constraint-selection phase; a tonal-register-drift rule that detects output of a packaging-family phase whose re-measured tonal register does not match a tone code detected on the user input text string; a phase-family-contamination rule that detects a phase producing output exhibiting markers characteristic of a different phase family than the phase's assigned family; a confidence-floor-violation rule that detects a phase reporting a confidence score below a per-phase configured floor while emitting a non-null output; and a certificate-precondition-violation rule that detects, at certificate generation, any required certificate field that is missing or malformed; and to designate each rule as either blocking or repairable, repairable rules triggering a single re-attempt at the affected phase before escalating to blocking.

**Effective date:** Continuation/CIP filing date (Cat-B+).

### Claim 30-bis (cross-session pattern recognition; dependent on Claim 9) — final number Claim 32

The system of Claim 9, further comprising a behavioral resonance tracking module configured to compute, for each completed session, a per-run features record comprising at least: extracted symbolic tokens from the session's decision output, the assigned identity-tier and legal-risk-tier classifications, a hash of the session's phase execution sequence, a compositional hash computed by applying a cryptographic hash function to a normalized tag and symbol content, an emotional-geometry coordinate vector, audience-resonance metric counts across at least three tag categories, a myth-recursion score derived from at least irony, metaphor, protest, and symbolic-thesis presence, and combined identity-and-legal-tier span values; to compare per-run features records across pairs of sessions to detect behavioral drift across independent runs; and to consolidate recurring symbolic clusters across sessions into named canonical patterns having deterministic identifiers stable across re-execution.

*Anchor:* Parent `specification.txt` §5.10 (Behavioral Resonance Tracking, lines 1287–1311) and Aspect 9 of the Summary (lines 240–246). This subsystem is fully described in the parent specification but was not previously the subject of any claim. Adding it as a continuation dependent of Claim 9 captures the subject matter without amending any independent claim.

**Effective date:** May 12, 2026 (parent utility filing date — continuation, no new matter).

### Claim 31 (R2.b — numeric W2–W5 step-function thresholds, production-aligned; dependent on Claim 9)

The system of Claim 9, wherein the execution governor's second score, third score, fourth score, and fifth score are each computed by a respective configurable step function, the second-score step function producing a score from a constraint-token count according to a four-band step pattern of zero-tokens-to-zero-score, one-or-two-tokens-to-three-tenths, three-to-five-tokens-to-six-tenths, and greater-than-five-tokens-to-unity, the third-score step function producing a score from a named-entity-and-comparison-token count according to a four-band step pattern of zero-to-zero, one-or-two-to-two-tenths, three-to-five-to-five-tenths, and greater-than-five-to-unity, the fourth-score step function producing a score from a count of distinct ambiguity-pattern groups matched in the input according to a four-band step pattern of zero-groups-to-zero, one-group-to-three-tenths, two-groups-to-six-tenths, and three-or-more-groups-to-unity, and the fifth-score step function producing a score from a domain-risk classification by mapping no-pattern-match to zero, a moderate-domain pattern set to six-tenths, and a high-risk-domain pattern set to unity together with a force-high tier override.

**Effective date:** May 12, 2026 (parent utility filing date) if classified as continuation; continuation/CIP filing date if classified as new matter. Attorney decision per `STRATEGY_MEMO.md` §3 R2.b. The numeric values recited in this claim track the production implementation in `server/lib/runtime/execution-governor.ts` lines 267–343 as verified per the Production Verification Log of `refinements/R2_execution_governor_thresholds.md`. The originally-drafted W4 ambiguity-ratio override and W5 dollar-threshold and W5 0.85 third-band recitations have been removed because they have no production correlate.

## Claim Count Summary

| Type | Count |
|---|---|
| Independent claims | 6 (Claims 1, 2, 3, 8, 9, 10) |
| Cat-A dependent claims (R3 tightened or new) | 8 (Claims 4–7, 11–14) |
| Cat-B dependent claims (carried forward) | 13 (Claims 15–27) |
| R1 / R2 new dependent claims (CIP-only or attorney-determined) | 4 (Claims 28, 29, 30, 31) |
| Cross-session pattern recognition (continuation, no new matter) | 1 (Claim 32 — drafted in the section above under the working label "Claim 30-bis"; renumbered to Claim 32 for the consolidated set) |
| **Total claims** | **32** |
| Multiple-dependent claims | 0 |
| Excess total claims (over 20) | 12 |
| Excess independent claims (over 3) | 3 |
| Estimated USPTO excess-claim fees, micro entity (VERIFY) | ≈ $20 × 12 + $120 × 3 = ≈ $600 |

## Priority Date Mapping

| Claims | Priority date | Subject matter |
|---|---|---|
| 1–7, 11–14 | May 12, 2025 (Cat-A — provisional 63/804,085 under 35 USC 119(e)) | Cat-A independents and tightened Cat-A dependents tracking provisional language. |
| 8–10, 15–27 | May 12, 2026 (Cat-B — parent utility filing date under 35 USC 120) | Cat-B independents and carried-forward Cat-B dependents. |
| 31 | May 12, 2026 (continuation) **or** continuation/CIP filing date (CIP) | Numeric W2–W5 step functions — attorney decision. |
| 28, 29, 30 | Continuation/CIP filing date (Cat-B+) | Codified tone-code vocabulary (28, 29) and cross-phase contradiction rules (30) — CIP-only matter. |
| 32 | May 12, 2026 (parent utility filing date — continuation, no new matter) | Cross-session behavioral-resonance pattern recognition, anchored to parent §5.10 lines 1287–1311. |
