---
name: ECPE exception must surface to adaptiveIntelligence
description: ECPE catch block must patch ecpePipelineError flag AND emit ecpe_pipeline_exception audit log — previously exceptions disappeared silently, hiding phase_8 credibility-gate failures
---

## Rule

When the ECPE (Evidence Credibility Pipeline Engine) pipeline throws an exception, the catch block MUST:
1. Set `ai.ecpePipelineError = true` on the session's adaptiveIntelligence via `storage.updateSessionAdaptiveIntelligence`
2. Emit an `ecpe_pipeline_exception` audit log entry with the error message and stack

**Why:** Before this fix, ECPE exceptions were swallowed silently. The pipeline appeared to have completed (no error signal), but phase_8 (credibility gate) had no ECPE output to gate against, causing it to fail in a non-obvious way. Sessions would reach the certification gate with missing evidence credibility signals and degrade to advisory for no visible reason. The `ecpePipelineError` flag allows downstream gates to correctly attribute the advisory outcome.

**How to apply:**
- `ecpePipelineError` is checked in `finalization-gate.ts` after v2Pub initialization — if `true` and v2Pub is "certified", it is downgraded to "advisory" (see ecpe-cap-and-benchmark-guards.md).
- `ecpePipelineError` is registered in `ADAPTIVE_INTELLIGENCE_NARROW_FIELDS` in `storage.ts` — any future ECPE error signal added to adaptiveIntelligence must also be added there.
- Never use a bare `catch {}` on the ECPE pipeline. Always surface the error via the flag + audit log.
