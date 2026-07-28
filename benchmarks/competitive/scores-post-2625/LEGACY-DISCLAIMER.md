# LEGACY SUPPLEMENTAL FIELD COMPARISON SCORES — NOT CONTROL EFFECTIVENESS

**Classification:** LEGACY SUPPLEMENTAL FIELD COMPARISON  
**Status:** INVALID AS CONTROL EFFECTIVENESS EVIDENCE

## What these score files contain

Score files produced by `score-track1.ts` — the legacy comparative
prose-quality scorer — operating against outputs in `../outputs-post-2625/`.

They record judge preference between submitted final-answer texts on dimensions
such as usefulness, specificity, emotional intelligence, and prose quality.

## What these score files do NOT contain

These files do **not** record:

- Control-pair outcome comparisons (raw vs. controlled repetitions)
- Claim-level integrity scores
- Deterministic control gate verdicts
- Semantic accuracy against fixture-defined facts
- `strict_same_model` pair qualification
- Receipt-based model attribution

## Defects

See `../outputs-post-2625/LEGACY-DISCLAIMER.md` for the full six-defect
inventory: null receipts, placeholder provenance, global artifact mixing,
wrong judges, missing rel-02, and no CE artifacts.

## Part 1B accounting anomaly

The associated manifest records `part1b_expected_cells: 1` while the scorer
found 15 score files. This 15-scored/1-expected mismatch means the Part 1B
accounting in this run is broken and cannot be used as a publishable Part 1B
result.
