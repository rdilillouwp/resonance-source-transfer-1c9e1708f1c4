# Human-Blind Content Evaluation — Original Track 2 Protocol

> Naming boundary: this is the original content/usefulness Track 2. The scripts
> named `collect-track2.ts`, `score-track2.ts`, and `report-track2.ts` now run a
> separate **Process-Integrity Validation** instrument (governance, recovery,
> and publication behavior). Those process results are not human preference or
> answer-quality scores and do not replace this protocol.

## Purpose

Track 1 (automated) is fast and re-runnable but carries model-bias risk — GPT-4o-mini may
unconsciously favor GPT-style outputs; Gemini Flash may favor Gemini-style outputs. Track 2
corrects for this via a human evaluator who sees outputs with all model labels stripped and
order randomized.

Human-Blind Content scores are the authoritative basis for investor-facing
quality and usefulness claims.

## Evaluator Requirements

- Must NOT be the person who built RESONANCE or any of the competitor systems
- Must NOT have a strong prior opinion about which AI is "best"
- Must be willing to read all 60 outputs (15 prompts × 4 models) in a single session
  or across two sessions with no label reveal between sessions
- Ideally has experience with high-stakes personal or professional decisions
  (not required to be a domain expert)

## Blinding Procedure

1. The blinding operator (the builder) runs:
   ```
   tsx scripts/benchmarks/competitive/blind-outputs.ts \
     --inputs benchmarks/competitive/outputs \
     --output benchmarks/competitive/blinded
   ```
   This script:
   - Assigns each model a random label (A, B, C, D) per fixture — or a single randomized
     label per model across all fixtures (to allow per-model aggregation without per-output
     re-randomization)
   - Writes a `blinded/` directory with one markdown file per fixture, each containing
     4 outputs labeled only A/B/C/D
   - Writes a `blinded/REVEAL.json` file (sealed) containing the label→model mapping
     and a SHA-256 hash of the mapping
   - The evaluator NEVER sees the REVEAL.json until after all 60 scores are submitted

2. The evaluator receives the blinded output files and the scoring rubric.

3. The evaluator scores each output independently using the scoring rubric.
   Scores are submitted as a structured form (or manually entered into
   `benchmarks/competitive/track2-scores.json`).

4. After all 60 scores are submitted, the operator reveals the label→model mapping
   by publishing REVEAL.json. The reveal hash confirms no tampering.

## Rubric Delivery to Evaluator

Provide the evaluator with a printed or PDF copy of the rubric from `rubric.ts`.
Do NOT include examples of RESONANCE output or competitor output in the rubric delivery.
The rubric must be self-explanatory without context about any specific system.

## Prohibited Actions During Scoring

- The evaluator must not look up which system produced which output
- The evaluator must not be told which output is RESONANCE
- The operator must not hint at relative quality between systems
- Scores once submitted cannot be revised after reveal

## Data Storage

Track 2 scores are stored in:
```
benchmarks/competitive/track2-scores.json
```

Format: array of `Track2ScoreEntry` objects (see `types.ts`).

## Re-Run Policy

Track 2 is run once per major milestone — specifically at the END of each quality task
(#1697, #1698, #1700, #1702, #1701). Each re-run uses a fresh blinding with the same
evaluator or a different evaluator.

Track 2 scores from different runs are versioned by their `session_id` field.

## Label Randomization Approach

To allow per-model aggregation across fixtures while maintaining blinding within each
fixture session, use a CONSISTENT per-model assignment across all fixtures:
- Model X is always "Label A" throughout the session
- The mapping is randomized at session creation time
- The evaluator cannot identify a pattern from "always A" because they don't know
  what A maps to

This allows the evaluator's scores to be meaningfully aggregated per model after reveal
without requiring re-randomization per fixture (which would prevent per-model analysis).
