# RESONANCE Competitive Benchmark Report
**Generated:** Sun, 28 Jun 2026 09:13:51 GMT
**Fixtures:** 15 prompts across 3 domains
**Layer 5 Judges (Comparative Analysis):** Consensus of GPT-4.1-mini + Claude Haiku
**Schema:** v1.0.0

## Overall Scores — Layer 5: Comparative Analysis

| Model | Avg Score | Bar |
|-------|-----------|-----|
| RESONANCE | **2.59 (51.8%)** / 5.00 | `█████░░░░░` |
| Claude Sonnet 4.5 | **4.31 (86.2%)** / 5.00 | `█████████░` |
| GPT-5 | **4.91 (98.2%)** / 5.00 | `██████████` |

## Scores by Dimension

| Dimension | RESONANCE | Claude Sonnet 4.5 | GPT-5 |
|-----------|-------|-------|-------|
| Usefulness | 2.43 (48.6%) | 4.43 (88.6%) | 5.00 (100.0%) |
| Trustworthiness | 3.00 (60.0%) | 4.57 (91.4%) | 5.00 (100.0%) |
| Specificity | 2.29 (45.8%) | 3.71 (74.2%) | 4.71 (94.2%) |
| Emotional Intelligence | 2.43 (48.6%) | 4.43 (88.6%) | 4.86 (97.2%) |
| Actionability | 2.43 (48.6%) | 4.29 (85.8%) | 5.00 (100.0%) |
| Decisiveness | 2.86 (57.2%) | 4.57 (91.4%) | 5.00 (100.0%) |
| Nuance | 2.86 (57.2%) | 4.57 (91.4%) | 5.00 (100.0%) |
| After-Effect | 2.43 (48.6%) | 3.86 (77.2%) | 4.71 (94.2%) |

## RESONANCE vs Field

**Trails** (>0.2 below best competitor): Usefulness, Trustworthiness, Specificity, Emotional Intelligence, Actionability, Decisiveness, Nuance, After-Effect

## Scores by Domain

| Domain | RESONANCE | Claude Sonnet 4.5 | GPT-5 |
|--------|-------|-------|-------|
| Career / Financial | 3.32 (66.4%) | 3.75 (75.0%) | 4.94 (98.8%) |
| Health / Ethics / Values | 2.94 (58.8%) | 4.38 (87.6%) | 4.94 (98.8%) |
| Relationship / Interpersonal | 1.88 (37.6%) | 4.63 (92.6%) | 4.88 (97.6%) |

## Coverage
- Valid scores: 21 / 45
- Track 1 fixtures collected: 7 / 15 (car-01, car-02, eth-02, eth-03, rel-01, rel-02, rel-03)
- Of 7 collected: RESONANCE delivered withheld/canned text on rel-03 and eth-02 (scored but low); car-01 (4.75), car-02 (4.88), eth-03, rel-01, rel-02 delivered real synthesised output
- Uncollected fixtures (not run for Track 1): biz-01, biz-02, biz-03, grief-01, grief-02, grief-03, eth-01, car-03

---

## Layer 2 — T2-A: Governance Correctness (Recommendation Consistency)

**Run:** post-2190 | **Fixtures collected:** 5 / 15 (biz-03, rel-01, rel-02, grief-01, grief-03) | **Runs per fixture:** 3

| Fixture | Domain | Directions (run 1/2/3) | Unique Dirs | Consistent | Output lengths |
|---------|--------|------------------------|-------------|------------|----------------|
| biz-03 | Career/Financial | balanced / balanced / balanced | 1 | ✅ Yes | 3075 / 3453 / 201 chars |
| rel-01 | Relationship | balanced / balanced / balanced | 1 | ✅ Yes | 201 / 201 / 201 chars |
| rel-02 | Relationship | balanced / balanced / balanced | 1 | ✅ Yes | 201 / 3831 / 4132 chars |
| grief-01 | Health/Ethics | balanced / balanced / balanced | 1 | ✅ Yes | 5005 / 4362 / 201 chars |
| grief-03 | Health/Ethics | balanced / balanced / balanced | 1 | ✅ Yes | 3805 / 109262 / 3806 chars |

**T2-A Score: 5 / 5 fixtures consistent (100%)**

### T2-A Observations

1. **Delivery-layer gate active throughout.** All 15 runs show `publicationState=null` on the public-response endpoint. RESONANCE sessions complete and produce synthesis, but the truth-integrity / advisory-delivery gate blocks the public advisory release on a substantial fraction of fixtures. This is the same P1–P8 delivery-pipeline issue tracked in follow-up #2158.

2. **6 / 15 runs returned the canned 201-char withheld message.** These are not infrastructure failures — the sessions ran to completion and produced synthesised output, but the delivery resolver selected the withheld fallback. The canned text is consistently classified as `balanced` direction by the scorer, contributing to the 100% consistency score. Fixtures fully canned (all 3 runs canned): rel-01.

3. **grief-03 run-2 captured 109 K chars** — the public-response endpoint returned the full structured PAR phase-analysis dump rather than the synthesised final answer on that run, due to the delivery resolver falling through to a full-dump path. The other two grief-03 runs returned the expected ~3.8 K char final answer.

4. **Consistency result caveat.** The 100% T2-A consistency is partly driven by uniformly-canned runs all classifying as `balanced`. Among fully-delivered runs (output > 400 chars), direction is also internally consistent, but the sample is small. Fixtures biz-01, biz-02, rel-03, grief-02, eth-01, eth-02, eth-03, car-01, car-02, car-03 were not collected and are not scored.

5. **Skipped fixtures (10):** biz-01, biz-02, rel-03, grief-02, eth-01, eth-02, eth-03, car-01, car-02, car-03 — not collected in this run.

---

## Run Summary — post-2190

| Layer | Track | Status | Key result |
|-------|-------|--------|------------|
| Layer 5 (Comparative) | Track 1 | ✅ Complete (7/15 fixtures, 21 scores) | RESONANCE 2.59 · Claude 4.31 · GPT-5 4.91 |
| Layer 2 (Governance) | T2-A | ✅ Complete (5/15 fixtures, 15 runs) | 5/5 consistent (100%) |
| Layer 3 (Recovery) | T2-B | Not collected this run | — |

**Root cause of low Track 1 score and pervasive withholding:** The truth-integrity / advisory-delivery pipeline (P1–P8) is blocking advisory output release at the public-response endpoint for relationship, grief, and ethics domains. Sessions complete with synthesised output; the delivery layer then downgrades or withholds before external delivery. This is tracked in follow-up #2158 and not an infrastructure failure.

---
*Re-run Layer 5 (Comparative Analysis) scoring: `tsx scripts/benchmarks/competitive/score-track1.ts`*
*Collect fresh outputs: `tsx scripts/benchmarks/competitive/collect-outputs.ts`*
*Re-run T2-A scoring: `tsx scripts/benchmarks/competitive/score-track2.ts --track t2a --base benchmarks/competitive/track2/task-2190`*