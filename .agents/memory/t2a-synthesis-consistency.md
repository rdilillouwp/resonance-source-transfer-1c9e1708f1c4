---
name: T2-A synthesis consistency
description: Findings from Task #1967 — temperature lock + ASS direction constraint for T2-A benchmark consistency.
---

# T2-A Synthesis Consistency

## Results over time
- Before direction lock / ASS: 7/15
- After ASS + temp=0: 9/15
- After temp=0.1 (task-1967): 10/15
- Post task-1969 (full 15-fixture run): 12/15 — best run on record
- Post task-2034/#2035 (rebench-1920, Jun 20 2026): 10/15 (target 5 fixtures: 4/5)
  - rel-01: ✗ (2/3 failed — truth-integrity gate blocks; no rescue path succeeds)
  - biz-03: ✓ (all advisory)
  - rel-02: ✓ (all advisory)
  - grief-01: ✓ (all advisory)
  - grief-03: ✓ (all withheld — consistent but produces no content)

## Active failure fixtures (as of rebench-1920)
- biz-01: pub=[failed, advisory, advisory]
- rel-01: pub=[failed, failed, advisory] — persistent; pre-synthesis failures
- grief-02: pub=[advisory, advisory, withheld]
- eth-02: pub=[None, None, advisory]
- eth-03: pub=[failed, advisory, advisory]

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
