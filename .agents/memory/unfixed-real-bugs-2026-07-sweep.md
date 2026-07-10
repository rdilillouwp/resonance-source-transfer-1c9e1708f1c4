---
name: Unfixed real bugs found in full unit sweep (2026-07)
description: Two confirmed real bugs still open from a full 290-file unit test sweep, reported to user but not yet fixed (no ownership table authorized the fix). A third (PDF export canonical-resolution gap) was fixed 2026-07-10. Check before re-doing this sweep.
---

During a full-suite triage, genuine runtime bugs were confirmed (not stale tests) and reported to the user rather than auto-fixed, per the no-opportunistic-cleanup rule. Two remain open:

1. **`canonical-publication-decision.ts`** — the fail-closed try/catch block that protects trust extraction does not cover the later direct reads of `inputs.ai?.lockedRouteFamily` used for `routeFamily`/`lockedRouteFamily`/`isNonDecisionAdvisory`. A throwing/hostile `ai` object crashes `resolveCanonicalPublication` instead of failing closed.
2. **`final-answer-synthesizer.ts`** — an unguarded `ass.evidence.compositionHighTensions` read crashes when `ass.evidence` is undefined (a realistic pre-existing ASS shape, not just a test artifact).

**Resolved (2026-07-10):** the third item — `routes.ts` PDF export path using the legacy `finalPublicAnswer.length > 30` heuristic instead of canonical final-answer resolution — was fixed by routing the PDF handler through `getCanonicalFinalAnswer` / `hasV2TerminalOutcome` / `resolveFinalPublicAnswerV2`, mirroring `/view`. Fixing it required regenerating two line-number-keyed structural audit baselines (`route-profile-read-sites.json` via the scanner's own `--write` flag, and the hand-maintained `answer-discard-sites.json` / `route-profile-reviewed-exceptions.json` shifted by the same delta) — see the line-number-baseline-drift memory for why hand-patching a single offset is the wrong approach.

**Why noted here:** these were confirmed via targeted fixture tests, not by casual reading — worth checking whether they've since been fixed before re-diagnosing from scratch.

**How to apply:** grep the exact line/pattern above; if still present, the bug is still live. If both remaining items are fixed, this file is stale and should be deleted.
