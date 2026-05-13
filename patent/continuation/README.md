> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# RESONANCE Continuation / CIP Filing Package — DRAFT

**Status:** Draft prepared April 20, 2026, in advance of the May 12, 2026 utility filing.
**Intended filing window:** After the parent utility application (App. No. assigned at filing) is on the prosecution track and a Filing Receipt has been issued — typically 2–8 weeks after May 12, 2026.
**Statutory ceiling:** A continuation under 35 USC 120 / 37 CFR 1.78 must be filed while the parent is still pending (i.e., before any abandonment, issuance, or terminal disclaimer). A CIP must likewise be co-pending. There is no fixed calendar deadline beyond co-pendency, but the filing should not be delayed past the parent's first Office Action response window without attorney review.

## Why this package exists

`patent/SELF_AUDIT.md` Section H.3 records three audit suggestions that were intentionally **deferred** during the pre-filing editorial polish on April 20, 2026, because applying them safely before the May 12 §119(e) deadline would have risked re-scoping the Category-A claims that depend on the May 12, 2025 provisional priority. The three deferred items are:

1. **R1 — Codified tone-code vocabulary and contradiction-detection rules** added to the Detailed Description.
2. **R2 — Concrete numeric scoring thresholds** for the five Execution Governor dimensions beyond the functional descriptions currently in Section 5.1.
3. **R3 — Tightened Claims 1–7 dependent-claim fallback positions** for stronger 35 USC 112(a) written-description coverage of the Category-A independents.

Each refinement is now drafted as a continuation/CIP-ready package in the files below.

## Continuation vs. CIP — per-refinement determination

The choice between **continuation** (35 USC 120, no new matter, parent's effective filing date preserved) and **CIP** (continuation-in-part, new matter permitted but limited to the CIP filing date for the new matter) is made independently for each refinement based on whether the proposed text adds **new matter** beyond what is supported by the parent application's disclosure (provisional 63/804,085 + the May 12, 2026 utility specification).

| Refinement | Parent disclosure support | Filing vehicle | Effective date for the added matter |
|---|---|---|---|
| **R1 — Tone codes + contradiction rules** | Partial. Symbolic/tonal layers and the four contradiction categories (overlap, empty, closed-choice, malformed) are in §5.3.6 and §5.11.4 of the parent utility spec. Codified tone-code enumeration and named contradiction-detection algorithms beyond the four ADES categories are NOT in the parent. | **CIP** | Cat-A elements (already in parent §5.11.4 / §5.3.6): retain May 12, 2025 provisional priority. New codified tone-code enumeration and any new contradiction algorithm steps: CIP filing date (Category B+). |
| **R2 — Execution Governor numeric thresholds** | Substantial. Section 5.1.2 of the parent utility spec already discloses the five W1–W5 dimensions, weights (0.15 / 0.20 / 0.15 / 0.25 / 0.25), word-count step-function thresholds, the LOW/MEDIUM/HIGH composite thresholds (0.25 / 0.55), and FORCE_HIGH / FORCE_LOW overrides. The continuation tightens the *constraint-count*, *entity-count*, *ambiguity*, and *domain-flag* step functions — which the parent describes functionally but not numerically. | **Continuation (preferred) with CIP fallback** | Continuation if attorney concludes the parent's functional descriptions of W2–W5 + the W1 step-function pattern provide §112(a) support for the tightened numeric step functions. CIP if attorney concludes the new step-function values are new matter. Either way, the numeric tightening is **pure narrowing of already-disclosed scoring dimensions**, not new subject matter. |
| **R3 — Tightened Cat-A dependent claims** | Full. Each new dependent-claim fallback narrows toward language that is *closer* to the provisional's literal apparel/creative-AI embodiments (the same direction the audit explicitly recommended in Section E Risk 3 of `patent/SELF_AUDIT.md`). Narrower scope tracking the provisional's literal disclosure is, by definition, supported. | **Continuation** | All new R3 dependents inherit the May 12, 2025 provisional priority of their independent base claim (Claim 2 / Claim 1 / Claim 3). |

## Files in this package

| File | Purpose |
|---|---|
| `README.md` (this file) | Package overview and continuation/CIP determination matrix. |
| `STRATEGY_MEMO.md` | Filing strategy memo; per-refinement Cat-A vs. Cat-B disposition; recommended sequencing; attorney consult addendum. |
| `refinements/R1_tone_codes_and_contradiction_rules.md` | Codified tone-code enumeration + named contradiction-detection rules, with proposed insertion points into `specification.txt`. |
| `refinements/R2_execution_governor_thresholds.md` | Concrete W2–W5 step-function thresholds and tightened W1 thresholds, with proposed insertion points into `specification.txt` §5.1. |
| `refinements/R3_dependent_claim_tightening.md` | Tightened Cat-A dependent claims (proposed replacements for Claims 4–7 of `claims-trimmed.md`, plus 4 new fallback dependents). |
| `draft_specification_additions.md` | Concatenated, copy-paste-ready specification additions for the continuation/CIP body (Sections 5.1.2-bis, 5.3.6-bis, 5.11.4-bis). |
| `draft_claims_additions.md` | Concatenated, copy-paste-ready full claim set for the continuation (Cat-A independents 1–3 carried forward unchanged; Claims 4–11 are the tightened Cat-A dependents; new Claims 12–14 cover the codified tone-code and contradiction matter; new Claim 15 covers the tightened Execution Governor thresholds). |

## Inventor-verification checklist before filing the continuation/CIP

The audit task brief explicitly requires inventor-verified specifics, not placeholders. Each numeric value, tone-code label, and contradiction-rule predicate in this package is either:

- **(P) Already disclosed in the parent filing** and therefore inventor-verified by virtue of the May 12, 2026 utility filing — these need no re-verification, but the inventor should re-confirm during the continuation review that the same values still describe the production system; OR
- **(N) New to the continuation** — these are recorded as inventor-supplied final values in the per-file **Inventor Verification Log** at the top of `refinements/R1_tone_codes_and_contradiction_rules.md` and `refinements/R2_execution_governor_thresholds.md`. Each log row identifies the value, marks it inventor-supplied (final), and notes the source (parent-spec anchor where applicable). Operative text in the refinement files is filed-as-supplied; any change to a logged value must be made by editing the corresponding row in the Inventor Verification Log and propagating into the operative section before signing the continuation declaration.

No `[USER:]`, `[VERIFY:]`, `[TBD]`, or hypothetical-illustration values are used in the operative text of any refinement. Where a value could not be drawn from the parent disclosure or the production codebase as observable in this repository, the file documents that the inventor must supply the value and provides a concrete proposed default (drawn from the audit's recommended ranges) for the inventor to accept, modify, or reject — never a blank.

## Cross-references

- `patent/SELF_AUDIT.md` Section H.3 — original deferral record.
- `patent/specification/specification.txt` Section 5.1 (Execution Governor), Section 5.3.6 (Contradiction Scanner), Section 5.11.4 (Symbolic & Tonal Analysis Layers) — parent disclosure that anchors continuation support.
- `patent/specification/claims-trimmed.md` Claims 1–7 — Cat-A independents and dependents to be carried forward and supplemented.
- `patent/attorney_consult_email.md` — original consult; a continuation-strategy addendum is drafted in `STRATEGY_MEMO.md` §5.

---

**End README.** This is a draft. No portion of this package should be filed without practitioner review of (a) the continuation-vs-CIP determination per refinement, (b) the §112(a) sufficiency of the new dependent claims, and (c) the values recorded in the Inventor Verification Log at the top of each refinement file (R1 and R2).
