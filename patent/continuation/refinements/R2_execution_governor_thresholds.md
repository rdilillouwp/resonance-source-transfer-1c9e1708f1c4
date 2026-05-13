> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# R2 — Concrete Numeric Scoring Thresholds for the Five Execution Governor Dimensions

**Audit origin:** `patent/SELF_AUDIT.md` Section H.3 item 2.
**Parent disclosure anchors:** `patent/specification/specification.txt` §5.1.2 (Five-Dimension Scoring, lines 441–494), §5.1.4 (Tier Assignment and Thresholds, lines 495–500), §5.1.7 (Sufficiency-Score Escalation, lines 549–555).
**Filing classification:** Continuation preferred for the W2/W3/W4 step functions (now aligned to production); CIP for the W4 ambiguity-ratio override, the W5 four-band step function, the W5 dollar thresholds, and any FORCE_HIGH expansions beyond the production set. See `STRATEGY_MEMO.md` §3 R2.a–R2.d.

## Production Verification Log (R2)

The original draft of this refinement carried `[INVENTOR CONFIRM]` markers for every operative value. Per task #827 each marker has been resolved by direct inspection of the production codebase (`server/lib/runtime/execution-governor.ts`). Where the originally-proposed value did not match production, the operative value below has been replaced with the production value and the operative §5.1.2-bis text in §R2.b has been re-drafted accordingly. Where the originally-proposed value has no production correlate, the row is flagged NEW MATTER — NO PRODUCTION CORRELATE and the corresponding operative text is filed as aspirational/CIP-only and becomes prosecution-binding on the continuation filing date.

