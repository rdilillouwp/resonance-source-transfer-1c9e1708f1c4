---
name: Track 1 benchmark run identity and 3.15 score provenance
description: How the RESONANCE 3.15 score is computed, which run produced it, and the two-run confusion to avoid in future sessions.
---

## The Jul 20 Full Run (source of 3.15)

`competitive-report.json` generated 2026-07-20T09:36:34Z. Full 15-fixture run. Scores from `benchmarks/competitive/scores/` directory.

3.15 = mean of 8 dimension averages from `track1_by_model_dimension.resonance` in competitive-report.json: (3.20+3.55+2.75+2.75+2.85+4.10+3.35+2.65)/8 = 25.20/8 = 3.15 exactly. NOT the mean of 5 domain averages.

10 fixtures contributed (scored from `deliveredAnswer`). 5 excluded:
- rel-01: session failed (lock contention crash, see below)
- eth-01, grief-01: withheld
- car-02: not collected until Jul 21 (no score file in scores/)
- rel-03: not yet collected at report time

## The Jul 21 Re-Score Run (scores-post-2431/)

Manifest: `track1-20260721153552109`, started 15:35:52, completed 15:37:00. Manifest records `fixture_ids: ["car-01"]` but directory contains 6 RESONANCE score files. Does NOT contribute to 3.15. All 6 RESONANCE scores use `scored_answer_source: "output_legacy"` — see collector schema split below.

**Why:** Never conflate scores-post-2431/ with the source of 3.15.

## Collector Schema Split (Jul 20 vs Jul 21)

Jul 20 collector writes: `deliveredAnswer`, `answerSource`, `execution` block.
Jul 21 collector writes: NONE of those three fields. Both label `collection_protocol_version: "2.0.0"` but schemas differ.

8 output files from Jul 21 (car-01/02, eth-02/03, rel-01/02/03) are missing `deliveredAnswer`. Scorer falls back to `output_legacy`. Does not affect 3.15 (which used Jul 20 scores), but does affect any re-score run using Jul 21 outputs.

## car-02 Output Contamination

Session 33228 (car-02) produced an answer to the car-01 prompt ("people calling this irresponsible", "runway, reversibility, re-entry") instead of the car-02 prompt (promotion/stay-or-leave). Exact classification requires reading session 33228 stored user_input: if it contains car-01 text → WRONG_FIXTURE_SUBMITTED; if car-02 text → SYNTHESIS_PROMPT_CONTAMINATION. Does not affect 3.15 (car-02 not scored in Jul 20 run).

## rel-01 Failure Sequence

Lock contention cascade → 0/12 phases passed → DrizzleQueryError crash → FAILED_TERMINAL → 110-char canned stub written. Watchdog recovery subsequently updated DB to completed_with_errors/advisory. Collector wrote output file at 14:54:16 BEFORE watchdog ran → stale pre-recovery snapshot in file, advisory in DB. Two independent actionable issues: (a) lock contention prevention, (b) collector must verify final session state before writing artifact.

**Why:** Future investigators will see DB=advisory and file=failed for this session and think they contradict. They don't — the file is from before watchdog recovery.
