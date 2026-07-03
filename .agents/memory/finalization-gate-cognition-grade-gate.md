---
name: isCognitionGradeRun gates extractTrustInputsFromAI to null
description: extractTrustInputsFromAI returns null unless the ai object has one of three specific top-level fields, silently short-circuiting any unit test missing them.
---

`extractTrustInputsFromAI(ai)` in `server/lib/runtime/finalization-gate.ts` starts with
`isCognitionGradeRun(ai)`, which returns `true` only if `ai.deterministicCognition ||
ai.selectionRecord || ai.cognitiveTrustAssessment` is present. If none of these three fields exist,
the whole function returns `null` immediately — every other field on the `ai` object is ignored.

**Why:** A minimal test `ai` blob built to exercise one specific downstream field (e.g.
`epistemicGrounding.claimRegistry`) will silently get `null` back with no error, and every assertion
on the result reads as `undefined` — easy to misdiagnose as "my new field isn't wired up" when it's
actually "the whole function bailed before reaching my field."

**How to apply:** Any unit test that calls `extractTrustInputsFromAI` must include at least a minimal
`deterministicCognition` (or `selectionRecord`/`cognitiveTrustAssessment`) stub in the test `ai` object,
even when the test is only targeting an unrelated downstream signal.
