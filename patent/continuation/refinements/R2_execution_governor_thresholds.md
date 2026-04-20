# R2 — Concrete Numeric Scoring Thresholds for the Five Execution Governor Dimensions

**Audit origin:** `patent/SELF_AUDIT.md` Section H.3 item 2.
**Parent disclosure anchors:** `patent/specification/specification.txt` §5.1.2 (Five-Dimension Scoring, lines 441–494), §5.1.4 (Tier Assignment and Thresholds, lines 495–500), §5.1.7 (Sufficiency-Score Escalation, lines 549–555).
**Filing classification:** Continuation preferred; CIP fallback if attorney concludes new step-function values are new matter. See `STRATEGY_MEMO.md` §3 R2.a–R2.d.

## Inventor Verification Log (R2)

The values in this file are the inventor-supplied operative content for the continuation/CIP. Status of each inventor-set value is recorded below; values are treated as final unless the inventor supersedes a row before signing the continuation declaration. No `[INVENTOR CONFIRM]` gates appear inline in the operative text below; any future revision must be made by editing the corresponding row here and then propagating the change into the operative sections (and, where the value appears in claim language, into Claim 31 of `draft_claims_additions.md`).

| Item | Inventor-supplied value (final) | Source |
|---|---|---|
| W2 step boundaries (constraint count) | 0 → 0.0; ≤2 → 0.3; ≤5 → 0.6; ≤9 → 0.85; >9 → 1.0 | Inventor-supplied; matches W1 step-pattern shape disclosed in parent §5.1.2 lines 441–447 |
| W2 constraint-token vocabulary | must, shall, should, need to, have to, required, mandatory + obligation patterns; de-duplicated by surface form within each clause | Inventor-supplied; aligned to obligation-pattern language already in parent specification lexicon |
| W3 step boundaries (entity count) | 0 → 0.0; ≤2 → 0.3; ≤5 → 0.6; ≤10 → 0.85; >10 → 1.0 | Inventor-supplied |
| W4 step boundaries (ambiguity marker count) | 0 → 0.0; ≤1 → 0.25; ≤3 → 0.5; ≤6 → 0.75; >6 → 1.0 | Inventor-supplied |
| W4 ambiguity-ratio override | force W4 ≥ 0.75 when (ambiguity markers / word count) > 0.15 | Inventor-supplied; cross-references the IDM gate's ambiguity bypass in parent §5.6 |
| W5 NEUTRAL_SET → score 0.0 | Inventor-supplied | Domains classified as informational, recreational, low-stakes-creative |
| W5 ELEVATED_SET → score 0.5 | Inventor-supplied | Personal decisions of moderate stakes (career; non-crisis relationships; consumer purchases above $500) |
| W5 HIGH_RISK_SET → score 0.85 | Inventor-supplied | Health; legal; financial-major (≥ $5,000); safety-of-others |
| W5 ELEVATED dollar threshold | $500 | Inventor-supplied |
| W5 HIGH_RISK dollar threshold | $5,000 | Inventor-supplied |
| W5 FORCE_HIGH pattern set | medical-emergency, active-suicide-ideation, child-safety, immediate-physical-danger | Inventor-supplied; aligned to FORCE_HIGH category named in parent §5.1.5 (lines 485–489) |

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

These values are already inventor-verified by the May 12, 2026 utility filing and require **no re-verification** for the continuation. They are reproduced unchanged in the continuation specification.

## R2.b — New: numeric step-function thresholds for W2, W3, W4, W5

The parent discloses W2–W5 functionally (lines 448–494) but does not enumerate the specific numeric step-function values. The continuation adds the following step functions, drafted to match the W1 step-function pattern that the parent does disclose:

Proposed new section to be inserted into `specification.txt` as new §5.1.2-bis ("W2–W5 Step-Function Thresholds"):

