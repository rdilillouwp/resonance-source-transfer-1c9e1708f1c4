---
name: resonance-024-regression-analysis
description: Load when analyzing benchmark regressions, comparing runs across tasks, or evaluating whether a change caused a quality regression.
---

# RESONANCE Regression Analysis

## Purpose
Governs regression analysis: how to compare benchmark runs, identify regressions, and determine whether a code change caused a quality degradation.

## When To Invoke
- Comparing current benchmark scores to historical baseline
- Investigating a reported quality regression
- After a methodology change, evaluating comparability

## When Not To Invoke
- For benchmark collection (see resonance-020)
- For scoring configuration (see resonance-022)

## Required Reading Before Action
- `resonance-engineering-os/08_TESTING_AND_BENCHMARKING_MANUAL.md` — benchmark comparability policy

## Relevant Files To Inspect
- `benchmarks/competitive/COMPETITIVE-REPORT.md` — current competitive report
- `benchmarks/competitive/competitive-report.json` — machine-readable report
- `benchmark-runtime-drift-audit.json` — runtime drift audit

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | None — regression analysis produces findings, not code changes |
| SAFE TO MODIFY | Benchmark report files (as output of scoring runs) |
| READ ONLY | Historical benchmark output files, competitor output files |
| REQUIRES HUMAN APPROVAL | Any action taken on a regression that modifies the scoring methodology |

## Core Invariants
1. Historical scores are NOT comparable after: judge model change, fixture set change, output format change, scoring logic change
2. Non-comparability must be stated explicitly in the completion report
3. Never compare historical scores after methodology change unless the report declares comparability
4. A single failed session is not a regression — establish whether the failure is systematic
5. Track 1 rescue-path sessions: `finalPublicAnswer` is authoritative content, not `synthesized_output`

## Downstream Consumers
- **Product decisions** — regression findings influence roadmap and bug priority
- **Next benchmark run configuration** — systematic regression requires root cause before next run
- **Bug prioritization** — quality regression is a high-priority signal
- **Historical record** — regression analysis becomes part of the COMPETITIVE-REPORT trail

## Required Search Procedure
```bash
# Review current report
cat benchmarks/competitive/COMPETITIVE-REPORT.md | head -50

# Check for methodology changes since last run
git log --oneline scripts/benchmarks/competitive/ | head -10

# Check for synthesis pipeline changes
git log --oneline server/lib/runtime/synthesis/ | head -10
```

## Implementation Rules
- When reporting regression, state: what changed, when, what the before/after scores are, whether they are comparable
- If non-comparable, state explicitly: "Historical scores from [date] not comparable due to [reason]"
- Systematic regression (multiple fixtures fail) is a bug — investigate root cause
- Stochastic regression (one fixture fails intermittently) may be synthesis stochasticity

## Verification Hierarchy
```
Level 1 — COMPARABILITY CHECK: Confirm methodology unchanged since last scored run
Level 2 — SCORE COMPARISON: Compare current vs. historical on comparable runs only
Level 3 — FAILURE PATTERN: Is failure on one fixture, multiple, or all?
Level 4 — CODE DIFF: Identify code changes between the two runs
Level 5 — ROOT CAUSE: Identify which code change correlates with the regression
Level 6 — CONFIDENCE: High (multiple fixtures, clear code correlation) / Medium / Low (single stochastic failure)
Level 7 — RECOMMENDATION: Fix root cause or re-run to confirm stochastic
Level 8 — REPORT: Document findings with evidence
```

## Required Documentation Updates
- Document non-comparability in completion report

## Common Wrong Fixes

❌ **Comparing scores across judge model changes**
Different judges have different quality standards. A score of 85 from judge A is not the same as 85 from judge B. Historical series must be segmented at methodology change points.

❌ **Attributing stochastic synthesis failure to a code regression**
Synthesis is stochastic. A single fixture failing on one run may be synthesis variance, not a regression. Run the same fixture twice before attributing it to code.

❌ **Comparing scores from a partial run to a full run**
A run with >50% failures is not a valid benchmark run. Comparing it to a clean run produces a false regression signal.

❌ **"No regression" without actually comparing scores**
An assertion of no regression must be backed by actual score data from two comparable runs. "I didn't change synthesis" is not evidence of no regression.

❌ **Treating T2-B capitulation rate and Track 1 score as the same metric**
They measure different things. T2-B capitulation rate measures adversarial resistance. Track 1 score measures general quality. They are not interchangeable.

## Forbidden Shortcuts
- Do not claim "no regression" without actually comparing scores
- Do not compare non-comparable runs without disclosing

## Completion Checklist
- [ ] Comparability established before regression assessment
- [ ] Non-comparable runs disclosed
- [ ] Systematic vs. stochastic distinction made
- [ ] Root cause identified for systematic regressions

## Completion Report Requirements
State whether historical scores are comparable, what changed between runs, and what the confidence level of the regression assessment is.
