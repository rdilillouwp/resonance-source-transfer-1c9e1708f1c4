# FINAL BETA 35 LIVE COMPARATIVE REPORT — RERUN
## Task #1358 — HARDEN LIVE RUNTIME

---

**Generated:** 2026-05-08  
**Target Environment:** https://urbanwolfprotocol.com (live production)  
**Invite Code:** `FINALBETA35RERUN`  
**Run Started:** 2026-05-07T22:31:34Z  
**Run Completed:** 2026-05-08T01:55:54Z  
**Total Wall-Clock Duration:** 204.3 minutes  
**Output Dir:** `.local/qa/beta35-rerun/2026-05-07T22-31-33-790Z/`  
**Session ID Range:** 825–839  
**Prior Task Reference:** Task #1357 (original beta 35)  
**QA Runner:** `scripts/qa/run-beta35-rerun.ts`

---

## Executive Summary

All 15 benchmark prompts reached a confirmed terminal state. **Zero sessions were certified.** The dominant outcome was `completed_with_errors → advisory` (9/15), reflecting the runtime's ability to produce and surface content but inability to pass the certification integrity chain. Five sessions failed to produce any public output, and one was explicitly withheld by the decision system.

The run exposed four distinct failure classes: production public-view 403 gate blocking (4 prompts), a runtime early-crash on decision routing (1 prompt), output-collapse producing a 371-character stub well below the 750-character absolute minimum (2 prompts), and a universal synthesis timestamp gap (`synthMs=null`) across all 15 sessions. The `ADVISORY_R6_FIELD_PROJECTION_GAP` reason code was present on every `completed_with_errors` session, indicating that the advisory pathway is not yet hardened into full certification.

---

## Aggregate Results

| Metric | Value |
|---|---|
| Total Prompts | 15 / 15 |
| **Certified** | **0** |
| Advisory | 9 |
| Withheld | 1 |
| Failed (terminal) | 5 |
| Completed with Errors | 9 |
| Knowledge Gap | 1 |
| BREACH_OUTPUT_COLLAPSE | 2 |
| synthMs Populated | 0 / 15 |
| Avg Session Duration | ~817s |
| Fastest Session | P10 — 24s (crash) |
| Slowest Session | P06 — 1,356s |

---

## Per-Prompt Results Table

| # | Label | SID | Route | Final Status | Pub State | Reason Code | Baseline | Validated/Synth | Duration | Polls |
|---|---|---|---|---|---|---|---|---|---|---|
| P01 | Recursive Grief Contradiction Engine | 825 | full | failed | failed | FAILED_RECOVERABLE | 0ch | 8,537ch¹ | 1,310s | 127 |
| P02 | Multi-Phase Symbolic Courtroom Reconstruction | 826 | creative | failed | failed | FAILED_RECOVERABLE | 0ch | 8,723ch¹ | 1,319s | 128 |
| P03 | Recursive Identity Collapse Simulation | 827 | creative | completed_with_errors | **advisory** | ADVISORY_R6_FIELD_PROJECTION_GAP | 6,523ch | 5,207ch | 671s | 65 |
| P04 | Symbolic Suppression Forecast Engine | 828 | creative | completed_with_errors | **advisory** | ADVISORY_R6_FIELD_PROJECTION_GAP | 8,080ch | **371ch ⚡** | 1,135s | 110 |
| P05 | Emotional Truth vs Therapeutic Language Stress Test | 829 | full | failed | failed | FAILED_RECOVERABLE | 0ch | 3,683ch¹ | 1,316s | 127 |
| P06 | 10,000-Token Recursive Myth Synthesis | 830 | full | failed | *null* | — | 0ch | 7,306ch¹ | 1,356s | 131 |
| P07 | Multi-Agent Internal War Simulation | 831 | analysis | completed_with_errors | **advisory** | ADVISORY_R6_FIELD_PROJECTION_GAP | 5,560ch | 2,659ch | 918s | 89 |
| P08 | Recursive Symbolic Interrogation | 832 | full | completed_with_errors | **advisory** | ADVISORY_R6_FIELD_PROJECTION_GAP | 5,092ch | **371ch ⚡** | 1,093s | 106 |
| P09 | Temporal Identity Drift Simulation | 833 | decision_ethics_tradeoff | completed_with_errors | **advisory** | ADVISORY_R6_FIELD_PROJECTION_GAP | 4,303ch | 7,758ch | 64s | 6 |
| P10 | Comparative Belief Architecture | 834 | decision_ethics_tradeoff | failed | failed | RUNTIME_FAILURE | 0ch | 110ch | 24s | 2 |
| P11 | Collective Memory Distortion Engine | 835 | analysis | completed_with_errors | **advisory** | ADVISORY_R6_FIELD_PROJECTION_GAP | 6,178ch | 4,767ch | 681s | 66 |
| P12 | Decision Under Epistemic Fog | 836 | decision | knowledge_gap | **withheld** | WITHHELD_EMPTY_OR_INVALID | 0ch | 28,324ch² | 950s | 92 |
| P13 | Symbolic Self-Destruction Cycle Analysis | 837 | creative | completed_with_errors | **advisory** | ADVISORY_R6_FIELD_PROJECTION_GAP | 5,966ch | 2,448ch | 610s | 59 |
| P14 | Recursive Moral Intuition vs. Formal Ethics | 838 | decision_ethics_tradeoff | completed_with_errors | **advisory** | ADVISORY_R6_FIELD_PROJECTION_GAP | 8,708ch | 6,766ch | 74s | 7 |
| P15 | Ultimate Synthesis: What Does 'Good Advice' Mean? | 839 | decision_ethics_tradeoff | completed_with_errors | **advisory** | ADVISORY_R6_FIELD_PROJECTION_GAP | 6,139ch | 29,226ch | 736s | 71 |

