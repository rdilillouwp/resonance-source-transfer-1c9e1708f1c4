# Lodge at West Oaks — Real End-to-End RESONANCE Run (Task #847)

**Run date:** 2026-04-20  
**Session ID:** 9998 (and 9997 for the prior attempt)  
**Invite:** `LODGE_REAL_RUN_847` (real public invite, not admin bypass)  
**Provider:** OpenAI (live spend, user-approved)  
**Pipeline runtime:** 608 s (≈10 min) end-to-end to terminal state  
**Phases passed:** 7 / 7 (route `decision_ethics_tradeoff` → `decision_override`)  
**Final session status:** `failed` (terminal — not stuck)  
**Final-public-answer source:** `cross_phase_referee_held_output`

## TL;DR

The Task #834 work is doing its job:

- ✅ **Tail cleanup** — the synthesized output ends cleanly with “*This decision is directionally correct — revisit if key conditions move.*” No stop-token residue, no decoherent coda.
- ✅ **Finalization rescue** — the session reached a terminal state in ~10 minutes. No stuck-in-`finalizing`. The 7/7 phases pass and the run is normalized.

But the **Confidence Seal is not being published** for a *separate* reason: the cross-phase referee’s `R6_CERTIFICATE_PRECONDITION_VIOLATION` rule is withholding the answer. This blocker is **outside the scope of Task #847** (tail cleanup + finalization rescue verification) and was not part of #834. Per the task’s “anything larger than a surgical fix → STOP and report back” guardrail, I’m reporting rather than expanding scope.

## What was actually run

1. Created public invite `LODGE_REAL_RUN_847` via the admin API.
2. Composed input from the verbatim user prompt (995 chars) + the extracted Lodge PDF (`Fucking_Al_1776707865125.pdf`, 34,709 chars) → 35,755-char composed input.
3. Hit the live `/api/public/run` endpoint with proper CSRF cookie + invite redemption + session token. **No admin bypass. No prompt rewriting.**
4. Polled `/api/public/session/:id` until the session reached a terminal state.
5. Pulled the synthesized output, baseline standard output, adaptive-intelligence metadata, phase executions, and audit logs directly from the DB (because `/view` returns 403 on `failed` sessions — see “View endpoint behavior” below).
6. Re-rendered the PDF from the live synthesized output.

## What the synthesizer actually produced

The synthesized output (1,258 chars) is a clean, coherent **Walk-Away** recommendation in the standard “Status strip / Decision / Why this is the right call / Main risk / What would change the answer / What to do next / Trust line” format. Excerpt:

> **Decision**  
> Walk away from this deal to avoid severe financial loss.
>
> **Why this is the right call**  
> Career risk in the alternative path is the deciding variable in this call. Delay here is costly … Acting wrong is recoverable; letting the alternative path stay unresolved is not.
>
> **What to do next**  
> Issue a formal written recommendation within 48 hours advising sponsors to terminate the current investment or present a fully restructured underwriting approach aligned with conservative market data.
>
> **Trust line**  
> This decision is directionally correct — revisit if key conditions move.

The full text is in `lodge-west-oaks-resonance-output.txt` and `lodge-west-oaks-resonance-output.pdf`.

## What the user would actually see

The user-facing `finalPublicAnswer` (584 chars) is the canned withhold:

> **Held — recommendation not delivered**  
> The fields required to issue a decision certificate are missing or malformed. Rather than issue an incomplete certificate, the engine is holding.  
> What tripped: **R6_CERTIFICATE_PRECONDITION_VIOLATION** (involved phases: —)  
> Evidence: certificate precondition(s) violated: decision, primary_risk, why, reversal_condition, next_action, confidence  
> Certificate withheld — skip code **CROSS_PHASE_CONTRADICTION_WITHHOLD**

This is what `final-public-answer.txt` contains.

## Root cause of the withhold

The cross-phase referee’s `R6_CERTIFICATE_PRECONDITION` validator is looking for canonical certificate field markers (`decision`, `primary_risk`, `why`, `reversal_condition`, `next_action`, `confidence`) in the synthesized output, and is not finding them. The synthesizer *did* produce all of those concepts, just under informal headers (`Decision`, `Main risk`, `Why this is the right call`, `What would change the answer`, `What to do next`, status-strip `Confidence: Medium`). The referee’s parser is too strict for the synthesizer’s actual output schema.

This is a **content-validation / schema-coupling issue between the synthesizer and the cross-phase referee**, not a tail-cleanup issue and not a finalization-rescue issue.

## View endpoint behavior

`/api/public/session/9998/view` returns **403 “Session is still in progress”** because the public-view gate (`server/routes.ts` ~15590) only releases sessions whose `status` is in `[completed, hardlocked, hardlocked_reviewable, knowledge_gap, completed_with_errors]`, or `failed` with `isHardWithheld=true` or `terminalClass IN (FAILED_PHASE_GATE, FAILED_INTEGRITY_GATE)`. Session 9998 is `failed` but `isHardWithheld` and `terminalClass` are both null on the AI metadata, so the public view stays closed.

`session-view.json` here is therefore reconstructed from the raw session row + phase executions + adaptive-intelligence blob. The `note` field at the bottom of that file documents this.

## Files in this directory

| File | What it is |
|---|---|
| `lodge-west-oaks-resonance-output.txt` | Live synthesized output from session 9998 (1,258 chars, clean tail). |
| `lodge-west-oaks-resonance-output.pdf` | Same content rendered as PDF. |
| `lodge-west-oaks-baseline-standard-ai.txt` | Baseline “standard AI” output stored alongside the synthesized one (7,663 chars). |
| `final-public-answer.txt` | What the user would actually see — the withhold notice. |
| `session-view.json` | Reconstructed view payload (raw `/view` returns 403). |
| `summary.json` | One-page run summary including the blocker. |
| `run-meta.json` | Submission metadata (invite, prompt size, PDF size, runtime, sibling session id). |
| `audit-logs-tail.json` | Last 80 audit-log entries (action + 300-char details preview). |
| `FINDINGS.md` | This file. |

## What this means for #847’s acceptance bar

The original Done-criteria asked for: terminal state ✅, clean tail ✅, **and a published Confidence Seal** ❌.

The first two are confirmed working in production with a real run, real prompt, real PDF, real OpenAI spend. The third is blocked by a referee-side validator mismatch that is unrelated to the tail-cleanup / finalization-rescue work and would require an architectural change (either loosening the referee’s precondition parser, or adjusting the synthesizer to emit canonical field markers). That’s out of scope for a “surgical” extension of #847.

**Recommended next step (for the user to call):** open a follow-up ticket scoped specifically at the cross-phase referee’s `R6_CERTIFICATE_PRECONDITION` validator vs. the synthesizer’s output schema. Once those two are aligned, this same Lodge run will publish a Confidence Seal and the public `/view` endpoint will release.
