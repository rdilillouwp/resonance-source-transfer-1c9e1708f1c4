# Live Run Result — 2026-04-21

**Run ID:** RUN-10266
**Verify ID:** c9f8d8d3717c5457...
**Engine:** GPT-5
**Final status (from DB):** `hardlocked` (status, output_status, final_status all set to `hardlocked`)
**Failure reason (from DB):** `Session hardlocked: integrity violation`
**Visible integrity score:** 0%
**Elapsed before hardlock:** ~54 seconds

---

## TL;DR

The system **did not produce a recommendation**. The protocol blocked the model's
output before delivery and presented the user with a "OUTPUT WITHHELD" state instead
of an answer. From the visible UI the run reads as `BREACH` at step 0 of 3, with the
caption *"Protocol review did not complete."*

This is the verbatim user-facing experience for the prompt you provided. No PDF
report could be downloaded — the export button (`button-export-full-report-pdf`)
was not present in the hardlocked result view.

---

## Prompt submitted (verbatim)

> I'm evaluating whether to move forward with a business decision and I want a clear, reliable recommendation.
>
> Here are the constraints:
> - I have a strict monthly cost ceiling that cannot be exceeded over time.
> - The option I'm considering starts within that limit but increases annually.
> - The decision has long-term implications, not just short-term affordability.
>
> What I need from you:
> 1. A clear recommendation on whether I should proceed or not.
> 2. The primary reason behind that recommendation.
> 3. The biggest risk I would be taking.
> 4. What specific condition would change your recommendation.
> 5. The next action I should take.
> 6. How confident you are in this recommendation.
>
> Important:
> - Do not ignore the long-term constraint.
> - Do not give a generic answer.
> - If the decision looks acceptable at first but fails over time, account for that.
> - If you cannot give a reliable answer, say so clearly and explain why.
>
> Answer directly and clearly.

---

## What the user actually saw on completion (verbatim from the UI)

```
Observe
1
STEP 0 OF 1
BREACH
Step 0 of 1. Status: BREACH.
SYSTEM
BLOCKED
| STEP 0/3 | TIME 00:54 | ENGINE GPT-5 | #10266
Protocol review did not complete

✓ RESULTS    ACTIONS

Standard AI Response
BASELINE
Expand
Reference output from standard AI model.

Deep Analysis
LOCKED
Initializing analysis
0/2
54s elapsed
Deep analysis in progress
RESONANCE validates, compares, and synthesizes rather than returning an instant draft.

VALIDATION  Enforced
OUTPUT      Finalizing…

OUTPUT WITHHELD
Integrity: 0%
Run ID: RUN-10266
Verify ID: c9f8d8d3717c5457...

This system is built for high-confidence decisions. As with all AI systems,
rare imperfections are possible, but checks are in place to surface them
before you act.

RUN ANOTHER ANALYSIS
Was this useful? Help improve the system.
Leave Feedback        Not now
```

---

## Visible callouts captured

| Field        | Value                                       |
|--------------|---------------------------------------------|
| Status       | BREACH / SYSTEM BLOCKED                     |
| Step         | 0 / 3                                       |
| Time         | 54 s                                        |
| Engine       | GPT-5                                       |
| Run ID       | RUN-10266                                   |
| Verify ID    | c9f8d8d3717c5457…                           |
| Integrity    | 0 %                                         |
| Confidence   | (not exposed as a standalone score)         |
| Recommendation | (none — output withheld)                  |

---

## Database confirmation (sessions table, id = 10266)

| column                     | value                                       |
|----------------------------|---------------------------------------------|
| `status`                   | hardlocked                                  |
| `output_status`            | hardlocked                                  |
| `final_status`             | hardlocked                                  |
| `failure_reason`           | Session hardlocked: integrity violation     |
| `publication_reason_code`  | (empty)                                     |
| `r6_outcome_reason`        | (empty)                                     |
| `snapshot_status`          | (empty)                                     |

---

## Why no PDF was downloaded

`button-export-full-report-pdf` is gated by a delivered/non-hardlocked result. Because
the run hardlocked at integrity 0 %, the export controls were not rendered, so there
was nothing for the browser to download. See the bug report for the user-experience
implications.