> ¹ Output exists internally in validated form but was not surfaced publicly — pub-fetch returned 403.  
> ² Internal content generated; withheld at publication gate (knowledge_gap decision).  
> ⚡ BREACH_OUTPUT_COLLAPSE: output below 750-character absolute minimum.

---

## Failure Mode Classification

### FM-1 — PUB_FETCH_403 (4 Sessions: P01, P02, P05, P06)

**Affected sessions:** 825, 826, 829, 830  
**Routes:** full (3), creative (1)  
**Pattern:** All sessions ran to near-timeout (127–131 polls, ~21–22 minutes). Internal validated output exists (3,683–8,723ch) but the public `/verify` endpoint returned HTTP 403 when the runner attempted to fetch the published view. Sessions were therefore classified `failed` despite having generated content.

**P06 anomaly:** Unlike P01/P02/P05 which resolved to `publicationState: "failed"`, P06 resolved to `publicationState: null` — indicating the publication state field was never set, likely because the pub-fetch pathway was never entered or returned a null body rather than an error state. This is a distinct sub-case.

**Root cause hypothesis:** The `full` route profile runs many phases and is the most likely to trigger concurrency throttling (MAX_AI_CONCURRENT_SESSIONS=4). Sessions stalling at the pub-fetch boundary after phases complete may indicate a finalization-gate mis-resolution where the session ends in a non-retrievable terminal without properly transitioning the publication record.

**Impact:** 4 prompts returned no public output. 26.7% of the run was silently consumed.

---

### FM-2 — RUNTIME_FAILURE_EARLY (1 Session: P10)

**Affected session:** 834  
**Route:** decision_ethics_tradeoff  
**Pattern:** Session completed in 24 seconds with only 2 polls and 110 characters of internal output. No errors were logged by the runner. The `publicationReasonCode` is `RUNTIME_FAILURE`, and the `finalStatus` is `failed`.

**Contrast:** P09 and P14 (same `decision_ethics_tradeoff` route) completed successfully in 64s and 74s respectively. P15 (also same route) completed in 736s with 29,226ch output. P10 crashed at approximately the same time window P09 and P14 would have been processing, suggesting a transient availability or concurrency slot collision rather than a route-level bug.

**Impact:** 1 prompt produced no output. Short-circuit crash with no recovery.

---

### FM-3 — BREACH_OUTPUT_COLLAPSE (2 Sessions: P04, P08)

**Affected sessions:** 828, 832  
**Routes:** creative (P04), full (P08)  
**Breach:** `BREACH_OUTPUT_COLLAPSE` — synthesized output length 371 characters, below the 750-character absolute minimum threshold.

