---
name: Adding a new TerminalState — update checklist
description: Every file that must be updated when a new value is added to the TerminalState union (learned from grounded_certified task)
---

When adding a new value to `TerminalState` in `shared/terminal-state.ts`, update ALL of:

**Shared types:**
- `shared/terminal-state.ts` — TERMINAL_STATES array + TERMINAL_STATE_BANNERS Record
- `shared/terminal-outcome.ts` — TERMINAL_OUTCOME_PUBLICATION_STATES, TERMINAL_OUTCOME_DELIVERY_STATES (add delivered_*), TERMINAL_OUTCOME_BANNERS, TERMINAL_OUTCOME_REASON_CODES, all switch statements (publicationStateToStatus, publicationStateToValidationResult, publicationStateToDeliveryState, assertTerminalOutcomeReasonCodeForWrite)
- `shared/governance-contract.ts` — validateRunStateConsistency, PUBLICATION_TRUST_COPY
- `shared/coherence-contract.ts` — assertCoherenceInvariant exhaustive switch
- `shared/hardlock-public-contract.ts` — BAND_BY_PUBLIC_STATE Record
- `shared/output-contract-gate.ts` — local PublicationState type + isDeliveryState check
- `shared/publication-contract.ts` — PUBLICATION_TRUST_COPY (re-export/alias)
- `shared/artifact-contract.ts` — ArtifactDocument.state union + PUBLICATION_STATE_LABEL
- `shared/delivery-tier.ts` — DeliveryTier = TerminalState so auto-updated but check DELIVERY_TIER_BANNERS

**Server:**
- `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` — publicationStateToSessionStatus, publicationStateToFinalStatus, assertValidPublicationOutcome switch
- `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts` — mapSourceTypeToConfidence switch
- `server/lib/schema-health.ts` — REQUIRED_COLUMNS if adding a DB column

**Client:**
- `client/src/components/shared/session-result-components.tsx` — CertificationBadge publicOutcome.kind union, CertificationSealData.terminalAssessment.delivery_tier, badge rendering case, RunState mapping
- `client/src/components/admin-report-panel.tsx` — DELIVERY_TIER_COLORS Record
- `client/src/components/artifact/ArtifactView.tsx` — STATE_COLOR Record
- `client/src/pages/sessions.tsx` — counts Record<DeliveryTier, number>
- `client/src/pages/public/session-view.tsx` — publicOutcome.kind union, v2PublicationState type cast
- `client/src/lib/buildFullRunReport.ts` — publicOutcome.kind union

**TypeScript quirk:**
Large object literals with getter properties can have TS inference issues. Use a named standalone export function (e.g. `export function isWebGroundingEnabled()`) rather than relying on `featureFlags.newProp` — the inferred type of the large object may not surface the new getter in cross-file type checks.

**Why:** Every switch/Record typed against TerminalState becomes exhaustiveness-checked by TypeScript; adding to the union without updating all sites produces compile errors across 20+ locations.
