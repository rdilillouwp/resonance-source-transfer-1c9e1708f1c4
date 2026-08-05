---
name: PAR minimal-context grounded mode (Change 7)
description: When all phases time out for a PAR session (synthPhaseOutputs.length < threshold), generates a deterministic prompt-grounded advisory body instead of withholding.
---

## Rule

Before the minimal-context synthesis skip fires, check:
1. `lockedRouteFamily === "personal_advisory_reflection"`
2. `userInput.length >= 40`
3. `hardSafetyBlock !== true`

If all three hold, call `buildNonDecisionPersonalAdvisoryBody(userInput, null)` synchronously. If the result is >= 300 chars:
- Write to `synthesizedOutput` via `updateSessionSynthesizedOutput`
- Persist `DurableDeliveryCandidate` to AI JSONB
- Set `_parGroundedAdvisoryGenerated = true`
- Gate the synthesis-skip on `!_parGroundedAdvisoryGenerated`
- Emit `par_prompt_grounded_advisory_generated` audit event

**Why:** Session-2992 class: all 24 phases timed out, `synthPhaseOutputs = []`, synthesis-skip fired, canned withhold delivered. The user asked a genuine PAR question with 80+ chars of context and deserved a best-effort advisory. The prompt-grounded path generates a deterministic body from the user's own words, producing an advisory delivery instead of a withhold.

**How to apply:**
- The check must come BEFORE the skip block, not inside it.
- All failure modes must be non-fatal (try/catch + console.warn) — fall through to the skip on error.
- The `synthesisStatus: "skipped_with_reason"` + `synthesisMs: 0` stamps are still written so the terminalization guard does not fail-close the session.
- Change 8 (classifyTimedOutPhaseOutput) handles the complementary case where timed-out phases left partial (50-299 char) outputs — those are injected into `synthPhaseOutputs` with a reliability marker, which may also prevent the skip from firing.

## Interaction with Change 8

Both changes target session-2992 class. If Change 8 produces non-empty `synthPhaseOutputs` (partial timed-out outputs rescued), the PAR grounded mode block runs but `_parGroundedAdvisoryGenerated` stays false because the skip condition is already gated on `synthPhaseOutputs.length < _synthMinPhaseOutputs` (which may now pass). Only if BOTH mechanisms fail to produce context does the skip fire.

## Location

`server/lib/runtime/phase-controller.ts` — inserted at ~L4388 in the post-session-A file, before the `if (!leanSynthesisUsed && !_parGroundedAdvisoryGenerated && synthPhaseOutputs.length < _synthMinPhaseOutputs)` block.
