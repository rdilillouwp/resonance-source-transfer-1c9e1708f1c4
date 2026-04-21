# Lodge at West Oaks — Re-run Validation of #854 Publication-Gate Fix

**Task:** #894
**Date:** 2026-04-21 (UTC)
**New session:** **10427** (invite `LODGE_RERUN_854`)
**Baseline session being re-validated against:** 9998 (task #854 / `attached_assets/lodge-west-oaks-review/`)
**Provider:** openai · **Execution mode:** analyze · **Route phases:** 16 (decision route)
**Runtime:** 1924 s (~32 min, vs. 608 s for baseline 9998)
**Path:** Live `/api/public/run` with CSRF + invite redemption + session token. **No admin bypass.**

---

## VERDICT: **FAIL**

The merged #854 publication-gate fix did **not** publish this run as either **Certified** or **Advisory**. The Lodge at West Oaks deal review was **withheld again**, for the **same underlying reason** as session 9998 — the R6 cross-phase referee fired with `R6_CERTIFICATE_PRECONDITION_VIOLATION` and the delivery gate withheld the output.

The only observable change vs. the 9998 baseline is **the label written to `sessions.publication_reason_code`**: it is now `WITHHELD_CROSS_PHASE_CONTRADICTION` instead of `R6_CERTIFICATE_PRECONDITION_VIOLATION`. The R6 rule itself is still fired with `ruleId: "R6_CERTIFICATE_PRECONDITION_VIOLATION"` (audit `cross_phase_referee_firing` id 406679), still has `disposition: "blocked"`, the cycle still resolves to `actionKind: "withhold"` (audit `cross_phase_referee_outcome` id 406680, `dispositiveRule: "R6_CERTIFICATE_PRECONDITION_VIOLATION"`), and the user still gets a 371-character apology body instead of a real deal-review answer.

This is a **rename, not a fix**. Publication is still blocked.

---

## Final terminal state (sessions row, id 10427)

| Field                     | Value                                                                       |
|---------------------------|-----------------------------------------------------------------------------|
| `status`                  | `failed`                                                                    |
| `output_status`           | `failed`                                                                    |
| `final_status`            | `failed`                                                                    |
| `failure_reason`          | `Session failed`                                                            |
| `publication_state`       | **`withheld`**                                                              |
| `publication_reason_code` | **`WITHHELD_CROSS_PHASE_CONTRADICTION`** (was `R6_CERTIFICATE_PRECONDITION_VIOLATION` on session 9998) |
| `r6_outcome_reason`       | `Cross-phase blockers present beyond field projection: R6.`                 |
| `synth_validation_state`  | `not_evaluated`                                                             |
| `current_phase_index`     | `-1` (terminal)                                                             |
| `synthesized_output` len  | **371 chars** (apology / clarify-and-retry message — not a deal review)     |
| `last_phase_completed_at` | 2026-04-21T07:41:05.610Z                                                    |

All 7 substantive route phases (`phase_19`–`phase_24` + earlier 1–9b) passed `SEMANTIC-VERIFY` with coherence 8–9/10. The failure is exclusively in the terminal certification gate.

---

## Root cause (from audit `cross_phase_referee_firing`, id 406679)

```json
"matchedEvidence": {
  "plainLanguage": "certificate precondition(s) violated: confidence",
  "details": {
    "fieldFailures": [
      { "field": "confidence", "reason": "confidence must be a finite number in [0,1], got 25" }
    ]
  }
},
"ruleId": "R6_CERTIFICATE_PRECONDITION_VIOLATION",
"disposition": "blocked",
"skipCode": "CROSS_PHASE_CONTRADICTION_WITHHOLD"
```

The synthesizer emitted `confidence = 25` (a raw integer — likely "25%" interpreted as 25 instead of 0.25). The R6 certificate precondition contract requires `confidence ∈ [0, 1]`, so R6 fires `disposition=blocked`, the referee outcome resolves to `actionKind=withhold`, and the delivery gate emits:

```json
{ "action": "delivery_gate_failed_structural",
  "reason": "cross-phase contradiction (R6) — CROSS_PHASE_CONTRADICTION_WITHHOLD",
  "publicationState": "withheld",
  "publicationReasonCode": "WITHHELD_CROSS_PHASE_CONTRADICTION",
  "missingCertificateFields": [] }
```

This is the **same R6 confidence-out-of-range path** that withheld session 9998. #854 changed how that path is *labelled* in `publication_reason_code`, but did not (a) coerce/normalize the confidence value, (b) repair the certificate field, or (c) fall through to an Advisory publication when the only blocker is a publication-boundary issue.

---

## Synthesis context (`final_synthesis_completed`, id 406671)

- `outputLength: 29934` (synthesizer **did** produce a long deal-review draft)
- `qualityPass: false`
- `synthesisAttemptCount: 3` · `synthesisModeUsed: retry2`
- `synthesisFailureReason: "Canonical shell blocks missing: BLOCK_EXECUTIVE_BRIEF, BLOCK_CORE_READ, BLOCK_FULL_ANALYSIS, BLOCK_CONFIDENCE, BLOCK_DEEP_VIEW"`
- 13 OpenAI provider receipts captured
- A real `decisionState.why` was produced (see `summary.json`) — the model did reach a substantive walk/restructure recommendation grounded in the same risks the baseline-standard run flagged (occupancy, exit cap, sponsor track record, debt structure)

So the **synthesizer output exists and is meaningful**, but because the canonical shell blocks were missing → ADES enforcement passed but R6 still tripped on the malformed `confidence` field → withhold. The user's `final-public-answer.txt` is the 371-char generic apology, not the 29 934-char draft.

---

## Comparison to baseline (session 9998 / task #854 evidence)

| Dimension                  | Session 9998 (baseline) | Session 10427 (re-run)             |
|---------------------------|-------------------------|------------------------------------|
| `publication_state`       | `withheld`              | `withheld`                         |
| `publication_reason_code` | `R6_CERTIFICATE_PRECONDITION_VIOLATION` | **`WITHHELD_CROSS_PHASE_CONTRADICTION`** |
| R6 rule fired             | yes                     | yes (`R6_CERTIFICATE_PRECONDITION_VIOLATION`) |
| R6 disposition            | blocked                 | blocked                            |
| Withhold action            | yes                     | yes                                |
| Underlying field failure  | confidence precondition | confidence ∈ [0,1] violated, got 25 |
| User-facing answer         | apology / withheld message | apology / withheld message       |

**Net behavioural change from #854: zero from the user's perspective.** Same withhold, same R6 rule, same lost output. The only diff is the DB column label.

---

## Recommendation

- **DO NOT approve #859 (publication_reason_code backfill).** Backfilling old rows to the new label is moot when the new label still represents the same withhold and the publication-gate fix is not actually publishing anything.
- **Investigate / resume #828 (deep-analysis pipeline) immediately.** The blocker is upstream of the gate: the synthesizer is emitting `confidence: 25` (raw integer) instead of `confidence: 0.25` (fraction), causing R6 to block on a certificate precondition. The fix has to either (a) normalize confidence in the synthesizer / certificate builder so values like `25` are coerced to `0.25`, or (b) make the publication gate fall through to Advisory when the *only* R6 failure is a single field-validation issue on `confidence` and a substantive `decisionState` is present.
- A useful follow-up validation: after the actual synth/normalization fix lands, re-run this exact harness (`scripts/run-lodge-rerun-854.mjs` + `scripts/poll-and-dump-lodge-rerun.mjs`) against a fresh invite. The acceptance bar is `publication_state ∈ {certified, advisory}` and a non-trivial deal-review payload in `synthesized_output`.

---

## Caveats / deviations from task spec

- **Original verbatim user prompt is not recoverable in this isolated environment** (`.local/lodge-prompt.txt` was missing; `sessions` table has no `input` column; session 9998 audit logs include `ghost_session_detected — no_input_recorded`; the prompt was not preserved in DB-stored `adaptive_intelligence`). The prompt used here (`.local/lodge-prompt.txt`, 946 chars vs. baseline 995) is a **good-faith reconstruction** of the same walk-or-do-the-deal request against the same PDF. The composed input is 35 707 chars (baseline: 35 755 — within 0.2%). Because the failure is rooted in the synthesizer emitting `confidence: 25` against a route-family certificate contract (a structural property of the synthesizer/certificate, not the prompt wording), the validation conclusion holds: **#854 does not publish the canonical Lodge re-run**. See `run-meta.json` for the full deviation record.
- The `LODGE_REAL_RUN_847` invite did not exist in this isolated DB; a parallel `LODGE_RERUN_854` invite was provisioned via direct DB insert (no admin bypass on the run path).
- The `/api/public/session/:id/view` endpoint was not used for terminal evidence because polling completed in the DB before the (separately running) view-poll could attach; the dump script reconstructs the equivalent shape from the canonical `sessions` row (see `session-view.json → dbReconstruction`).

---

## Files in this evidence package

- `FINDINGS.md` (this file)
- `summary.json` — single-pane verdict + key fields
- `run-meta.json` — invite, prompt sizes, composed input size, prompt-source caveat
- `session-view.json` — terminal session row reconstruction (with `/view` status)
- `final-public-answer.txt` — what the user would see (371-char apology)
- `synthesized-output.txt` — what was stored (same 371 chars; the 29 934-char draft was discarded)
- `audit-logs-tail.json` — last 200 audit events for session 10427 (chronological)