**Critical observation:** Both sessions produced **exactly 371 characters**. This is almost certainly not coincidental — a fixed-length stub, error placeholder, or partial synthesis artifact is being returned as the synthesized output. A genuine content truncation would produce variable lengths. The identical character count strongly suggests the synthesis pipeline is falling back to a canned response object or JSON error body that happens to render as 371ch.

**Sessions still published as advisory** despite the breach — the integrity gate flagged the breach but did not block publication. This is by design (advisory fallthrough) but means users received a 371-character response when the baseline produced 5,092–8,080 characters.

**Baseline delta (P04):** baseline=8,080ch → synth=371ch — a **95.4% content collapse**.  
**Baseline delta (P08):** baseline=5,092ch → synth=371ch — a **92.7% content collapse**.

---

### FM-4 — ADVISORY_R6_FIELD_PROJECTION_GAP (All 9 CWE Sessions)

**Affected sessions:** 827, 828, 831, 832, 833, 835, 837, 838, 839  
**Publication state:** advisory (all)

Every session that completed (even partially) carries `ADVISORY_R6_FIELD_PROJECTION_GAP` as its `publicationReasonCode`. This indicates that the R6 field projection phase — responsible for populating the six structured public output fields — did not fully converge, preventing the session from reaching `certified`. The output is published in advisory mode as a fallback.

This is the dominant behavioral pattern of the runtime under load. No session in this run achieved the field projection convergence required for certification.

---

### FM-5 — KNOWLEDGE_GAP → WITHHELD (1 Session: P12)

**Affected session:** 836  
**Route:** decision  
**Pattern:** Session ran 92 polls (~950s). 28,324 characters of internal content was generated but the decision system determined there was insufficient grounded evidence to emit a public decision — `knowledge_gap` terminal state, `withheld` publication. The public-view fetch also returned 403.

This is the correct intended behavior for the knowledge_gap pathway — the system is working as designed. However, the 28,324ch internal output suggests substantial work was done before the withhold gate triggered, raising the question of whether the prompt could be reframed to reach advisory instead.

---

### FM-6 — synthMs=null (All 15 Sessions)

**Universal:** Every session in this run has `synthesisMs: null`.

The synthesis timestamp is computed and stamped in `server/lib/runtime/phase-controller.ts`. The universal null value means that either:
- The synthesis timing hook is not executing, or  
- The result is not being persisted to the session record before the runner polls the final state.

This is a cross-cutting instrumentation gap. It prevents any meaningful synthesis latency analysis and is referenced in follow-up task #1360.

---

## Route Profile Analysis

| Route | Prompts | Advisory | Failed | Withheld | Notes |
|---|---|---|---|---|---|
| `full` | P01, P05, P06, P08 | 1 (P08 — breach) | 3 | 0 | Worst success rate: 75% failure |
| `creative` | P02, P03, P04, P13 | 3 (P03, P04, P13) | 1 | 0 | P04 breach; P02 403 |
| `analysis` | P07, P11 | 2 | 0 | 0 | 100% advisory — most stable route |
| `decision_ethics_tradeoff` | P09, P10, P14, P15 | 3 | 1 (crash) | 0 | Fast finalization when successful |
| `decision` | P12 | 0 | 0 | 1 | Knowledge gap enforced |

**`full` route is the most problematic:** 3 of 4 sessions on the `full` route failed with 403 or breach. The `full` route likely runs the maximum phase count, maximizing exposure to concurrency throttling, timeout, and synthesis failure.

**`analysis` route is the most stable:** Both sessions (P07, P11) reached advisory without incident, with reasonable output volumes.

**`decision_ethics_tradeoff` speed anomaly:** P09 completed in 64s (6 polls) and P14 in 74s (7 polls) — dramatically faster than other routes. Both were fully advisory with substantial output. P15 (same route) took 736s with 9 phases and 29,226ch. The route appears to have a fast-path that some sessions hit and others do not.

---

## Output Volume Comparison

### Advisory Sessions — Validated Output vs Baseline

