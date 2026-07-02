---
name: Decision-route direction-lock population gap
description: Why buildSynthesisDirectionLock was a near-universal no-op for decision-route sessions and how it was fixed.
---

`governing.finalDecision` / `governing.recommendedAction` (consumed by
`buildSynthesisDirectionLock` in final-answer-synthesizer.ts) are populated from
`DecisionState.finalDecision` / `execution.doThisNow|doThisNext`, which in turn are set
only by `extractStateDeltaFromPhaseOutput`'s regex header extraction (looking for literal
strings like "DECISION:", "FINAL DECISION:", "NEXT 3 ACTIONS:", "DO THIS NOW:" in raw
phase text). No phase prompt in the codebase actually emits those headers — the strings
only appear in the extraction code itself and in post-synthesis enforcement
(`generatePublicOutputFields` inside `enforcePostSynthesisContract`, which runs too late
to feed the pre-synthesis direction lock). Net effect: the direction lock had nothing to
enforce for the vast majority of decision-route sessions.

**Why this matters:** `governing.dominantConstraint`, by contrast, IS reliably populated
pre-synthesis via the deterministic Constraint Selection Engine (structured output, not
regex text-parsing) for effectively all decision-route sessions.

**How it was fixed:** `buildSynthesisDirectionLock`'s `hasDecision` gate now also accepts
`governing.dominantConstraint` as a valid anchor (with dedicated fallback instruction
wording distinct from the explicit-decision wording). This does not change which decision
synthesis reaches — it only gives the lock a real, already-established signal to hold
consistent across repeated runs of the same prompt. If you touch decision-route synthesis
consistency again, check `hasExplicitDirection` vs `hasDominantConstraint` in that function
before assuming the lock fires from `finalDecision`/`recommendedAction` alone — it usually
doesn't.

**Unrelated pre-existing bug found nearby (not fixed, out of scope):**
`buildAuthoritativeGoverningBlock` reads `ass.evidence.compositionHighTensions`
unconditionally (added by the additive-capability-composition task) — any ASS mock lacking
an `evidence` field throws. Pre-existed on main before this task; visible in
`tests/unit/prompt-composition-manifest-1769.test.ts` (6 failing cases).