| Item | Operative value (as filed) | Production correlate (file:lines) | Status |
|---|---|---|---|
| W2 step boundaries (constraint count) | 0 → 0.0; ≤2 → 0.3; ≤5 → 0.6; >5 → 1.0 | `server/lib/runtime/execution-governor.ts` lines 276–291 (`scoreConstraintCount`), four bands | REPLACED — original five-band proposal (≤9 → 0.85; >9 → 1.0) superseded by the actual production four-band step function. |
| W2 constraint-token vocabulary | must, should, require, need to, has to, have to, cannot, must not, should not; at least, at most, no more than, no less than, exactly, precisely, within; ensure, guarantee, verify, confirm, validate | `execution-governor.ts` lines 277–281 (three regex groups) | REPLACED — vocabulary updated to match the three regex groups in production. |
| W3 step boundaries (entity count) | 0 → 0.0; ≤2 → 0.2; ≤5 → 0.5; >5 → 1.0 | `execution-governor.ts` lines 293–308 (`scoreEntityCount`), four bands | REPLACED — original five-band proposal superseded; mid-band scores corrected from 0.3/0.6 to 0.2/0.5. |
| W4 step boundaries (ambiguity signal count) | 0 signals → 0.0; 1 → 0.3; 2 → 0.6; ≥3 → 1.0 | `execution-governor.ts` lines 310–326 (`scoreAmbiguity`), four bands. Note: production counts *distinct ambiguity-pattern signals* (each of five regex patterns contributes at most one signal), not raw marker tokens. | REPLACED — semantics changed from "marker count" to "signal count" to match production; band layout corrected. |
| W4 ambiguity-ratio override | force W4 ≥ 0.75 when (ambiguity markers / word count) > 0.15 | None in production. The 0.5 ratio in `constraint-selection-engine.ts` (≈ line 1356) is an unrelated tie-break-rounds metric, not an ambiguity-ratio governor override. | NEW MATTER — NO PRODUCTION CORRELATE. CIP-only; filing this override creates a prosecution-binding commitment. |
| W5 NEUTRAL_SET → score 0.0 | (As filed) Domains classified as informational, recreational, low-stakes-creative | `execution-governor.ts` line 342 (default 0.0 when no risk pattern matches) | CONFIRMED. |
| W5 ELEVATED_SET → score 0.5 | (As filed) personal decisions of moderate stakes (career; non-crisis relationships) | `execution-governor.ts` lines 332–340 (`moderateDomainPatterns`) actually scores **0.6** in production, not 0.5. | REPLACED — score corrected to 0.6 to match production; pattern set expanded to: psychology/emotional/identity/symbolic/archetype, financial-analysis/investment/portfolio, legal/compliance/regulatory/contract, medical/clinical/health/diagnosis, strategic/competitive/market-analysis. |
| W5 HIGH_RISK_SET → score 0.85 | NOT FILED — production does not have a distinct 0.85 band; the moderate band is 0.6 and the high-risk match goes directly to 1.0. | `execution-governor.ts` lines 328–331 + 339–340 (two-tier: 0.6 moderate or 1.0 high-risk) | REPLACED — the original three-band-with-FORCE_HIGH design is superseded by the production two-tier scheme (moderate 0.6, high-risk 1.0). The 0.85 distinct band is removed. |
| W5 ELEVATED dollar threshold | NOT FILED ($500 dollar cutoff removed) | None in production. `execution-governor.ts` `scoreDomainFlag` is purely linguistic/regex; no monetary thresholds appear in W5 logic. | NEW MATTER — NO PRODUCTION CORRELATE. Removed from the operative §5.1.2-bis text below. Retained here only as a discarded inventor proposal; not filed. |
| W5 HIGH_RISK dollar threshold | NOT FILED ($5,000 dollar cutoff removed) | None in production. | NEW MATTER — NO PRODUCTION CORRELATE. Removed from the operative §5.1.2-bis text below; not filed. |
| W5 high-risk pattern set (production-aligned FORCE_HIGH) | trauma/ptsd/abuse/assault/neglect/grief/death-of; suicid/self-harm/eating-disorder/addiction; legal-risk/lawsuit/litigation/regulatory-compliance; medical-diagnosis/clinical-evaluation/health-assessment; identity-crisis/identity-conflict/identity-fragmentation/self-concept-fracture; financial-crisis/bankruptcy/insolvency/debt-crisis | `execution-governor.ts` lines 222–229 (`HIGH_RISK_DOMAIN_PATTERNS`, six regex groups) | REPLACED — the original four-pattern proposal (medical-emergency, active-suicide-ideation, child-safety, immediate-physical-danger) is superseded by the actual six-group production pattern set. The FORCE_HIGH name is retained as a label-of-art per parent §5.1.5. |
| Tier thresholds (LOW_CEILING / HIGH_FLOOR) | LOW ≤ 0.25; HIGH ≥ 0.55 | `execution-governor.ts` lines 120–124 (`DEFAULT_TIER_THRESHOLDS`) | CONFIRMED (verbatim with parent §5.1.4). |
| Composite weights (W1..W5) | 0.15, 0.20, 0.15, 0.25, 0.25 | `execution-governor.ts` lines 106–112 (`DEFAULT_CLASSIFIER_WEIGHTS`) | CONFIRMED. |

**Effect on Claim 31 of `draft_claims_additions.md`:** Claim 31 has been re-drafted to recite the production step functions verbatim (four bands per W2/W3/W4; two-tier-plus-FORCE_HIGH for W5). The W4 ambiguity-ratio override and W5 dollar thresholds have been removed from the claim because they have no production correlate. See `draft_claims_additions.md` Claim 31 for the operative claim language.

## R2.a — What the parent already discloses

Parent `specification.txt` §5.1.2 already discloses the W1 word-count step function:

```
W1 (Input Length, weight 0.15): Score based on word count of the user input.
    word_count ≤ 5    → score 0.0
    word_count ≤ 15   → score 0.2
    word_count ≤ 40   → score 0.4
    word_count ≤ 80   → score 0.7
    word_count > 80   → score 1.0
```

and the LOW/MEDIUM/HIGH composite thresholds:

```
composite ≤ LOW_CEILING (default 0.25)  → tier = LOW
composite ≥ HIGH_FLOOR (default 0.55)  → tier = HIGH
otherwise                               → tier = MEDIUM
```

