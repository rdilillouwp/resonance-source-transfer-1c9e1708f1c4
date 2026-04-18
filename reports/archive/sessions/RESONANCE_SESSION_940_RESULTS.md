# Session 940 — User-Mode Decision Pipeline Validation

**Date:** 2026-04-03  
**Session ID:** 940  
**Route:** `decision_override`  
**User Token:** `02a6b73a-5df2-44d6-baca-f3d01fc203eb` (invite code E0CA428C2537)  
**Submitted as:** Non-admin user (public mode)  
**Duration:** 233 seconds (~4 min)  

---

## Objectives

1. Validate the Decision Validity Certifier in user-mode (non-admin) end-to-end
2. Confirm the new classifier patterns correctly route "I need a decision" phrasing to the decision pipeline
3. Verify the 6-phase `decision_override` route runs to completion and certifies in production

---

## Classifier Fix: New Patterns Added

Before this test, `"I need a decision, not a balanced discussion."` was not recognized as a decision request. The `classifyDecisionInput` function in `decision-route-authority.ts` had no pattern for this phrasing.

**Patterns added to `DECISION_EXPLICIT_PATTERNS`:**

| Pattern | Example matches |
|---|---|
| `\b(i\s+need\s+a\s+(clear\|definitive\|concrete\|direct\s+)?decision)\b` | "I need a decision", "I need a clear decision" |
| `\b(give\s+me\s+a\s+(clear\|...)?decision)\b` | "Give me a decision", "Give me a concrete decision" |
| `\b(tell\s+me\s+what\s+to\s+do\|what\s+do\s+i\s+do)\b` | "Tell me what to do", "What do I do here" |
| `\b(i\s+want\s+a\s+(clear\|direct\|definitive\s+)?answer)\b` | "I want a direct answer" |

**Also fixed:** `make\s+a\s+decision` → `make\s+a\s+(\w+\s+)?decision` to match "Make a **clear** decision" (one adjective between "a" and "decision").

**Before fix:** Session prompted with VP offer + "I need a decision" → classified as `psych` route, `isDecisionSession: false`  
**After fix:** Same prompt → classified as `decision_override` route, `isDecisionSession: true`

---

## Session Parameters

**Input prompt:** VP offer decision (39-year-old ops director, $182K vs $265K+equity, son struggling)  
**Key classifier signals:** "I need a decision", "Tell me what to do", "I want a direct answer", financial security consequence, user savings situation  
**Phase route:** `["phase_1","phase_2","phase_3","phase_23","phase_24","phase_19"]` (6 phases)  
**Input content type:** interpretive  

---

## Decision Output

```
Decision
Stay in your current senior operations director role to maintain stability for your family.

Why this is the right call
Your son's emotional and academic challenges create a dependency on your consistent presence 
and stable financial support, forcing you to prioritize staying in your current role. Taking 
the VP position would disrupt that stability due to its higher demands and travel, risking 
worsening your son's situation. Although the VP role offers financial and career growth, the 
increased demands conflict with your critical parental duties, making the offer unsuitable at 
this time.

Main risk
Losing your stable income during your son's current emotional and academic instability 
threatens your family's financial security.

What would change the answer
Your son's grades rise to a consistent B average or better, and school counselors confirm 
emotional and social stabilization sustained over at least 6 months.

What to do next
Within 72 hours, have a direct conversation with your son affirming your decision to 
prioritize his well-being and establish specific daily or weekly routines that reinforce 
your presence and support.

Decision signal
Dominant constraint: Your son's need for **high, reliable parental presence during an active 
period of risk and instability** is the dominant constraint.
Confidence: Medium
Monitor: Next 30-day revalidation.
```

---

## Decision Validity Certification

| Gate | Result |
|---|---|
| `decisionClarity` | ✅ PASS |
| `dominantConstraintValidity` | ✅ PASS |
| `reversalConditionExists` | ✅ PASS |
| `actionability` | ✅ PASS |

| Hard Fail Check | Result |
|---|---|
| `logicalContradiction` | ✅ false |
| `factualConflict` | ✅ false |
| `incoherentOutput` | ✅ false |

**Certification status: `CERTIFIED`**  
**Public label:** "CERTIFIED"  
**Public message:** "This answer is certified as decision-usable."  
**Warning codes:** none  
**Gates passed:** 4/4  

---

## Terminal State Analysis

| Field | Value |
|---|---|
| `terminalState` | `DECISION_OUTPUT_INVALID` (set by terminal state machine early pass) |
| `terminalStateResolution.terminalState` | `VALID_DECISION` |
| `terminalStateResolution.reason` | "All fields present, confidence sufficient, no corruption" |
| `terminalStateResolution.blocksOutput` | `false` |
| `terminalStateResolution.outputBehavior` | `full_output` |
| `decisionValidityCertification.status` | `certified` |

**Interpretation:** The terminal state machine initially flagged `DECISION_OUTPUT_INVALID` (a known behavior when certain fields are structured non-canonically), but the resolution pass overrode this to `VALID_DECISION` with `blocksOutput: false`. The certifier then ran post-convergence and confirmed all 4 gates pass → `CERTIFIED`. The final session status is `completed` / `degraded` (degraded because of the initial terminal state flag, not certifier failure).

---

## Before/After: Status Without vs With Certifier

| Scenario | Without Certifier | With Certifier |
|---|---|---|
| `terminalState = DECISION_OUTPUT_INVALID` | Session fails or degrades, no confidence signal | Session completes with `decisionValidityCertification.status = "certified"` |
| Output usability | Uncertain — terminal state says invalid | Explicit: all 4 gates pass, output is decision-usable |
| User signal | None | `publicStatusLabel: "CERTIFIED"` |

---

## Observations

1. **Classifier fix is production-ready.** "I need a decision", "Tell me what to do", "I want a direct answer" now route correctly to `decision_override`. The classifier was missing common direct-request phrasing that real users will write.

2. **Certifier runs correctly in user mode.** End-to-end from non-admin invite-code user → `decision_override` pipeline → certifier runs post-convergence → CERTIFIED stored in `adaptiveIntelligence`.

3. **`publicDecisionOutput` (1409 chars) is complete and well-structured.** Contains decision, justification, risk, reversal condition, 72-hour action, dominant constraint, and confidence signal.

4. **`decision_override` 6-phase route completes in ~4 minutes.** Efficient enough for production UX with a loading indicator.

5. **`auto-run-status` endpoint does not currently expose `decisionValidityCertification`.** Frontend cannot show the CERTIFIED badge from the polling endpoint. This is an open enhancement opportunity — the endpoint could include `decisionValidityCertification` when `session.status === "completed"`.

---

## Open Items

- [ ] Expose `decisionValidityCertification` via `auto-run-status` endpoint so the frontend can show CERTIFIED/WARNING/NOT_CERTIFIED badge without a separate API call
- [ ] Investigate `terminalState: "DECISION_OUTPUT_INVALID"` root cause — why does the terminal state machine flag invalid before the resolution pass corrects it? This is the same root cause as session 938's `failed` status.
- [ ] Consider adding `decisionInevitable` check to certifier as 5th gate (currently informational only)