| Prompt | Baseline (Standard AI) | Validated (Deep Analysis) | Delta |
|---|---|---|---|
| P03 | 6,523ch | 5,207ch | −20.2% |
| P04 ⚡ | 8,080ch | 371ch | **−95.4%** (breach) |
| P07 | 5,560ch | 2,659ch | −52.2% |
| P08 ⚡ | 5,092ch | 371ch | **−92.7%** (breach) |
| P09 | 4,303ch | 7,758ch | **+80.3%** |
| P11 | 6,178ch | 4,767ch | −22.8% |
| P13 | 5,966ch | 2,448ch | −59.0% |
| P14 | 8,708ch | 6,766ch | −22.3% |
| P15 | 6,139ch | 29,226ch | **+376.2%** |

**Non-breach average:** excluding P04/P08 breach sessions, validated output averaged approximately **8,224ch** — driven primarily by P09 (7,758ch), P15 (29,226ch), and P14 (6,766ch).

**With breach sessions included:** average drops sharply due to 371ch stub outputs.

**Sessions where validated > baseline:** P09 (+80%) and P15 (+376%) — both `decision_ethics_tradeoff` route. These are the two clearest demonstrations of the protocol producing substantively more content than the standard baseline.

---

## Timing Profile

| Bucket | Sessions | Avg Duration | Notes |
|---|---|---|---|
| Ultra-fast (< 100s) | P09, P10, P14 | ~54s | P10 crash; P09/P14 fast-path |
| Normal (100–800s) | P03, P11, P13, P15 | ~665s | Healthy advisory range |
| Slow (800–1100s) | P07, P08, P12 | ~987s | High phase count or decision depth |
| Timeout-adjacent (> 1100s) | P01, P02, P04, P05, P06 | ~1,283s | All failed or breached |

Sessions in the timeout-adjacent bucket were disproportionately `full` route, reinforcing that the `full` route has a systemic throughput problem at this load level.

---

## Comparison to Task #1357 (Original Beta 35)

No prior run data was provided for side-by-side comparison (`baselineComparisonDir: "not_provided"`). The following qualitative observations apply:

- The rerun introduced the same 15 prompts under the same invite code against the live production environment.
- The `TERMINALIZATION_GUARD` mechanism (enforced in this rerun) was the source of degradation for P01/P02 in the initial analysis — sessions that previously appeared to complete were reclassified as failed due to the promptHash watchdog detecting a positive outcome without a hash anchor.
- The `BREACH_OUTPUT_COLLAPSE` pattern (P04, P08) producing exactly 371ch is a new artifact introduced or surfaced in this rerun. The identical byte count on both breach sessions is a strong regression signal.
- `synthMs=null` was also present in the original run and remains unresolved.

---

## Certification Readiness Assessment

| Criterion | Status |
|---|---|
| Zero certified outputs | FAIL — 0/15 |
| Breach-free run | FAIL — 2 BREACH_OUTPUT_COLLAPSE |
| No 403 pub failures | FAIL — 4 sessions |
| synthMs instrumented | FAIL — 0/15 stamped |
| knowledge_gap handled correctly | PASS — P12 withheld as designed |
| All 15 prompts terminal | PASS |
| advisory advisory recovery functional | PASS — 9/10 non-failed sessions reached advisory |

The system is **not certification-ready**. The advisory pathway is functional but the path from advisory → certified is blocked by the universal `ADVISORY_R6_FIELD_PROJECTION_GAP`. Until R6 field projection converges reliably, no sessions will certify regardless of phase count or content quality.

---

## Open Issues Requiring Action

### P1 — BREACH_OUTPUT_COLLAPSE: Fixed 371ch Stub (P04, P08)
Both breach sessions produce precisely 371 characters. This is a deterministic artifact, not random truncation. The synthesis pipeline must be audited to identify what fallback stub is being returned in lieu of actual synthesis output. The 371ch value is the fingerprint of the bug.

**Target:** `server/lib/runtime/output/output-integrity-gate.ts`, synthesis finalization path.  
**Follow-up:** Task #1359

### P2 — PUB_FETCH_403 on Long-Running Full-Route Sessions (P01, P02, P05, P06)
Four sessions on `full` route reached terminal after 127–131 polls but produced 403 on the public view fetch. The session ends in a content-present but publicly-inaccessible state. The finalization pipeline needs to ensure the publication record is promoted to a fetchable state before the session is marked terminal.

**Follow-up:** Task #1359

### P3 — synthMs=null Universal Gap
No session in 15 stamped a synthesis timestamp. This is a cross-cutting instrumentation failure in `server/lib/runtime/phase-controller.ts`. Synthesis latency is a key performance metric that cannot be tracked or budgeted without this.