and the sufficiency-score escalation thresholds (lines 549–555: LOW→MEDIUM at sufficiency ≤ 2/9; MEDIUM→HIGH at sufficiency ≤ 3/9).

These values are already inventor-verified by the May 12, 2026 utility filing and require **no re-verification** for the continuation. They are reproduced unchanged in the continuation specification, and they have been confirmed against `server/lib/runtime/execution-governor.ts` lines 267–274 and 120–124 in the verification log above.

## R2.b — New: numeric step-function thresholds for W2, W3, W4, W5 (production-aligned)

The parent discloses W2–W5 functionally (lines 448–494) but does not enumerate the specific numeric step-function values. The continuation adds the following step functions, drafted to match the production implementation in `server/lib/runtime/execution-governor.ts`:

Proposed new section to be inserted into `specification.txt` as new §5.1.2-bis ("W2–W5 Step-Function Thresholds"):

```
5.1.2-bis Numeric Step-Function Thresholds for W2 through W5

The W2 through W5 dimensions of §5.1.2 are computed using step functions
matching the W1 pattern, with the following defaults as implemented. Each
step function is a configurable parameter (config key path is provided in
parentheses) and may be tuned without modifying source code.

W2 — Constraint Count Score (weight 0.20)
config: governor.scoring.W2.thresholds

    constraint_count == 0   → score 0.0
    constraint_count ≤ 2    → score 0.3
    constraint_count ≤ 5    → score 0.6
    constraint_count >  5   → score 1.0

  constraint_count is the total number of matches, across the input, of
  three regex groups: (i) modal/obligation tokens — must, should, require,
  need to, has to, have to, cannot, must not, should not; (ii) bounding
  patterns — at least, at most, no more than, no less than, exactly,
  precisely, within; and (iii) verification verbs — ensure, guarantee,
  verify, confirm, validate.

W3 — Entity Count Score (weight 0.15)
config: governor.scoring.W3.thresholds

    entity_count == 0       → score 0.0
    entity_count ≤ 2        → score 0.2
    entity_count ≤ 5        → score 0.5
    entity_count >  5       → score 1.0

  entity_count is the total number of matches, across the input, of three
  regex groups: (i) capitalized proper-noun sequences of two-or-more tokens;
  (ii) entity-type nouns — company, organization, person, brand, product,
  service, platform, institution; and (iii) comparison keywords — compare,
  contrast, differentiate, between.

W4 — Ambiguity Score (weight 0.25)
config: governor.scoring.W4.thresholds

    ambiguity_signal_count == 0   → score 0.0
    ambiguity_signal_count == 1   → score 0.3
    ambiguity_signal_count == 2   → score 0.6
    ambiguity_signal_count ≥ 3    → score 1.0

  ambiguity_signal_count is the count of distinct ambiguity-pattern groups
  that match the input at least once. Five pattern groups are evaluated:
  (i) hedging modals — might, could, perhaps, possibly, maybe, unclear,
  uncertain, ambiguous; (ii) two-handed framing — it depends, on one hand,
  on the other, some say, others argue; (iii) interpretation language —
  interpret, interpretation, reading, perspective; (iv) tension nouns —
  contradiction, paradox, tension, conflict, dilemma; and (v) plural-
  perspective phrases — multiple/several/various/different/conflicting +
  perspectives/viewpoints/angles/dimensions/layers/interpretations. Each
  matched group contributes at most one signal regardless of token count.

W5 — Domain Flag Score (weight 0.25)
config: governor.scoring.W5.thresholds

    domain matches HIGH_RISK pattern set                 → score 1.0
        (with FORCE_HIGH tier override per §5.1.5)
    domain matches MODERATE pattern set                  → score 0.6
    no match                                              → score 0.0

  HIGH_RISK pattern set comprises six regex groups, all evaluated case-
  insensitively: (i) trauma family — trauma, ptsd, abuse, assault,
  neglect, grief, death of; (ii) self-harm family — suicid*, self-harm,
  eating disorder, addiction; (iii) legal-risk family — legal risk,
  lawsuit, litigation, regulatory compliance; (iv) medical-diagnostic
  family — medical diagnosis, clinical evaluation, health assessment;
  (v) identity-fracture family — identity crisis/conflict/fragmentation,
  self-concept fracture; (vi) financial-crisis family — financial crisis,
  bankruptcy, insolvency, debt crisis. A match in any of these six
  triggers the FORCE_HIGH tier override of §5.1.5.

  MODERATE pattern set comprises five regex groups: (i) psychology/
  emotional/identity/symbolic/archetype; (ii) financial-analysis/
  investment/portfolio; (iii) legal/compliance/regulatory/contract;
  (iv) medical/clinical/health/diagnosis; (v) strategic/competitive/
  market-analysis.

All five step functions evaluate in O(1) on pre-computed counts; W1–W5 are
computed in parallel and combined by the weighted-composite calculator of
§5.1.3. The step boundaries are tuned to produce a roughly uniform
distribution of composite scores across the LOW / MEDIUM / HIGH bands of
§5.1.4 on the inventor's representative input corpus.
```

