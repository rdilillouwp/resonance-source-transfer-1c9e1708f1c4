---
name: selectedArtifactSource — fix-C provenance field on CanonicalPublicationDecision
description: The field that drives correct advisory reason-code labeling (ADVISORY_TRUST_DEGRADED vs ADVISORY_VERIFIED_PHASE_RESCUE).
---

# selectedArtifactSource provenance field

## The rule
`CanonicalPublicationDecision` interface has `selectedArtifactSource: string | null`.

- Set to `candidate.source` (e.g. `"phase_output"`, `"advisory_recovery"`) at Steps 2 and 3 (where a winning candidate is selected).
- Set to `null` at all other return sites (no candidate was selected).

## Why it exists
`mapToV2ReasonCode` previously returned `ADVISORY_VERIFIED_PHASE_RESCUE` for ALL advisory sessions regardless of whether a `phaseOut:` artifact actually won. The default is now `ADVISORY_TRUST_DEGRADED`. The override to `ADVISORY_VERIFIED_PHASE_RESCUE` is applied post-call, only when `decision.selectedArtifactSource === "phase_output"`.

## How to apply
- Any new return site in `buildPublicationDecisionFromCandidates` (or its helpers) that selects a winning candidate must set `selectedArtifactSource: candidate.source`.
- Any exit that does NOT select a candidate must set `selectedArtifactSource: null`.
- `_isVerifiedPhaseArtifactRescue()` in `canonical-publication-decision.ts` uses this field — do not replace it with a string `startsWith("phaseOut:")` check on `candidate.source` (that was the fragile prior approach).
