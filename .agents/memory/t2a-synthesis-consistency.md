---
name: T2-A synthesis consistency
description: Findings from Task #1967 — temperature lock + ASS direction constraint for T2-A benchmark consistency.
---

# T2-A Synthesis Consistency

## Result
- Before: 7/15 fully consistent (pub_state_consistent AND scoreable_dir_unique≤1)
- After direction lock (ASS) + temp=0: 9/15
- After temp=0→0.1 (eth-02 re-run): 10/15
- Remaining failures (5): biz-01, rel-01, rel-03, grief-02, eth-02

## Why temp=0 is wrong for primary synthesis
Temperature=0 creates a deterministic failure path on borderline inputs. When a prompt is
near the edge of what the model can usefully answer, temp=0 causes the model to produce
a canned refusal envelope ("I can't release a reliable answer") on every retry — infinite
retries all fail identically. Temperature=0.1 is functionally near-deterministic for
direction locking but escapes these dead ends.

**How to apply:** Primary synthesis calls (`attemptPrimarySynthesis`) use temperature=0.1.
Retry fallback calls may use higher temperatures (they already did). Never set primary
synthesis to exactly 0.

## Why the remaining 5 fixtures fail
The synthesis direction IS consistent (all null/single direction), but the publication gate
classifies the output content differently across runs. Specifically:
- biz-01: one run fails before synthesis (status=failed), others advisory
- rel-01: two runs fail, one advisory — pre-synthesis failures
- rel-03: withheld/advisory/withheld — pub gate rejects 2 of 3 despite real content
- grief-02: advisory/advisory/withheld — pub gate rejects 1 of 3
- eth-02: withheld/advisory/withheld — pub gate rejects 2 of 3

These are NOT synthesis direction problems. The fix requires pub gate consistency
(same content → same classification), which is outside the scope of temperature + ASS locking.

## synthesisTemperature field
- Added `synthesisTemperature?: number` to `SynthesisResult` interface
- Set to 0.1 on step1Result (primary mode) and step2Base (retry1 mode)
- Stored in session as `adaptiveIntelligence.synthesis_temperature` via `updateSessionAdaptiveIntelligence`
- Surfaced in admin via GET /api/admin/sessions/:id/audit-trace as `synthesisTemperature`

**Why:** Auditability — admins can confirm which temperature was used for a session's synthesis.
