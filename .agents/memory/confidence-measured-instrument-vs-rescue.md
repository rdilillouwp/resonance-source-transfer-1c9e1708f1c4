---
name: Confidence — measured instrument vs degraded rescue asymmetry
description: Fail-toward-caution rule for the confidence pipeline; which label→score paths keep their mapping and which must cap to Low.
---

# Confidence: measured instrument vs degraded rescue

When making the confidence pipeline "fail toward caution", DO NOT treat every coarse
confidence label as unmeasured. There are two distinct kinds of label→score sites:

- **Designated measurement instrument** — `evaluateConfidence` (confidence-evaluator.ts).
  A completed call that returns a valid `Low|Medium|High` level IS a real measurement;
  keep its `confidenceLabelToScore(level)` mapping. It carries `measured: true`.
  A missing/invalid level, or the no-measurement `defaultResult`, carries `measured:false`.

- **Degraded rescue / fallback paths** — e.g. `generatePublicOutputFields` field-generation
  in decision-state.ts, and the evaluator conversion when `measured:false`. A self-reported
  label here is NOT a live measurement, so it must NOT manufacture a Medium/High
  measured-looking score. Cap it to the cautious floor (Low), or leave the numeric score
  null so `resolveTerminalState` fails closed (INCOMPLETE_STATE).

**Why:** `enforcePostSynthesisContract` ALWAYS overwrites `stability.confidenceScore` with
the evaluator result whenever the evaluator returns. If you treat the evaluator's valid
output as unmeasured too, you pin the ENTIRE decision route to Low — a global regression,
not caution. The instrument's valid output is the one label→score you must preserve.

**How to apply:** any new confidence label→score conversion must first ask "is this the
designated measurement instrument's valid output, or a degraded/rescue self-report?" Instrument
→ keep mapping. Rescue/fallback/invalid → cap to Low or null. Guard it with an explicit
`measured` flag rather than inferring from the label value.
