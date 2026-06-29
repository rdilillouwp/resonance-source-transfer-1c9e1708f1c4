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
- **Slice 2 — activation (track #2212):** confidence-gated exclusions + multi-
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
- **Slice 4 — synthesis consumes the merged document (track #2213, REFRAMED):**
  synthesis reads the merged document (Governing/Evidence blocks derived from it),
  adjudicates tagged tensions under the anchors, and is the ONLY layer that
  prioritizes/compresses/omits. The synthesizer is NOT made responsible for
  merging. #2213's prior "synthesizer composes sections" framing is SUPERSEDED.

Tooling note: `proposeFollowUpTasks` is one-shot and was already spent on #2212
(activation) + #2213 (final answer reflects all angles). The NEW merge-layer
stage cannot be filed as its own follow-up this session; it is tracked here in the
plan doc that #2212/#2213 both point to. When #2210's lineage is next opened,
file the merge layer as an explicit task.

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