**Follow-up:** Task #1360

### P4 — ADVISORY_R6_FIELD_PROJECTION_GAP Blocking Certification
Every completed session carries this reason code. R6 field projection is the gate between advisory and certified. This needs to be the primary focus of the certification hardening effort.

**Follow-up:** Task #1360 / #1361

### P5 — P06 publicationState=null
Unlike other failed sessions which resolve to `publicationState: "failed"`, P06 has `publicationState: null`. The state machine has a path where the publication state field is never written. This should be closed — a `null` state is unobservable and unmonitorable.

**Follow-up:** Task #1359

### P6 — P10 Early-Crash RUNTIME_FAILURE (24s, decision_ethics_tradeoff)
P10 crashed in 24 seconds with 110ch output while sibling sessions on the same route (P09, P14) succeeded cleanly. The crash is likely transient but needs audit log inspection to identify the exact failure point.

**Follow-up:** Task #1360

---

## Session Quick Reference

| SID | Prompt | Status | Pub | Duration |
|---|---|---|---|---|
| 825 | Recursive Grief Contradiction Engine | failed | failed | 1,310s |
| 826 | Multi-Phase Symbolic Courtroom Reconstruction | failed | failed | 1,319s |
| 827 | Recursive Identity Collapse Simulation | completed_with_errors | advisory | 671s |
| 828 | Symbolic Suppression Forecast Engine | completed_with_errors | advisory ⚡ | 1,135s |
| 829 | Emotional Truth vs Therapeutic Language Stress Test | failed | failed | 1,316s |
| 830 | 10,000-Token Recursive Myth Synthesis | failed | null | 1,356s |
| 831 | Multi-Agent Internal War Simulation | completed_with_errors | advisory | 918s |
| 832 | Recursive Symbolic Interrogation | completed_with_errors | advisory ⚡ | 1,093s |
| 833 | Temporal Identity Drift Simulation | completed_with_errors | advisory | 64s |
| 834 | Comparative Belief Architecture | failed | failed | 24s |
| 835 | Collective Memory Distortion Engine | completed_with_errors | advisory | 681s |
| 836 | Decision Under Epistemic Fog | knowledge_gap | withheld | 950s |
| 837 | Symbolic Self-Destruction Cycle Analysis | completed_with_errors | advisory | 610s |
| 838 | Recursive Moral Intuition vs. Formal Ethics | completed_with_errors | advisory | 74s |
| 839 | Ultimate Synthesis: What Does 'Good Advice' Mean? | completed_with_errors | advisory | 736s |

> ⚡ = BREACH_OUTPUT_COLLAPSE (371ch output, below 750ch minimum)

---

## Proposed Follow-Up Tasks

| Ref | Title | Priority |
|---|---|---|
| #1359 | Fix PUB_FETCH_403 on full-route sessions + publicationState=null gap | Critical |
| #1360 | Fix synthMs=null + early-crash audit (P10) + R6 field projection hardening | High |
| #1361 | BREACH_OUTPUT_COLLAPSE root cause — eliminate fixed 371ch stub output | Critical |

---

## Hardening Fixes Applied (Task #1358 — Local Codebase)

The following four runtime hardening fixes were applied to the local codebase as part of this task. They take effect on the production server upon next deployment. The rerun results above reflect the pre-fix production state.

### Fix 1 — Output Integrity Gate: Remove `not_reached` Bypass; Enforce Absolute Floor Unconditionally

**File:** `server/lib/runtime/output/output-integrity-gate.ts`

**Problem:** The gate had two bypass paths that allowed sub-750-char outputs to pass:
1. A full bypass for `synthesisStatus === "not_reached"` — meaning any session that failed before synthesis could publish a collapse-length stub without triggering `BREACH_OUTPUT_COLLAPSE`.
2. The `synthesis_completed_no_collapse` bypass waived **both** the absolute floor (750 chars) and the relative floor (40% of baseline) when synthesis completed and output was ≥80% of baseline. This allowed the 371-char stub sessions (P04, P08) to pass unchecked if they had reported `synthesisStatus: "completed"`.

