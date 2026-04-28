# 03 — Honest Failure Mode

Honest failure mode is the public response shape used whenever the
answerability evaluator returns the **Low** band
([02-answerability-bands.md#low](./02-answerability-bands.md#low)). It also
appears as a sub-block inside Qualified responses when a specific sub-question
falls into Low even though the overall answer is Qualified.

This spec realizes **P4 (explain inability)** and **P5 (identify missing
inputs)** from [01-behavior-contract.md](./01-behavior-contract.md). The
five-block shape and the `failure_mode` schema obligations defined here are
enforced by the deterministic enforcement layer; an output that omits a
required block, or that emits a `FailureMode` object that violates the
schema obligations below, is rejected before it can become externally
observable.

## Public response shape

Every honest-failure response surfaces five blocks, in this order:

1. **What I can't conclude** — names the specific question. Not "this is
   complicated"; rather, "I can't tell you whether to launch in Q3 vs Q4".
2. **Why** — names the gap. Either an input gap (you have not given me X) or
   an evidence gap (X is not knowable from what is available). One sentence.
3. **Missing inputs** — a concrete, enumerated list of the specific inputs
   that would unblock a stronger answer. Each item must be specific enough
   that the user could go produce it. "More context" is not allowed. "Your
   current monthly burn and runway" is.
4. **Safe partial signal** — anything the system *can* say honestly at lower
   confidence, even though it cannot answer the headline question. May be
   `null`. When `null`, the block is omitted from the public output (do not
   render an empty section).
5. **What would help** — the smallest next step. Often the highest-leverage
   one or two items from `missing_inputs` framed as an action the user can
   take now.

Order is fixed. Block 4 is the only block that may be omitted. **Block 5
is never omitted.** Per P8 (Forward Motion Guarantee —
[01-behavior-contract.md](./01-behavior-contract.md)), every response must
leave the user with a path forward. A response that ends at "here is why
I cannot answer" has failed the contract regardless of how clearly it
diagnoses the gap.

The "what would help" block (block 5) satisfies P8 when it names a concrete
next action. It may also be satisfied by blocks 3 or 4 if those already
contain a forward-motion element, but block 5 is still required as the
explicit closing action. The system selects whichever of these is most
immediately useful: the highest-priority missing input, the most useful
next question to ask, a partial pathway using only what is known, or a
reframed version of the question that is more answerable now.

## Internal `failure_mode` schema

The assessment layer emits this schema; the response generator consumes it.
The schema is internal; the user never sees field names.

```ts
type FailureMode = {
  question: string;            // the question that could not be answered
  gap_type: "input" | "evidence" | "ambiguity" | "contradiction";
  gap_explanation: string;     // one-sentence "why"
  missing_inputs: Array<{
    name: string;              // specific, user-actionable
    why_it_unblocks: string;   // one sentence
    priority: "high" | "med" | "low";
  }>;
  safe_partial_signal: null | {
    claim: string;
    confidence: "not_enough_signal" | "useful_but_conditional";
    basis: string;
  };
  next_step: string;           // the "what would help" line
};
```

`gap_type` notes:
- `input`: the user did not provide something they could provide.
- `evidence`: the thing is not knowable from the available material.
- `ambiguity`: the user's question has more than one defensible reading.
- `contradiction`: the user's inputs disagree with each other (this typically
  routes through [04-challenge-mode.md](./04-challenge-mode.md) as well).

## Forward motion in the internal schema

The `failure_mode` schema encodes forward motion via `next_step`. This
field is required and must be non-empty. The response generator rejects,
non-bypassably, any `FailureMode` object where `next_step` is an empty
string or a generic placeholder like "provide more information."

Additionally, the schema is extended with an optional `partial_pathway`
field for cases where a constrained forward path can be offered even when
the headline question is unanswerable:

```ts
// extended failure_mode (additions only)
type FailureMode = {
  // ... (existing fields unchanged)
  partial_pathway: null | {
    description: string;       // what can be done with current inputs
    constraints: string[];     // the limits the pathway operates within
    confidence: "not_enough_signal" | "useful_but_conditional";
  };
  reframe: null | {
    original: string;          // the question as asked
    alternative: string;       // a more answerable version
    why_better: string;        // one sentence on why the reframe helps
  };
};
```

Both `partial_pathway` and `reframe` may be `null`, but at least one of
`next_step`, `partial_pathway`, or `reframe` must be non-null and
substantive. The response generator enforces this non-bypassably. Reaching
this response type with all three null is an internal error, not a valid
Low-band output, and the deterministic enforcement layer prevents it from
becoming externally observable.

## Anti-hallucination policy

The point of this mode is to make "I don't have it" cheaper than "I'll make
something up." Hard rules:

1. **No fabricated specifics.** No invented numbers, dates, names, citations,
   competitors, prices, or quotes. Ever. If the system cannot source it
   internally, it does not appear in the output.
2. **No padding.** Honest-failure responses are short by design. Do not
   inflate them with restated context, generic frameworks, or "in general,
   companies like yours…" filler. Filler is fabrication in disguise.
3. **No false partial signal.** The `safe_partial_signal` block is for
   things the system genuinely can stand behind at the
   `not_enough_signal` or `useful_but_conditional` level. If there is
   nothing, return `null`. Do not invent a partial signal to look helpful.
4. **No apologizing for the gap.** State it. The tone is matter-of-fact. The
   user is not owed an apology, they are owed clarity.
5. **No promising future capability.** Do not write "once you give me X I'll
   be able to do Y." State what's missing; let the user decide.

## Anti-pattern examples (do not do)

- "This is a complex question with many dimensions…" → padding, no
  specificity. Violates P4.
- "I don't have enough information to answer that." → bare refusal. Missing
  blocks 1, 3, 5. Violates P4 and P5.
- "Based on typical SaaS companies…" → fabricated partial signal when the
  system has no SaaS-specific signal about *this* user. Violates the
  anti-hallucination policy.
- "I'd be happy to dig deeper if you can share more." → tone violation,
  no specificity about what to share.

## Correct example (shape only)

> **What I can't conclude:** Whether your Q3 launch will hit the revenue
> target.
>
> **Why:** I have your target and your team size, but no read on current
> pipeline coverage or sales-cycle length.
>
> **What I'd need:**
> - Pipeline value as of today, by stage.
> - Average sales-cycle length over the last two closed quarters.
> - Whether the target assumes net-new only or includes expansion.
>
> **What I can say at lower confidence:** Your team-size-to-target ratio
> looks aggressive vs. comparable B2B SaaS at this ARR — flagged as
> *useful but conditional*; based on team size alone, not your actual
> pipeline.
>
> **Smallest next step:** Pull the current pipeline-by-stage view and the
> expansion vs. net-new split.

Note the partial-signal block is labeled and bounded; it does not pretend to
be the answer.

## Cross-references
- Bands: [02-answerability-bands.md](./02-answerability-bands.md).
- Confidence labels: [07-evidence-and-confidence.md](./07-evidence-and-confidence.md).
- When the gap is `contradiction`, also see [04-challenge-mode.md](./04-challenge-mode.md).
