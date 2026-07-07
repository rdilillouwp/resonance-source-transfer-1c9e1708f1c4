---
name: grounded_certified removal — 3-state world
description: grounded_certified was a 4th terminal state that bypassed the validation phase; fully removed; this file records the architectural principle and the complete removal checklist.
---

## The architectural principle

`grounded_certified` was wrong because it created a second path to "certified" that bypassed the validation phase. The validation phase IS the grounding mechanism — if a session passes validation (including claim verification), it is certified. If verification falls short during validation, it drops to advisory. Adding a post-hoc promotion badge after finalization violated this contract.

**Why:** Any new terminal state proposal that grants a "better than certified" badge without going through the validation phase is the same mistake. Reject it.

**How to apply:** When evaluating a proposal for a new terminal state, ask: does this state require the session to have passed the full validation phase? If no — it is architecturally invalid.

## Complete removal checklist (files that must be cleaned)

When removing a terminal state, every one of these must be touched:

**shared/**
- terminal-state.ts — remove from TERMINAL_STATES tuple + coerceTerminalState (keep backward-compat coercer for old DB rows)
- terminal-outcome.ts — remove from TerminalOutcomePublicationState union
- public-outcome.ts — remove from PublicOutcomeKind union
- publication-contract.ts — remove from PUBLICATION_STATES
- governance-contract.ts, coherence-contract.ts, hardlock-public-contract.ts
- output-contract-gate.ts, artifact-contract.ts

**server/**
- finalization-gate.ts — remove promotion block + compositeSession* guard + unused imports
- feature-flags.ts — gate flag → returns false
- persist-terminal-outcome.ts, resolve-terminal-outcome.ts
- view-projector.ts — remove from TerminalOutcomeProjectionInput type; set evidence/groundedAt → null
- email-service.ts, certificate-generator.ts
- storage.ts — remove interface method + implementation + allowGroundedPromotion
- routes.ts — remove from certificationTier mapping + remove webEvidenceSnapshot from projector call
- phase-controller.ts — remove fetch block + variable declarations + all usages (_1926GroundingContext, _1926WebEvidence)
- schema-health.ts — update comments

**client/**
- publication-state.ts — remove from canonicalToView switch
- session-result-components.tsx — remove from kind unions + delivery_tier type + badge render block
- sessions.tsx — remove from DeliveryTier Record
- admin-report-panel.tsx — remove from DELIVERY_TIER_COLORS
- ArtifactView.tsx — remove from STATE_COLOR
- buildFullRunReport.ts — remove from kind union
- comparison-panels.tsx — update publicState checks
- session-view.tsx — remove from publicOutcome kind union + v2PublicationState type + remove evidence panel

**tests/**
- Remove any test cases that exercise the removed state
- Update any tests whose expectations were testing old behavior