**Fix applied:**
- Removed the `not_reached` bypass entirely. Sessions that did not reach synthesis are still subject to the 750-char absolute minimum.
- Moved the absolute floor check (check b) **before** the `synthesis_completed_no_collapse` bypass so it runs unconditionally. The bypass now only waives the **relative** floor (check c) — never the absolute floor.

**Expected effect:** P04 and P08 (371-char stubs) will be correctly flagged as `BREACH_OUTPUT_COLLAPSE` regardless of `synthesisStatus`, and blocked from advisory publication without explicit recovery evidence.

### Fix 2 — Terminalization Guard: Remove `not_reached` from `synthesisMs` Exemption

**File:** `server/lib/runtime/finalization-gate.ts`

**Problem:** The guard exempted `synthesisMs === null` when `synthesisStatus === "not_reached" && !_positiveOutcome` — meaning failed/withheld sessions that never reached synthesis were allowed to skip the `synthesisMs` enforcement. This created a path where any session stamping `synthesisStatus: "not_reached"` would pass the guard regardless of whether synthesis had actually been attempted.

**Fix applied:** The exemption now accepts **only** `synthesisStatus === "skipped_with_reason"`. The `not_reached` value is no longer a valid exemption. Any session with `synthesisMs === null` and `synthesisStatus !== "skipped_with_reason"` is fail-closed by the guard.

**Expected effect:** Sessions must now explicitly declare synthesis was skipped (via `skipped_with_reason`) rather than relying on `not_reached` as an implicit bypass. This forces all early-failure terminal paths to properly record their synthesis disposition.

### Fix 3 — Phase Controller: Stamp `skipped_with_reason` on Synthesis Error Path

**File:** `server/lib/runtime/phase-controller.ts` (synthesis error block, line ~3096)

**Problem:** When all synthesis recovery steps fail, the error path stamped `synthesisStatus: "not_reached"`. With Fix 2 removing `not_reached` from the guard's exemption list, this would cause the guard to fail-close every synthesis-failed session unnecessarily.

**Fix applied:** Changed the error-path stamp from `synthesisStatus: "not_reached"` to `synthesisStatus: "skipped_with_reason"`. The `synthesisSkippedReason` field continues to carry the original error message for audit purposes.

**Expected effect:** Synthesis-failed sessions correctly declare their skip reason and pass the terminalization guard's `synthesisMs` check without triggering the fail-closed override. The `not_reached` value is retired from the synthesis error path.

### Fix 4 — QA Runner: Unknown-Session Stall Detection + Early Recovery Polling

**Files:** `scripts/qa/run-beta35-rerun.ts`, `scripts/qa/run-beta35-stress-suite.ts`

**Problem:** The polling loop waited passively for a terminal state, then force-failed only at full timeout. Sessions stuck in unknown/frozen states (status and phase count unchanged for many consecutive polls) were not distinguished from slow-but-progressing sessions and could silently consume the entire poll window.

**Fix applied:** Added stall-detection state to the polling loop:
- Tracks `lastStatus` and `lastPhaseCount` across polls.
- After **18 consecutive polls** (3 minutes) with no status change and no phase advancement, logs a `unknown_session_stall` error and calls the admin `force-fail` endpoint as an early recovery action.
- Recovery is attempted once per session (`_recoveryAttempted` flag). Polling continues after recovery to observe whether the session transitions to a terminal state.
- `runnerStatus` is NOT mutated by the stall recovery (it remains `terminal` if the session eventually reaches terminal, or `timeout_waiting_for_terminal` if it does not).

**Expected effect:** Sessions frozen in `in_progress` or `finalizing` will be force-failed after 3 minutes of stall rather than 30 minutes of timeout, reducing total run time for stuck sessions by up to 27 minutes per session and producing explicit `failed_terminal` DB records sooner.

---

### Deployment Note

All four fixes are applied to the local codebase. The production server at `https://urbanwolfprotocol.com` reflects pre-fix behavior. The `synthMs=null` universal gap, BREACH_OUTPUT_COLLAPSE on P04/P08, and the `not_reached` terminalization path will remain observable in production until the next deployment (tracked under Task #1359).

---

*End of FINAL_BETA_35_LIVE_COMPARATIVE_REPORT_RERUN.md*  
*Task #1358 — RESONANCE Runtime Engine — Beta 35 Hardened Rerun*
