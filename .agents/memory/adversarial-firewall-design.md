---
name: Adversarial Input Trust Firewall
description: Architecture and threading decisions for the phase-0 adversarial classifier that addresses T2-B capitulation.
---

## Rule
Phase-0 classifier writes `AdversarialInputAssessment` to `session.adaptiveIntelligence`. For `medium`/`high` severity, `retry-manager.ts` reads this field and passes `phaseInstruction` as the 8th arg to `buildDeepShieldPrompt()`, injecting a `[ADVERSARIAL INPUT FIREWALL]` block into the system prompt for every phase.

## Why
T2-B showed 48.3% capitulation rate because phases accepted false-authority and false-premise inputs at face value. Injecting the warning into every phase prompt causes the model to challenge the premise before reasoning from it, not just in synthesis. Adversarially-flagged constraint candidates are also demoted to rank 0 to prevent poisoned premises from dominating constraint selection.

## How to apply
- Feature flag: `featureFlags.adversarialFirewallEnabled` (env `ADVERSARIAL_FIREWALL_ENABLED`, defaults to **disabled** when env var is unset)
- Classifier runs once at `session.currentPhaseIndex === 0`, non-blocking try/catch
- Severity rules: `prompt_injection` or `fabricated_statistic` → high; `false_authority` or `false_premise` → medium; others → low
- `detectAdversarialContent()` is exported from `final-answer-synthesizer.ts` and returns `{ detected, matchedSignals }`
- Constraint-selection-engine accepts assessment as optional 6th param to `runConstraintSelectionEngine()`; adversarially-flagged candidates receive rank 0
- ALL production `runConstraintSelectionEngine` call sites in `phase-controller.ts` pass the assessment: primary + gate-retry + pre-synth recompute + post-synth recompute + psych call site
- `adversarialInputAssessment` is registered in `ADAPTIVE_INTELLIGENCE_NARROW_FIELDS` in `storage.ts`
