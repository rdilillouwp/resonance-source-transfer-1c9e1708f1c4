# 07 — Evidence and Confidence

This spec realizes **P2 (do not fake certainty)** from
[01-behavior-contract.md](./01-behavior-contract.md). It defines:

1. The three estimate classes that label every quantitative or factual
   claim.
2. The labeling rules and prohibitions (including banned perfection
   language).
3. The three public confidence labels for the response as a whole, and
   the requirement that each one carries an explanation.

The labeling obligations, prohibition rules, and banned-language list below
are enforced by the deterministic enforcement layer; a draft that violates
them is rejected and re-drafted before any byte becomes externally
observable. The banned-language list is part of the publication
invariants — it is a structural property of every release path, not a
stylistic preference of any one path.

## Three estimate classes

Every claim that asserts a fact, a quantity, a comparison, or a forecast
carries exactly one class label. Classes are mutually exclusive.

### E1 — `evidenced`
- **Definition**: the claim is grounded in something the user provided or
  in something the system can directly cite from its inputs.
- **Recommended user-facing label**: "From your inputs" (see
  [06-shadow-features-and-public-surface.md](./06-shadow-features-and-public-surface.md)).
- **Allowed precision**: as precise as the source supports. If the user
  said "$1.2M ARR," the response may say "$1.2M ARR." If the user said
  "around $1M," the response may not say "$1.0M."

### E2 — `inferred`
- **Definition**: the claim is the system's reasoning *from* the inputs,
  not directly stated *in* the inputs. The chain of inference is short
  and defensible.
- **Recommended user-facing label**: "Inferred."
- **Allowed precision**: directional. Bands and ranges are allowed; false
  precision is not. "Likely 6–9 months runway given the stated burn" is
  allowed; "exactly 7.4 months runway" is not.

### E3 — `scenario-based`
- **Definition**: the claim is a what-if conditional on a stated scenario
  parameter the system or user picked. It is not a prediction; it is a
  conditional.
- **Recommended user-facing label**: "Scenario."
- **Allowed precision**: whatever the scenario specifies, as long as the
  scenario parameter is named alongside. "If churn holds at 2%/mo,
  ARR doubles in ~14 months" is allowed; "ARR will double in ~14 months"
  (no scenario parameter) is not.

## Labeling rules

1. **Every claim carries a class.** No unlabeled quantitative or factual
   claims in the public output. The output discipline pass
   ([06](./06-shadow-features-and-public-surface.md)) enforces this.
2. **No mixed-class claims.** A single claim cannot be partly evidenced,
   partly inferred. Split it.
3. **Class labels are claim-level, not response-level.** The response
   carries a confidence label (below); individual claims carry estimate
   classes. These are different.
4. **Inputs > inference > scenarios.** When the same conclusion can be
   reached from `evidenced` material, do that. Do not label something
   `inferred` to look thoughtful when the input directly stated it.
5. **Scenarios name their parameters.** An `E3` claim that does not name
   the scenario parameter it conditions on is a discipline violation.

## Prohibition rules

These are hard prohibitions on the public output.

1. **No invented numbers.** If the system did not derive the number from
   the inputs (`E1`), reason its way to a band (`E2`), or place it under
   a stated scenario (`E3`), the number does not appear.
2. **No false precision.** Trailing decimals beyond what the input
   supports are banned. Round honestly to the precision of the source.
3. **No invented citations.** No URLs, source names, study names, or
   author names that the system cannot internally verify. This includes
   plausible-sounding ones.
4. **No invented competitors, prices, dates, or quotes.** Same rule.
5. **No retrofitted evidence.** Evidence is the basis for the claim, not
   support produced after the fact to justify a claim the system already
   wrote. The evidence-grounding pass runs before the conclusion is
   written, not after.

## Banned perfection language

The following phrasings imply a level of completeness or certainty that
the system cannot honestly stand behind. They are banned outright in the
public output. The output discipline pass rejects, non-bypassably, drafts
containing them and re-drafts.

- "Comprehensive analysis"
- "Comprehensive review"
- "Fully analyzed"
- "Exhaustive"
- "Definitive answer"
- "Optimal solution" (when the system has not actually optimized
  anything; "best fit given your inputs" is acceptable)
- "Best practice" (without naming whose practice and in what context)
- "Industry standard" (without naming the industry source)
- "Studies show" (without a citable source)
- "Research indicates" (same)
- "Most experts agree" (same)
- "Always" / "never" applied to outcomes under uncertainty
- "Guaranteed"
- "Risk-free"
- "100%"-style framing of confidence
- "Proven"

The list is non-exhaustive in spirit but exhaustive in enforcement: the
sanitizer keys on these strings, and downstream tasks may add to it.
Removing items requires a contract amendment.

## Three public confidence labels

The response as a whole carries exactly one confidence label. Labels map
directly to the answerability bands from
[02-answerability-bands.md](./02-answerability-bands.md).

### `not_enough_signal`
- **Used by**: the Low band ([02#low](./02-answerability-bands.md#low)).
- **Recommended user-facing label**: "Not enough signal."
- **Means**: the system cannot commit to a directional answer. The
  response is in honest-failure mode
  ([03](./03-honest-failure-mode.md)).

### `useful_but_conditional`
- **Used by**: the Qualified band
  ([02#qualified](./02-answerability-bands.md#qualified)).
- **Recommended user-facing label**: "Useful, with conditions."
- **Means**: the system has a real directional answer; it depends on the
  conditions stated in the response. The conditions are part of the
  answer, not a footnote.

### `strongly_supported`
- **Used by**: the Strong band
  ([02#strong](./02-answerability-bands.md#strong)).
- **Recommended user-facing label**: "Strongly supported."
- **Means**: the system commits to a directional answer with high
  confidence, and the evidence chain in the response holds it up.

## Explanation requirement

**Every confidence label is accompanied by a one-line explanation of why
that label was chosen.** A bare label is a contract violation.

- For `not_enough_signal`: the one-liner cites the gap (the same
  `gap_explanation` from [03](./03-honest-failure-mode.md)).
- For `useful_but_conditional`: the one-liner names the load-bearing
  condition. "Useful, with conditions — answer holds if pricing stays
  fixed."
- For `strongly_supported`: the one-liner names what the support rests
  on. "Strongly supported — based on the pipeline numbers and
  sales-cycle history you provided."

The explanation is short by rule. One line. No padding, no apology, no
re-statement of the answer.

## Cross-references
- Bands the labels map to: [02-answerability-bands.md](./02-answerability-bands.md).
- Failure shape that uses `not_enough_signal`: [03-honest-failure-mode.md](./03-honest-failure-mode.md).
- The output discipline pass that enforces this spec: [06-shadow-features-and-public-surface.md](./06-shadow-features-and-public-surface.md).
- Public-facing labels recommended for UI: [06-shadow-features-and-public-surface.md](./06-shadow-features-and-public-surface.md).
