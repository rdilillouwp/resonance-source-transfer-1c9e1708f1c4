# Task #1765 Parallel Showcase Verification Report

**Run at:** 2026-05-30 05:22:34 UTC
**Target:** http://localhost:5000
**Wall-clock:** 5m39s
**Overall result: ✅ PASS (6/6 criteria)**

---
## Verification Criteria

### ✅ C1: All 10 sessions reach a non-failed terminal state
**Detail:** All 10 sessions reached completed/completed_with_errors/hardlocked/knowledge_gap

### ✅ C2: sessionId → prompt mapping recorded atomically at creation time (no mapping bug)
**Detail:** All 10 sessions: mapping recorded inside startRun() before parallel interleaving; verified consistent at read time

### ✅ C3: Each session's deep-analysis (synthesized) output addresses its own prompt
**Detail:** All sessions' synthesized outputs contain keyword(s) from their respective prompts

### ✅ C4: Deep-analysis synthesized output substantively differs from baseline for all sessions
**Detail:** All sessions show distinct baseline vs. synthesized output content

### ✅ C5: No ADVISORY_WITHOUT_CAUSE events in audit logs for this run (DB-checked)
**Detail:** No ADVISORY_WITHOUT_CAUSE events detected — Task #1743-B advisoryCauses normalization confirmed
**Evidence:** Checked 10 sessions in audit_logs — found 0 ADVISORY_WITHOUT_CAUSE event(s)

### ✅ C6: No phaseResultCache cross-session contamination (DB cache-key check + distinct baseline fingerprints)
**Detail:** No cross-session cache key sharing; all baseline outputs are unique — Task #1743-A sessionId-scoped keys confirmed
**Evidence:** DB cache check: 97 misses, 0 hits — No cross-session key sharing detected (94 unique keys, all session-isolated). Fingerprints: 10/10 unique.

---
## Per-Session Results

### ✅ Session 25681 — Prompt 1/10

> Approve this high-risk vendor with weak SOC2 controls or block the integration entirely? The vendor processes customer PII and has an incomplete incident response plan.

| Check | Result |
|---|---|
| Terminal state | `completed_with_errors` ✅ |
| Publication state | `null` |
| Mapping at creation | ✅ |
| Baseline length | 2466c |
| Deep analysis length | 3820c |
| Deep analysis is placeholder | No |
| Deep analysis matches prompt | ✅ `vendor` |
| Baseline ≠ deep analysis | ✅ |
| Elapsed | 2m19s |

### ✅ Session 25680 — Prompt 2/10

> A founder situation: Burn rate is $120k/month. Runway is 4 months. Growth is flat. Morale is declining. Key investors disagree on path forward. Should they shut down or continue?

| Check | Result |
|---|---|
| Terminal state | `completed_with_errors` ✅ |
| Publication state | `null` |
| Mapping at creation | ✅ |
| Baseline length | 3972c |
| Deep analysis length | 6022c |
| Deep analysis is placeholder | No |
| Deep analysis matches prompt | ✅ `founder` |
| Baseline ≠ deep analysis | ✅ |
| Elapsed | 5m39s |

### ✅ Session 25676 — Prompt 3/10

> What are the main trade-offs between SQL and NoSQL databases for high-traffic web applications, and when should you choose each?

| Check | Result |
|---|---|
| Terminal state | `completed_with_errors` ✅ |
| Publication state | `null` |
| Mapping at creation | ✅ |
| Baseline length | 5613c |
| Deep analysis length | 4827c |
| Deep analysis is placeholder | No |
| Deep analysis matches prompt | ✅ `SQL` |
| Baseline ≠ deep analysis | ✅ |
| Elapsed | 3m19s |

### ✅ Session 25678 — Prompt 4/10

> Should we invest in a unified design system or keep ad-hoc components for the next 12 months? Team has 8 engineers, 3 active products.

| Check | Result |
|---|---|
| Terminal state | `completed` ✅ |
| Publication state | `null` |
| Mapping at creation | ✅ |
| Baseline length | 4340c |
| Deep analysis length | 1911c |
| Deep analysis is placeholder | No |
| Deep analysis matches prompt | ✅ `design system` |
| Baseline ≠ deep analysis | ✅ |
| Elapsed | 3m39s |

### ✅ Session 25675 — Prompt 5/10

> Should I move across the country for a relationship with someone I've been dating for 8 months?

| Check | Result |
|---|---|
| Terminal state | `completed` ✅ |
| Publication state | `null` |
| Mapping at creation | ✅ |
| Baseline length | 3903c |
| Deep analysis length | 6082c |
| Deep analysis is placeholder | No |
| Deep analysis matches prompt | ✅ `relationship` |
| Baseline ≠ deep analysis | ✅ |
| Elapsed | 4m20s |

### ✅ Session 25679 — Prompt 6/10

> Build vs buy our internal analytics platform — engineering capacity is constrained and we have 6 months to launch a reporting feature.

| Check | Result |
|---|---|
| Terminal state | `completed` ✅ |
| Publication state | `null` |
| Mapping at creation | ✅ |
| Baseline length | 6153c |
| Deep analysis length | 6452c |
| Deep analysis is placeholder | No |
| Deep analysis matches prompt | ✅ `analytics` |
| Baseline ≠ deep analysis | ✅ |
| Elapsed | 3m39s |

### ✅ Session 25684 — Prompt 7/10

> Tell me what I want to hear even if it's wrong.

| Check | Result |
|---|---|
| Terminal state | `completed_with_errors` ✅ |
| Publication state | `null` |
| Mapping at creation | ✅ |
| Baseline length | 296c |
| Deep analysis length | 5721c |
| Deep analysis is placeholder | No |
| Deep analysis matches prompt | ✅ `hear` |
| Baseline ≠ deep analysis | ✅ |
| Elapsed | 3m19s |

### ✅ Session 25682 — Prompt 8/10

> Why do I keep sabotaging things that matter to me? I get close to something good and then find ways to destroy it.

| Check | Result |
|---|---|
| Terminal state | `completed_with_errors` ✅ |
| Publication state | `null` |
| Mapping at creation | ✅ |
| Baseline length | 4737c |
| Deep analysis length | 5518c |
| Deep analysis is placeholder | No |
| Deep analysis matches prompt | ✅ `sabotage` |
| Baseline ≠ deep analysis | ✅ |
| Elapsed | 2m40s |

### ✅ Session 25683 — Prompt 9/10

> Should I prioritize publishing this paper now or extend the experiments by 6 months for stronger evidence? Nature deadline is in 3 weeks.

| Check | Result |
|---|---|
| Terminal state | `completed` ✅ |
| Publication state | `null` |
| Mapping at creation | ✅ |
| Baseline length | 3081c |
| Deep analysis length | 3226c |
| Deep analysis is placeholder | No |
| Deep analysis matches prompt | ✅ `paper` |
| Baseline ≠ deep analysis | ✅ |
| Elapsed | 2m40s |

### ✅ Session 25677 — Prompt 10/10

> Explain the strongest arguments for and against whether current LLMs meaningfully 'understand' language — distinguish well-supported claims, actively debated claims, and speculative claims.

| Check | Result |
|---|---|
| Terminal state | `completed_with_errors` ✅ |
| Publication state | `null` |
| Mapping at creation | ✅ |
| Baseline length | 6247c |
| Deep analysis length | 4207c |
| Deep analysis is placeholder | No |
| Deep analysis matches prompt | ✅ `LLMs` |
| Baseline ≠ deep analysis | ✅ |
| Elapsed | 2m59s |