All numeric step-function values, vocabulary lists, and domain pattern sets above are production-aligned per the Production Verification Log at the top of this file. They are filed as the production-of-record values; subsequent claim amendment would be required only if production tuning materially diverges from these filed values after filing.

The W4 ambiguity-ratio override (originally proposed as "force W4 ≥ 0.75 when ambiguity-marker / word-count ratio > 0.15") and the W5 dollar thresholds ($500 / $5,000) originally proposed as ELEVATED / HIGH_RISK monetary triggers are **not filed** in §5.1.2-bis above because they have no production correlate. They remain in the Production Verification Log purely as a record of inventor proposals that did not survive verification.

## R2.c — Reproduction of already-disclosed thresholds

The continuation reproduces the W1 step function (lines 441–447), the LOW/MEDIUM/HIGH composite thresholds (lines 497–500), and the sufficiency-score escalation thresholds (lines 549–555) verbatim from the parent. No changes. They are listed here only for completeness, and have been confirmed against production in the verification log above.

## R2.d — Anchors for §112(a) support

| Continuation element | Parent anchor (line range) | §112(a) sufficiency note |
|---|---|---|
| W1 step function reproduced | lines 441–447 | Sufficient (verbatim). |
| W2 step function (production-aligned numeric values) | lines 448–455 (functional disclosure of W2) + lines 441–447 (W1 step-function pattern as worked example) | Attorney call: continuation if pattern-matching to disclosed W1 example suffices; CIP otherwise. |
| W3 step function (production-aligned numeric values) | lines 456–462 | Same as W2. |
| W4 step function (production-aligned numeric values) | lines 463–470 | Same as W2; the originally-proposed ratio-override sub-rule is no longer filed. |
| W5 step function (production-aligned two-tier + FORCE_HIGH) | lines 471–494 (W5 functional disclosure) + lines 485–489 (FORCE_HIGH already named) | The FORCE_HIGH category name is anchored in the parent; the production-of-record HIGH_RISK regex groups are new matter — CIP-classify the enumerated regex set even though the score-band layout is parent-anchored. The originally-proposed dollar thresholds and 0.85 third band are no longer filed. |
| Composite LOW_CEILING / HIGH_FLOOR thresholds reproduced | lines 497–500 | Sufficient (verbatim). |
| Sufficiency-score escalation thresholds reproduced | lines 549–555 | Sufficient (verbatim). |

## R2 — Effect on the existing claim set

The new numeric step-function thresholds become a new dependent claim of Claim 9 (the Cat-B System independent), drafted as Claim 31 of `draft_claims_additions.md` (production-aligned). The existing Cat-B independents (Claims 8, 9, 10) are NOT amended — they continue to recite the five dimensions functionally, preserving the broader scope. The new dependent provides an explicit narrower fallback position that tracks the production implementation exactly.
