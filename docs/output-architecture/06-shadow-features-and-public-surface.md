# 06 — Shadow Features and Public Surface

This spec realizes **P7 (do not leak internals)** from
[01-behavior-contract.md](./01-behavior-contract.md). It has three jobs:

1. Inventory the twelve internal capabilities the system runs.
2. Define, for each, the **user-visible expression** that capability is
   allowed to take in the output.
3. Enumerate, explicitly, what stays hidden.

The hide / surface split below is enforced by the deterministic enforcement
layer — it is the structural prevention of internal scaffolding artifacts
from becoming externally observable, not a stylistic suggestion. If a
capability's internal name, score, or step ID appears in the public
output, that is a P7 violation rejected before it reaches any
projection-layer surface, regardless of how useful it would be.

## Capability inventory and translation table

Read as: **internal capability** (what the system does) → **user-visible
expression** (what, if anything, the user sees as a result).

| # | Internal capability | User-visible expression |
| --- | --- | --- |
| 1 | **Pre-scan** — fast first-pass read of the prompt for class, named entities, and obvious gaps. | None directly. Effects show up only via routing decisions. |
| 2 | **Assumption extraction** — enumerate the load-bearing assumptions the question depends on. | Surfaces as `conditions` in a Qualified response, as F1 in challenge mode, or as a one-line "this holds if…" note in a Strong response. |
| 3 | **Constraint extraction** — enumerate the user's stated constraints (budget, time, team, irreversibility, etc.). | Cited inside `conditions` and `would_change_if`. Never listed as a standalone "here are your constraints" block. |
| 4 | **Contradiction detection** — find pairs of inputs that cannot both hold. | F4 in challenge mode (`04`); also `failure_mode.gap_type = "contradiction"` when load-bearing. |
| 5 | **Inevitability reasoning** — identify outcomes that are forced by the current inputs regardless of choice. | A single direct claim in the `answer` block, labeled with confidence per `07`. Never framed as "the system has detected an inevitability." |
| 6 | **Self-correction** — internal pass that checks the draft against the contract before emit. | None. Failures cause a re-draft; they never appear in the output. |
| 7 | **Evidence grounding** — link each claim to the input or known-fact basis it rests on. | Realized as the `evidence` field on Qualified and Strong responses, with class labels per `07`. |
| 8 | **Uncertainty detection** — quantify confidence posture per claim. | Realized as the public confidence label (`not_enough_signal` / `useful_but_conditional` / `strongly_supported`) per `07`. |
| 9 | **Scenario testing** — run the conclusion against alternative parameter values. | When it changes the answer, surfaces inside `would_change_if`. When it does not, stays hidden. |
| 10 | **Premise pressure-testing** — try to break the user's frame; see if a different frame fits the inputs better. | Realized as F3 in challenge mode (`04`) when it finds a better frame. Otherwise hidden. |
| 11 | **Insufficiency detection** — decide whether the current depth class can honestly answer. | Drives escalation in `05`. If post-escalation it still fails, routes to honest-failure (`03`). Never named in output. |
| 12 | **Output discipline** — final pass that enforces the band's required fields, the order, the banned-language list, and the no-padding rule. | None directly. The disciplined output *is* its only expression. |

## What stays hidden — explicit list

The user **must never** see any of the following in the output, in any
form, including footers, debug toggles, or "advanced" panels:

- Phase names, phase numbers, internal pipeline step IDs.
- The depth class (C1 / C2 / C3) or any escalation/de-escalation events.
- Internal scores, confidence numerics, or model probabilities. The public
  surface is the three labels in `07`, not numbers.
- Capability names (the twelve in the table above).
- Self-correction iterations, retried drafts, or sanitizer step counts.
- The `failure_mode` schema field names from `03`.
- Model routing labels (which model handled the request).
- Any reference to "the system" or "the pipeline" describing itself.
- "I considered X but rejected it" framing that exposes the deliberation
  trail. The output speaks the conclusion, not the deliberation.
- Counts of how many assumptions / contradictions / scenarios were
  examined. Numbers like "I checked 14 assumptions" are a P7 violation
  even when accurate.

## Translation rule (when in doubt)

Default to hiding. A capability earns a public expression only when:

1. The expression is one of the bands' required fields (`02`), one of the
   challenge forms (`04`), or one of the confidence labels (`07`); **and**
2. The expression names the *content* (the assumption, the gap, the
   condition), not the *capability* (the extractor, the detector, the
   pass).

"Your answer depends on the assumption that pricing is fixed" is allowed.
"My assumption-extraction module identified one load-bearing assumption"
is not.

## UI label recommendations (non-binding)

These are recommended public labels for the frontend task. They live here
as a recommendation, not a final UI spec — see the out-of-scope note in
the task spec.

| Internal concept | Recommended user-facing label |
| --- | --- |
| Confidence: `not_enough_signal` | "Not enough signal" |
| Confidence: `useful_but_conditional` | "Useful, with conditions" |
| Confidence: `strongly_supported` | "Strongly supported" |
| Estimate class: `evidenced` | "From your inputs" |
| Estimate class: `inferred` | "Inferred" |
| Estimate class: `scenario-based` | "Scenario" |
| Honest-failure block 1 | "What I can't conclude" |
| Honest-failure block 2 | "Why" |
| Honest-failure block 3 | "What I'd need" |
| Honest-failure block 4 | "What I can say at lower confidence" |
| Honest-failure block 5 | "Smallest next step" |
| Challenge form F1 (assumption) | "This holds if…" |
| Challenge form F2 (missing variable) | "Before I answer…" |
| Challenge form F3 (frame) | "About the question itself…" |
| Challenge form F4 (contradiction) | "Two of your inputs disagree…" |

## Cross-references
- Principle: [01-behavior-contract.md](./01-behavior-contract.md) (P7).
- Where each capability's output lands: [02-answerability-bands.md](./02-answerability-bands.md), [03-honest-failure-mode.md](./03-honest-failure-mode.md), [04-challenge-mode.md](./04-challenge-mode.md), [07-evidence-and-confidence.md](./07-evidence-and-confidence.md).
- Routing that decides which capabilities run: [05-adaptive-depth.md](./05-adaptive-depth.md).
