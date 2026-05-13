> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# Continuation / CIP Filing Strategy Memo — DRAFT

**Date drafted:** April 20, 2026.
**Parent:** US non-provisional utility application to be filed on or before May 12, 2026, claiming priority under 35 USC 119(e) to provisional 63/804,085 (filed May 12, 2025).
**Purpose:** Document the recommended filing strategy for the three audit refinements deferred from the parent filing per `patent/SELF_AUDIT.md` Section H.3.

## 1. Recommended sequencing

1. **File parent utility on or before May 9, 2026** (3-day buffer per `patent/COVER_CHECKLIST.md`).
2. **Wait for Filing Receipt** confirming the parent application number and accepted §119(e) priority claim. Typical issuance: 2–6 weeks after filing.
3. **Engage attorney for the limited-scope continuation review** described in `attorney_consult_email.md` plus the addendum in §5 below. Target: file continuation/CIP no later than 90 days after the parent Filing Receipt to keep the prosecution timeline aligned.
4. **File continuation/CIP** with the additions drafted in this package, after attorney sign-off on the per-refinement Cat-A vs. Cat-B mapping in §3 below.

## 2. Why a single combined filing (not three separate filings)

The three refinements are technically independent (one expands the symbolic/tonal disclosure, one tightens the governor scoring, one strengthens claim fallbacks) but they share a common operative question — does the parent disclosure support the new matter — and a common attorney engagement scope. Filing them as a single continuation/CIP avoids three separate filing fees, three separate excess-claim recalculations, and three separate attorney engagements. Recommended unless the attorney identifies a §112(a) risk concentrated on a single refinement that warrants isolating it.

## 3. Per-refinement Cat-A vs. Cat-B mapping after CIP filing date

This is the operative table the inventor and attorney will use to record priority dates on the continuation's claims.

