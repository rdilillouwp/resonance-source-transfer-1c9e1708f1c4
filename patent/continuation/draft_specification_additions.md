> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# Continuation / CIP Specification — Copy-Paste Additions

This file consolidates the three specification additions introduced by R1, R2, and R3 (R3 affects only claims, not the specification body — R3 entries below are pointers only). The continuation specification consists of:

1. The full body of `patent/specification/specification.txt` from the parent utility filing (carried forward verbatim, including the May 12, 2025 §119(e) cross-reference paragraph).
2. The new sections below, inserted at the indicated insertion points.

The continuation Cross-Reference to Related Applications paragraph adds:

> This application is a [continuation / continuation-in-part — attorney to elect] of U.S. Non-Provisional Patent Application No. [parent app no. — assigned at parent filing], filed [parent filing date], which claims the benefit of priority under 35 U.S.C. § 119(e) to U.S. Provisional Patent Application No. 63/804,085, filed May 12, 2025. The entire disclosures of each of the above-referenced applications are incorporated herein by reference.

---

## Insertion 1 — New §5.1.2-bis (after parent line 494, before parent §5.1.3)

(See full text in `refinements/R2_execution_governor_thresholds.md` §R2.b. The W2/W3/W4/W5 numeric step functions in that section have been production-verified against `server/lib/runtime/execution-governor.ts` per task #827; see the Production Verification Log at the top of the R2 refinement for per-value status.)

---

## Insertion 2 — New §5.3.6-bis (after parent line 793, before parent §5.3.7)

(See full text in `refinements/R1_tone_codes_and_contradiction_rules.md` §R1.c.)

---

## Insertion 3 — New §5.3.6-ter (after Insertion 2, before parent §5.3.7)

(See full text in `refinements/R1_tone_codes_and_contradiction_rules.md` §R1.d.)

---

## Insertion 4 — New §5.11.4-bis (after parent line 1383, before parent §5.11.5)

(See full text in `refinements/R1_tone_codes_and_contradiction_rules.md` §R1.b. The codified TC1–TC8 tone-code vocabulary is filed as CIP-only / aspirational matter — no production correlate exists at the continuation drafting date per task #827; see the Production Verification Log at the top of the R1 refinement.)

---

## R3 — No specification body changes

R3 affects only the claim set. No new specification text is added; R3 dependents are anchored to existing parent specification paragraphs (anchors enumerated in `refinements/R3_dependent_claim_tightening.md`). Carrying the parent specification forward unchanged is sufficient for R3 §112(a) support.

---

## Insertion 5 — New §9-bis ("Variations and Modifications") at end of Detailed Description

Defensive boilerplate added to the continuation to harden against design-arounds. Placed immediately before the Claims section.

```
9-bis Variations, Modifications, and Alternative Embodiments

The embodiments described in §§5.1 through 5.11 and §§5.10–5.11 of the parent
specification, together with the additions of §§5.1.2-bis, 5.3.6-bis, 5.3.6-ter,
and 5.11.4-bis introduced by this continuation, are illustrative and not
limiting. A person of ordinary skill in the art will recognize that the
described features may be combined, separated, reordered, substituted, or
omitted in numerous configurations without departing from the scope of the
claims, including without limitation:

  (a) phase ordering may vary, including parallel rather than strictly
      sequential execution of independent phases;
  (b) scoring mechanisms for the W1–W5 dimensions may employ different step
      functions, continuous functions, or learned functions provided the
      weighted-composite assignment of §5.1 is preserved;
  (c) the validation chain of §5 may include additional or alternative
      validators provided the heading, forbidden-pattern, and completeness
      validators recited in the claims remain present;
  (d) the contradiction-detection rules of §5.3.6, §5.3.6-bis, §5.3.6-ter,
      and the cross-phase rules R1–R6 of §5.3.6-ter may be implemented as
      separate modules, as a single rule engine, or as inline assertions
      within the affected phases;
  (e) the hash-chain integrity mechanism of §5 may employ any cryptographic
      hash function meeting the system's collision-resistance requirements,
      and the canonical serialization of §5 may employ any deterministic
      key-ordering scheme equivalent to the recursive alphabetical sorting
      recited in the dependent claims;
  (f) the route-family registry, decision-certificate generator, and output-
      containment subsystems may be implemented in centralized, distributed,
      cloud-hosted, on-premises, edge, or hybrid architectures;
  (g) the symbolic and tonal analysis layers of §5.11.4 and the codified
      tone-code vocabulary of §5.11.4-bis may employ any classification
      methodology — rule-based, statistical, neural, or hybrid — provided
      the produced labels are drawn from the enumerated set; and
  (h) the system may interface with one or a plurality of large-language-
      model providers through the multi-provider abstraction layer recited
      in the parent specification.

All such variations and modifications are intended to be included within the
scope of the claims.
```

This paragraph is **not new matter** that affects priority dating — it is defensive language describing the scope of equivalents. Continuation-classified.

---

## Diff guard for the continuation specification

When the continuation specification is assembled, the inventor (or attorney) should verify:

- The §119(e) cross-reference paragraph (parent lines 53–58) is present **verbatim**, plus the new continuation/CIP cross-reference paragraph above it.
- Sections 1–4 of the parent are present verbatim.
- Section 5 of the parent is present verbatim, with Insertions 1, 2, 3, and 4 added at their indicated positions and no other Section 5 modifications.
- Sections 6–9 of the parent are present verbatim.
- The Abstract is present verbatim (no continuation changes to the abstract).
- Total specification length increases by approximately 110–140 lines (the four insertions).

A md5 of each unchanged paragraph from the parent should be computed at continuation-assembly time and compared against the parent file to confirm no inadvertent edits. The same diff-guard discipline used in `patent/SELF_AUDIT.md` §H.4 applies.
