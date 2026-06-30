---
name: Additive capability composition (ADDITIVE_CAPABILITY_COMPOSITION_V1)
description: Design of the capability-composition redesign — flag, active-set helper, and the load-bearing invariants
---

Capability-driven composition ("Option 3"): stop forcing one route family; let
all materially-relevant reasoning layers run; redefine (don't delete) their
coherent co-presence so it is no longer "contamination"; **merge** their outputs
into one explicit consolidated document, then **synthesize** the final answer
from that document. Single master flag `ADDITIVE_CAPABILITY_COMPOSITION_V1`,
**default OFF == byte-for-byte current behavior**, one-line rollback, every
gated call site begins `if (!flag) return <existing>`.

## Merge ≠ synthesis (non-negotiable separation of concerns)
The synthesizer's job is to synthesize, NOT to merge. Do not teach the
synthesizer to combine capabilities. Insert a distinct MERGE LAYER upstream that
produces a separately-typed, separately-hashed, separately-auditable **merged
capability document**, then feed that document to the existing synthesis layer.

Pipeline (one direction, clean boundaries):
`capability outputs → merged capability document → synthesis → final answer`

Strict layer contract:
- **merge is structural** — it aligns and organizes; it does not write prose.
- **merge is lossless** — every capability output is preserved in the document
  (losslessness is a property of the stored/hashed artifact; the synthesis layer,
  not merge, is allowed to budget what the LLM actually sees).
- **merge does not editorially choose** — no prioritizing, compressing, or
  dropping. The moment merge drops something, the conflation has just moved
  upstream.
- **merge tags tensions** — cross-capability conflicts (e.g. ethics says *don't*,
  decision says *do*) are recorded as typed tension tags on the document, NOT
  treated as contamination and NOT resolved by merge.
- **synthesis decides what becomes visible** — synthesis is the ONLY layer
  allowed to prioritize, compress, or omit, and the only layer that adjudicates
  tagged tensions (under the governing anchors).

Why a NEW object, not an extended ASS: extending the existing single-lane
Authoritative Synthesis State risks re-hiding the same conflation inside a
single-lane artifact. The merged document is its own SSOT of consolidated
capability reasoning. The existing Governing Block / Supporting Evidence Block
become **derived views** built FROM the merged document (ASS is downstream of
merge, never the merge store itself).

## Two axes (do not conflate)
- **RouteFamilyId** (5 capabilities): symbolic_creative_platform,
  decision_ethics_tradeoff, diagnostic_software_architecture,
  research_analysis_evidence, personal_advisory_reflection.
- **PhaseFamily** (7 reasoning layers, owned by `decision-route-authority.ts`):
  decision, literal_observation, symbolic_interpretation, media_analysis,
  content_object, packaging, psychological.

## The three "walls" that enforce exclusivity today
1. `decision-route-authority.ts` — `ALLOWED_FAMILIES_FOR_DECISION={decision,
   packaging}`, `FORBIDDEN_FAMILIES_FOR_DECISION={literal_observation,
   symbolic_interpretation, media_analysis, content_object}` (note:
   `psychological` is in neither set → treated as not-allowed → stripped for
   decision routes). `enforceDecisionRoute` strips non-allowed phases.
2. `cross-phase-contradiction-referee.ts` `evaluateR4` — (a) structural: a passed
   phase whose family ∉ `allowedPhaseFamilies` set; (b) semantic: ≥2
   `PHASE_FAMILY_MARKERS` of a foreign family in output text
   (`R4_CONTAMINATION_MARKER_THRESHOLD=2`). Drives publication downgrade/withhold.
3. `final-answer-synthesizer.ts` (collectPhaseContentForRoutePrompt +
   selectAndBuildSynthesisPrompt → ONE builder) and `final-answer-resolver.ts`
   fallbacks dispatch a single route family.

## Active-capability helper (Slice 1 — landed, dormant)
`computeActiveCapabilitySet(input, analysisType?, primaryClassification?)` in
`route-families.ts`. Pure/deterministic; reuses `computeRouteFamilyScores`.
Selection rule: a non-primary family is ACTIVE iff its score ≥
`ROUTE_FAMILY_CONFIDENCE_THRESHOLD` (0.25) — i.e. it would have won a route on
its own. Primary always included; returns canonical-sorted RouteFamilyId[] +
mapped PhaseFamily[] (`CAPABILITY_PHASE_FAMILIES`), `isComposite`, rationale.

**Load-bearing INVARIANT:** `CAPABILITY_PHASE_FAMILIES.decision_ethics_tradeoff`
must set-equal `ALLOWED_FAMILIES_FOR_DECISION` ({decision, packaging}). This is
what guarantees a lone decision capability reproduces today's allowed set when
the flag is later wired into R4. Locked by `tests/unit/active-capability-set.test.ts`.
Fallback sessions (no family clears 0.25) stay single-capability → no composition.

## Sequencing (REVISED — merge-then-synthesize, Option B)
Owner chose Option B (explicit merge layer) over extending ASS. Revised slices:
- **Slice 1 (DONE):** flag + pure `computeActiveCapabilitySet` helper + unit test.
  No consumers; zero behavior change. Shared foundation for all slices below.
- **Slice 2 — activation (LANDED):** confidence-gated exclusions + multi-
  capability activation so the materially-relevant capabilities actually RUN and
  emit separate outputs. Allowed-families widening to `activePhaseFamilies` +
  R4 REDEFINITION — structural R4 fires only for families OUTSIDE the active set;
  active-family marker overlap becomes non-blocking "compositional_marker_overlap".
  Keep R1/R2/R3/R5/R6, contradictions, safety, structural failure blocking.
  Unowned files: decision-route-authority.ts, cross-phase-contradiction-referee.ts,
  publication-state.ts.
- **Slice 3 — MERGE LAYER (NEW, the explicit Option-B artifact):** a new
  separately-typed, separately-hashed, separately-auditable merged capability
  document that consolidates the N capability outputs structurally + losslessly +
  tags tensions. Sits BETWEEN capability execution and synthesis. New typed object
  (own file, e.g. `merged-capability-document.ts`); deterministic build; hashed as
  its own proof-chain node (additive — flag-OFF proof chains stay byte-identical).
- **Slice 4 — synthesis consumes the merged document (REFRAMED):**
  synthesis reads the merged document (Governing/Evidence blocks derived from it),
  adjudicates tagged tensions under the anchors, and is the ONLY layer that
  prioritizes/compresses/omits. The synthesizer is NOT made responsible for
  merging. The earlier "synthesizer composes sections" framing is SUPERSEDED — the
  merge layer (Slice 3) is a distinct upstream stage, never folded into synthesis.

## Merge-document design constraints (Option B)
- **Deterministic build → stable hash:** canonical capability order
  (`CANONICAL_CAPABILITY_ORDER` from Slice 1), canonical section order,
  deterministic tension detection, normalized serialization (stable key order,
  normalized whitespace). Non-deterministic merge ⇒ unstable hash ⇒ proof-chain
  breakage. This is mandatory, not optional.
- **Tension tag schema (typed):** at minimum {capabilityA, capabilityB, claim/
  axis, severity, evidenceRefs}. Tensions are recorded, never resolved, by merge.
- **Lossless artifact vs budgeted synthesis input:** the stored/hashed document is
  complete; synthesis may receive a budgeted view. Losslessness is asserted on the
  artifact, not on the LLM prompt.
- **Certification (open question for cert-engine):** with explicit tensions, decide
  whether an unresolved high-severity tension that synthesis silently dropped
  affects certifiability. Likely rule: certification verifies synthesis honored the
  governing anchors and did not silently omit a high-severity tension. Resolve with
  resonance-006/007 before building Slice 4's cert coupling.

**Shared-state rule:** primary locked route owns terminal writes; additive
capabilities are a namespaced sidecar — never run competing terminal writers
(phase_15/15b/16, 23/24, ethics_7/9, packaging 17-22) into the same DecisionState
keys. The merged document is a read-consolidation artifact, NOT a terminal writer.

## Slice 2 — LANDED (activation; flag-gated, OFF byte-identical)
- **R4 co-presence redefinition (referee):** the diversion of a foreign-family
  marker hit into a NON-BLOCKING `compositional_marker_overlap` signal (snake_case
  is the cross-slice contract key Slices 3/4 read; the local accumulator var stays
  camelCase) is guarded by
  `if (s.activePhaseFamilies && s.activePhaseFamilies.has(fam))`. When
  `activePhaseFamilies` is null (flag OFF / no persisted set) NOTHING is diverted →
  the contamination tally is byte-identical. A foreign family NOT in the active set
  still lands in `semanticContaminating` and fires. The builder is the only place
  that projects the flag into `activePhaseFamilies`; `evaluateR4` never reads the
  flag — so pure-evaluator tests model both states by presence/absence of that field.
- **ECPE 9f tension downgrade (`isCrossActiveCapabilityTension`):** a credibility
  contradiction is downgraded to non-blocking "tension" ONLY when the spread is
  purely ACROSS ≥2 distinct ACTIVE phase families AND each family is internally
  consistent. It returns false (preserve the real contradiction) if ANY contributing
  evidence has an unknown family, ANY family is outside the active set, only one
  distinct family is present, or ANY single family is itself internally contradictory
  (per-family spread > `CONTRADICTION_SPREAD_THRESHOLD`=0.50). Within-capability
  contradictions are never masked by co-present capabilities.
- **Active-set view is the execution-loop projection:** routes.ts persists the full
  capped `ActiveCapabilitySet` onto `adaptiveIntelligence.activeCapabilitySet` ONLY
  under the flag; runtime loops read it back via `readActiveCompositionView(ai)`
  which returns null on absent/malformed/unknown-primary (every caller falls back to
  single-family behavior). Widening = `ALLOWED_FAMILIES_FOR_DECISION ∪
  activePhaseFamilies`; a lone decision capability is the load-bearing no-op
  (activePhaseFamilies == {decision,packaging}). Cap is MAX_ACTIVE_CAPABILITIES=3
  (primary + top-2 non-primary by score, stable canonical-order tiebreak).
- **Pre-existing main failures (NOT caused by composition — verified by reverting all
  changed files to HEAD and re-running; failures reproduce identically):**
  `publish-matrix-rule-3-and-5` (rule-#3 decision-route canary delivering a
  contaminated body as `canonical_synthesized_output`), `canonical-publication-decision`
  (trust-extraction fail-closed cases), `publication-state` (recommendedNextStep
  banner), and `resolve-canonical-route-authority` (phase_21 PAR guard) all FAIL on
  main, independent of `ADDITIVE_CAPABILITY_COMPOSITION_V1`. They live in
  unowned/unchanged publication/finalization/route-authority code. Future agents
  re-running these suites should not attribute them to the composition work.
- **Test-justified exports:** `familyFromEvidenceMetadata` + `isCrossActiveCapabilityTension`
  in `ecpe/credibility-engine.ts` are exported solely so the pure 9f decision logic
  can be unit-tested directly without mocking the full storage surface.
- **publication-state + coherence-resolver are UPSTREAM-satisfied (no composition edit
  needed):** `decidePublicationState` and `resolveCoherenceDecision` are pure mappers over
  `refereeBlockingRules` + `structuralFailure`. Legitimate co-presence is suppressed UPSTREAM
  (R1/R3/R4 + ECPE 9f) so it never becomes a blocking rule id — therefore these mappers
  certify a co-presence-only session with NO composition-aware change. Contract is locked by
  guard tests: empty blocking ⇒ certified; a genuine `R4` / `structuralFailure` / `degraded`
  ⇒ withheld; `safetyBlocked:true` still suppresses the advisory-downgrade escape (hard
  withhold). **If a future change ever moves co-presence detection out of the upstream gates,
  these two mappers will need their own active-set exemption** — today they do not.

## Slice 4 — synthesis consumes the merged document (LANDED, flag-OFF byte-identical)
- **Composition is additive, never a route override:** the synthesis prompt builder WRAPS
  the PRIMARY family builder and only APPENDS an "active reasoning angles" directive that
  restates the primary contract first; dispatch still follows `lockedRouteFamily`, never the
  merged-doc primary. ASS augmentation is OPTIONAL fields only and must NOT satisfy
  `_assHasGoverningFields` (governing/authority stays primary-`DecisionState`-sourced).
  Silent-omission of a high-severity tension is detected DETERMINISTICALLY (no LLM) and
  consumed by the finalization gate into an EXISTING restrictive `publicationState`
  (withheld → cert IIFE → needs_review) — no new TerminalState / route string / code.
- **Composite-aware gates MUST fail CLOSED — the load-bearing lesson:** when a cert or
  grounding gate becomes composite-aware, uncertainty must DOWNGRADE, never pass. The
  architect rejected this slice TWICE for fail-OPEN: (1) the four-layer composite deep-content
  check let certification proceed on read-error/session-missing; (2) the `grounded_certified`
  promotion path could over-promote a composite session on primary-only grounding. Both fixes:
  extract an EXPORTED PURE helper (`compositeDeepContentBlocksCertification(doc)`,
  `compositeSessionBlocksGroundedPromotion(doc)`) and make the gate block on error.
  **Why:** an inline composite check that errors silently is indistinguishable from "no
  composite content," so it defaults to the permissive branch — exactly the leak the gate
  exists to prevent. **How to apply:** any future composite-aware gate resolves the doc via an
  already-fetched session (no extra read), and on any resolve error blocks cert / blocks
  promotion. The grounded helper reuses `freshSession`; it does not re-query.