| New matter introduced by | Parent disclosure anchor | Recommended classification | Resulting effective filing date |
|---|---|---|---|
| **R1.a** — Symbolic/tonal *layer description* (already in parent §5.11.4) | `specification.txt` lines 1377–1383 | **Cat-A** | May 12, 2025 (provisional priority preserved) |
| **R1.b** — Codified tone-code *enumeration* (the named eight tone codes) | New | **Cat-B+** (CIP-only matter) | Continuation/CIP filing date |
| **R1.c** — Four-category ADES contradiction scanner | `specification.txt` §5.3.6 lines 774–793 | **Cat-A or Cat-B** depending on attorney view of provisional support | If parent §5.3.6 itself qualifies as Cat-B (utility-date) matter under the parent's own dating, then R1.c new dependent claims inherit the parent-utility filing date (May 12, 2026). |
| **R1.d** — Named contradiction-detection rules (six predicates beyond the four ADES categories) | New | **Cat-B+** (CIP-only matter) | Continuation/CIP filing date |
| **R2.a** — W1 word-count step thresholds (5/15/40/80) | `specification.txt` §5.1.2 lines 441–447 | **Cat-B** (parent-utility date — already disclosed in parent) | May 12, 2026 (parent utility filing date) |
| **R2.b** — W2 constraint-count, W3 entity-count, W4 ambiguity, W5 domain-flag *numeric* step-function thresholds | Functional in parent §5.1.2; numeric values new | **Cat-B+ (continuation if §112(a) support holds; CIP otherwise)** | If continuation: May 12, 2026 parent-utility date. If CIP: continuation/CIP filing date. **Attorney decision required.** |
| **R2.c** — LOW/MEDIUM/HIGH composite thresholds (0.25 / 0.55) | `specification.txt` §5.1.4 lines 497–500 | **Cat-B** | May 12, 2026 (parent utility filing date) |
| **R2.d** — Sufficiency-score escalation thresholds (≤ 2 / ≤ 3 of 9) | `specification.txt` §5.1.7 lines 549–555 | **Cat-B** | May 12, 2026 (parent utility filing date) |
| **R3** — Tightened Cat-A dependent claims (8 new dependents narrowing Cat-A subject matter toward the provisional's literal embodiments) | Provisional 63/804,085 (apparel/creative-AI literal embodiments) | **Cat-A** (narrower than the existing Cat-A independents and explicitly tracking provisional language) | May 12, 2025 (provisional priority preserved) |

The matrix shows that **R3 is unambiguously continuation matter** (no §112(a) risk, explicit narrowing toward the provisional), **R2 is mostly continuation-eligible** (the numeric tightening narrows already-disclosed dimensions), and **R1 contains the only material CIP risk** (the codified tone-code enumeration and the new contradiction-detection rules). The attorney can therefore choose:

- **Option A (recommended):** File the entire package as a CIP. R3 still inherits May 12, 2025 priority because narrower-than-Cat-A claims explicitly track provisional language. R2 numeric matter is dated to the parent utility (May 12, 2026) regardless. Only R1.b and R1.d carry the CIP filing date. Cleanest priority-claim story.
- **Option B:** Split. File R3 + R2 as a continuation; file R1.b/R1.d separately as a CIP. Doubles filing fees but isolates the CIP-only matter cleanly. Use only if the attorney sees a benefit to keeping the continuation pure.

The drafted claim set in `draft_claims_additions.md` is structured to support either option — claims that depend on R1.b or R1.d are explicitly grouped (Claims 12–14) so that they can be split off into a separate CIP application if Option B is chosen.

## 4. Fee impact (micro entity, VERIFY at filing)

Estimating from the same 37 CFR 1.16 line items used in `patent/filing/FEE_CALCULATION.md`, micro-entity continuation fees:

| Line item | Continuation (Option A) | Two-app split (Option B) |
|---|---|---|
| Basic filing fee (continuation) | ≈ $80 | ≈ $80 × 2 = $160 |
| Search fee | ≈ $140 | ≈ $140 × 2 = $280 |
| Examination fee | ≈ $160 | ≈ $160 × 2 = $320 |
| Excess total claims (continuation set is 32 — see `draft_claims_additions.md`) | ≈ $20 × 12 = $240 | depends on split |
| Excess independent claims (still 6 — same Cat-A and Cat-B independents) | ≈ $120 × 3 = $360 | ≈ $360 + new indeps in second app |
| Estimated Option A total micro entity | **≈ $980** | — |
| Estimated Option B total micro entity | — | **≈ $1,820–2,120** |

Fee figures are reconciled against the same USPTO schedule as the parent filing and are marked **VERIFY** for filing day; they will need to be re-checked against the schedule in effect at the time of the continuation filing (potentially the FY2027 schedule).

## 5. Attorney consult — continuation strategy addendum

This addendum supplements the open questions in `patent/attorney_consult_email.md`. It is intended to be sent to the same practitioner after the parent Filing Receipt is in hand.

Subject: Continuation / CIP follow-up — RESONANCE utility application [App. No. to be inserted]

Dear [Attorney Name],

The parent utility application referenced above has been filed and the Filing Receipt is attached. As discussed during our pre-filing review, three audit refinements were deferred from the parent filing because applying them under the May 12 §119(e) deadline would have risked re-scoping the Category-A claims. I have prepared a continuation/CIP package in `patent/continuation/` and would value a limited-scope review of the following decisions:

1. **Continuation vs. CIP per refinement.** I have proposed a single combined CIP (Option A in `STRATEGY_MEMO.md` §3). Do you concur, or do you recommend the two-application split (Option B)?

2. **Cat-A vs. Cat-B disposition of R3.** R3 introduces 8 new dependent claims that narrow the Cat-A independents (Claims 1, 2, 3 of the parent) toward the provisional's literal apparel/creative-AI embodiments. This narrowing is in the direction the §112(a) Risk 3 entry of `patent/SELF_AUDIT.md` Section E recommended. Do you confirm these new dependents inherit the May 12, 2025 priority date?

3. **Cat-A vs. Cat-B disposition of R2.b.** R2.b numerically tightens four already-disclosed scoring dimensions (W2, W3, W4, W5). The parent describes these dimensions functionally and discloses W1's numeric step function as a worked example. Does the parent's disclosure satisfy §112(a) for the new W2–W5 step-function values, supporting a continuation classification — or does the addition of specific numeric thresholds for previously-functional dimensions cross into new matter and require CIP classification with the continuation filing date as the effective date for those dependent claims?

4. **Codified tone-code enumeration (R1.b) and new contradiction-detection rules (R1.d).** These are the only two elements I see as unambiguously CIP-only matter. The continuation package therefore proposes them as new matter dated to the CIP filing. Please confirm.

5. **§112(a) sufficiency of tightened R3 dependents.** Each tightened dependent is anchored to a specific paragraph of the parent specification (cross-references provided in `refinements/R3_dependent_claim_tightening.md`). Please flag any dependent whose anchor you find insufficient.

I am available for a 60-minute call at your convenience.

Sincerely,
`[USER: your name]`

## 6. Risk matrix carried forward from parent

The risks documented in `patent/SELF_AUDIT.md` Section E apply equally to the continuation and are not re-stated here, except to note:

- **Risk 1 (claim drafting craft):** Mitigated for the continuation by attorney engagement above.
- **Risk 2 (§101 Alice/Mayo):** The R2 and R3 additions strengthen the technical-specificity defense by adding concrete numeric thresholds and narrowing claim scope toward concrete embodiments. Net §101 posture improves.
- **Risk 3 (§112(a) for Category A claims):** R3 directly addresses this risk. The new tightened dependents provide explicit fallback positions tracking the provisional's literal language, so that even if an examiner finds the broader Cat-A independents unsupported, the narrower dependents survive.
- **Risk 5 (prior art completeness):** The continuation should re-run the 10-query prior-art search to capture any references published between the parent filing and the continuation filing. Document the re-run in a `patent/continuation/prior_art_update.md` companion (not yet drafted; to be produced when the continuation is finalized).

---

**End strategy memo.** Draft only. No filing action authorized.
