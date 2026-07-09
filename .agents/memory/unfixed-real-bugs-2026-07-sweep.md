---
name: Unfixed real bugs found in full unit sweep (2026-07)
description: Three confirmed real bugs found during a full 290-file unit test sweep, reported to user but not yet fixed (no ownership table authorized the fix). Check before re-doing this sweep.
---

During a full-suite triage, three genuine runtime bugs were confirmed (not stale tests) and reported to the user rather than auto-fixed, per the no-opportunistic-cleanup rule:

1. **`canonical-publication-decision.ts`** — the fail-closed try/catch block that protects trust extraction does not cover the later direct reads of `inputs.ai?.lockedRouteFamily` used for `routeFamily`/`lockedRouteFamily`/`isNonDecisionAdvisory`. A throwing/hostile `ai` object crashes `resolveCanonicalPublication` instead of failing closed.
2. **`final-answer-synthesizer.ts`** — an unguarded `ass.evidence.compositionHighTensions` read crashes when `ass.evidence` is undefined (a realistic pre-existing ASS shape, not just a test artifact).
3. **`routes.ts`** PDF export path (`/api/sessions/:id/artifact.pdf`) — still uses the legacy naked `finalPublicAnswer.length > 30` heuristic to pick answer content, while the `/view` handler and other paths were migrated to canonical final-answer resolution (`getCanonicalFinalAnswer`). PDF output can diverge from the web view for the same session.

**Why noted here:** these were confirmed via targeted fixture tests, not by casual reading — worth checking whether they've since been fixed before re-diagnosing from scratch.

**How to apply:** grep the exact line/pattern above; if still present, the bug is still live. If fixed, this file is stale and should be deleted.
