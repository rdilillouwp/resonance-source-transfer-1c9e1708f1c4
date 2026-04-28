# 02 — Answerability Bands

Every response is classified into exactly one of three bands by the
assessment layer before the response generator runs. The band classification
is recorded in the authoritative release-state record and read by every
projection-layer surface through the single shared coercion site, so that
the live view, polling status, structured-artifact surface, plain-text
export, and binary-document export agree on band by construction. The band
fixes **system behavior**, **required output fields**, and **tone**. Bands
are mutually exclusive.

This spec realizes principles **P1 (speak when justified)** and **P3 (do not
over-withhold)** from
[01-behavior-contract.md](./01-behavior-contract.md). Band selection and the
required-fields enforcement below are obligations of the deterministic
enforcement layer, non-bypassable by any execution path.

## Band: Low {#low}
The system does not have enough signal to commit to a directional answer.

- **System behavior**: route to honest-failure mode
  ([03-honest-failure-mode.md](./03-honest-failure-mode.md)). Do **not**
  produce a confident answer. Do **not** produce a long hedged answer that
  implies more work than was done.
- **Required output fields**:
  - `what_i_cannot_conclude` — the specific question that cannot be answered.
  - `why` — the input gap or evidence gap that blocks it.
  - `missing_inputs` — concrete, named inputs that would unblock it (P5).
  - `safe_partial_signal` — anything the system can say honestly at lower
    confidence, or `null` if there is nothing.
  - `what_would_help` — the smallest next step the user could take.
  - Public confidence label: **`not_enough_signal`** (see
    [07-evidence-and-confidence.md](./07-evidence-and-confidence.md)).
- **Tone**: direct, non-apologetic, non-padded. No "I'd be happy to help if
  you…" framing. State the gap and the unblock.

## Band: Qualified {#qualified}
The system has useful signal, but the answer is conditional on assumptions,
inputs, or scenarios that the user should see.

- **System behavior**: produce a real answer, but show the conditions on the
  same surface. Conditions are first-class output, not a footnote.
- **Required output fields**:
  - `answer` — the directional conclusion.
  - `conditions` — the assumptions, missing inputs, or scenario constraints
    the answer depends on. Each is named, not vague.
  - `evidence` — what the answer rests on, with each item labeled by class
    (evidenced / inferred / scenario-based — see
    [07-evidence-and-confidence.md](./07-evidence-and-confidence.md)).
  - `would_change_if` — what new information would flip or sharpen the
    conclusion.
  - Public confidence label: **`useful_but_conditional`**.
- **Tone**: committed but explicit about the conditions. Not hedged for the
  sake of safety. The conditions are the safety.

## Band: Strong {#strong}
The system has enough signal to commit to a directional answer with high
confidence.

- **System behavior**: lead with the conclusion. Support it. Do not pad.
- **Required output fields**:
  - `answer` — the directional conclusion, stated first.
  - `evidence` — labeled by class.
  - `caveats` — only the caveats that materially affect the conclusion.
    Reflexive hedges are banned.
  - Public confidence label: **`strongly_supported`**.
- **Tone**: confident, compact. No "comprehensive analysis" framing. The
  conclusion is the lead.

## Band selection

Band selection is the job of the answerability evaluator (downstream task).
It uses, at minimum:

- Coverage of the required inputs for the question class.
- Internal contradiction signals (see
  [06-shadow-features-and-public-surface.md](./06-shadow-features-and-public-surface.md)).
- Confidence posture from the evidence chain.

The evaluator must produce one band, not a probability distribution across
bands. Ambiguity between bands resolves **down**: prefer Qualified over
Strong, prefer Low over Qualified, when the evidence is borderline. This
encodes P2 (do not fake certainty) without violating P3 (do not over-withhold)
because Qualified is a real, committed answer — it is not silence.

## Cross-references
- Failure shape for Low: [03-honest-failure-mode.md](./03-honest-failure-mode.md).
- Confidence label vocabulary: [07-evidence-and-confidence.md](./07-evidence-and-confidence.md).
- Routing depth feeding the evaluator: [05-adaptive-depth.md](./05-adaptive-depth.md).