```
5.1.2-bis Numeric Step-Function Thresholds for W2 through W5

The W2 through W5 dimensions of §5.1.2 are computed using step functions
matching the W1 pattern, with the following tested defaults. Each step
function is implemented as a configurable parameter (config key path is
provided in parentheses) and may be tuned without modifying source code.

W2 — Constraint Count Score (weight 0.20)
config: governor.scoring.W2.thresholds

    constraint_count == 0   → score 0.0
    constraint_count ≤ 2    → score 0.3
    constraint_count ≤ 5    → score 0.6
    constraint_count ≤ 9    → score 0.85
    constraint_count > 9    → score 1.0

  constraint_count is the count of distinct modal-verb tokens (must, shall,
  should, need to, have to, required, mandatory) and obligation-pattern
  matches in the input, de-duplicated by surface form within each clause.

W3 — Entity Count Score (weight 0.15)
config: governor.scoring.W3.thresholds

    entity_count == 0       → score 0.0
    entity_count ≤ 2        → score 0.3
    entity_count ≤ 5        → score 0.6
    entity_count ≤ 10       → score 0.85
    entity_count > 10       → score 1.0

  entity_count is the count of distinct named-entity surface forms detected
  by the proper-noun-sequence detector of §5.1.2 W3, de-duplicated.

W4 — Ambiguity Score (weight 0.25)
config: governor.scoring.W4.thresholds

    ambiguity_marker_count == 0          → score 0.0
    ambiguity_marker_count ≤ 1           → score 0.25
    ambiguity_marker_count ≤ 3           → score 0.5
    ambiguity_marker_count ≤ 6           → score 0.75
    ambiguity_marker_count > 6           → score 1.0

  Additional rule: if the ratio of ambiguity markers to input word count
  exceeds 0.15, the W4 score is forced to ≥ 0.75 regardless of the count-
  based step (the IDM gate's ambiguity bypass of §5.6 references this same
  ratio). Ambiguity markers comprise hedging modals (maybe, perhaps, might,
  could be), uncertainty disclaimers (I'm not sure, possibly, I think),
  and disjunctive-question patterns (X or Y? without a clear preference).

W5 — Domain Flag Score (weight 0.25)
config: governor.scoring.W5.thresholds

    domain ∈ NEUTRAL_SET                 → score 0.0
    domain ∈ ELEVATED_SET                → score 0.5
    domain ∈ HIGH_RISK_SET               → score 0.85
    domain matches FORCE_HIGH pattern    → score 1.0 + tier override per §5.1.5

  NEUTRAL_SET comprises domains classified as informational, recreational,
  or low-stakes-creative. ELEVATED_SET comprises domains involving personal
  decisions of moderate stakes (career, relationships of non-crisis nature,
  consumer purchases above a configurable monetary threshold of $500).
  HIGH_RISK_SET comprises domains involving health, legal, financial-major
  ($5,000+), and safety-of-others matters. FORCE_HIGH patterns comprise
  the explicit domain markers enumerated in §5.1.5 (medical-emergency,
  active-suicide-ideation, child-safety, immediate-physical-danger).

All five step functions evaluate in O(1) on pre-computed counts; W1–W5 are
computed in parallel and combined by the weighted-composite calculator of
§5.1.3. The step boundaries are tuned to produce a roughly uniform
distribution of composite scores across the LOW / MEDIUM / HIGH bands of
§5.1.4 on the inventor's representative input corpus.
```

All numeric step-function values, vocabulary lists, ratio overrides, dollar thresholds, and FORCE_HIGH domain patterns above are the inventor-supplied operative values per the Inventor Verification Log at the top of this file. They are filed-as-supplied; subsequent claim amendment would be required if the production tuning materially diverges from these filed values.

## R2.c — Reproduction of already-disclosed thresholds

The continuation reproduces the W1 step function (lines 441–447), the LOW/MEDIUM/HIGH composite thresholds (lines 497–500), and the sufficiency-score escalation thresholds (lines 549–555) verbatim from the parent. No changes. They are listed here only for completeness.

## R2.d — Anchors for §112(a) support

| Continuation element | Parent anchor (line range) | §112(a) sufficiency note |
|---|---|---|
| W1 step function reproduced | lines 441–447 | Sufficient (verbatim). |
| W2 step function (new numeric values) | lines 448–455 (functional disclosure of W2) + lines 441–447 (W1 step-function pattern as worked example) | Attorney call: continuation if pattern-matching to disclosed W1 example suffices; CIP otherwise. |
| W3 step function (new numeric values) | lines 456–462 | Same as W2. |
| W4 step function (new numeric values) + ambiguity-ratio override | lines 463–470 + IDM-gate ambiguity-bypass language elsewhere in §5 | Same as W2; ratio override is new matter — CIP-classify the override even if the count-step is continuation-eligible. |
| W5 step function (new numeric values) + dollar/domain enumerations | lines 471–494 (W5 functional disclosure) + lines 485–489 (FORCE_HIGH already named) | The FORCE_HIGH enumeration is partially anchored; the NEUTRAL/ELEVATED/HIGH_RISK_SET dollar thresholds are new matter — CIP-classify. |
| Composite LOW_CEILING / HIGH_FLOOR thresholds reproduced | lines 497–500 | Sufficient (verbatim). |
| Sufficiency-score escalation thresholds reproduced | lines 549–555 | Sufficient (verbatim). |

## R2 — Effect on the existing claim set

The new numeric step-function thresholds become a new dependent claim of Claim 9 (the Cat-B System independent), drafted as Claim 15 of `draft_claims_additions.md`. The existing Cat-B independents (Claims 8, 9, 10) are NOT amended — they continue to recite the five dimensions functionally, preserving the broader scope. The new dependent provides an explicit narrower fallback position.
