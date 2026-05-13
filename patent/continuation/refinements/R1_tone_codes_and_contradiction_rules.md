> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# R1 — Codified Tone-Code Vocabulary and Contradiction-Detection Rules

**Audit origin:** `patent/SELF_AUDIT.md` Section H.3 item 1.
**Parent disclosure anchors:** `patent/specification/specification.txt` §5.3.6 (Decision Space Contradiction Scanner, lines 774–793) and §5.11.4 (Symbolic and Tonal Analysis Layers, lines 1377–1383).
**Filing classification:** CIP for the codified enumeration and the new contradiction rules; continuation for material that merely re-states what is already in the parent §5.3.6 / §5.11.4. See `STRATEGY_MEMO.md` §3 R1.a–R1.d.

## Production Verification Log (R1)

The original draft of this refinement carried `[INVENTOR CONFIRM]` markers for every operative value. Per task #827 each marker has been resolved by direct inspection of the production codebase. The status column records whether the proposed continuation value matches a production correlate (CONFIRMED), supersedes a different production value (REPLACED — production value substituted), or has no production correlate at all and is therefore filed as new-matter aspirational subject matter that becomes prosecution-binding upon the continuation filing date (NEW MATTER — NO PRODUCTION CORRELATE).

| Item | Operative value (as filed) | Production correlate (file:lines) | Status |
|---|---|---|---|
| Tone-code enumeration cardinality | Eight tone codes (TC1–TC8) | None. `server/lib/runtime/shielded-mapper.ts` defines a separate R1–R8 emotional-keyword mapping that is not a tone-code classifier. | NEW MATTER — NO PRODUCTION CORRELATE. CIP-only. Inventor accepts that filing this enumeration creates a prosecution-binding obligation to implement it. |
| Tone-code labels | declarative_neutral, directive_imperative, exploratory_reflective, emotional_expressive, adversarial_challenging, creative_generative, analytic_decisional, meta_systemic | None in production. Aligned to qualitative description in parent §5.11.4 and the symbolic-interpretation behaviors implied by parent Claim 6. | NEW MATTER — NO PRODUCTION CORRELATE. CIP-only. |
| TC4 affective-marker density threshold | 1 affective marker per 25 words | None in production. | NEW MATTER — NO PRODUCTION CORRELATE. CIP-only. |
| Cross-phase contradiction rule cardinality | Six rules (R1–R6) | None. No named cross-phase rule engine exists in `server/`; no occurrences of `tier_assertion_mismatch`, `constraint_inversion`, `tonal_register_drift`, `phase_family_contamination`, `confidence_floor_violation`, or `certificate_precondition_violation` were found in source. | NEW MATTER — NO PRODUCTION CORRELATE. CIP-only. |
| Cross-phase contradiction rule names | tier_assertion_mismatch, constraint_inversion, tonal_register_drift, phase_family_contamination, confidence_floor_violation, certificate_precondition_violation | None in production. Each rule references a subsystem already disclosed in parent §5 (governor, constraint selection, packaging family, phase-family taxonomy, confidence floors, certificate generation). | NEW MATTER — NO PRODUCTION CORRELATE. CIP-only. |
| Repairable-vs-blocking severity assignment | R3, R4 = repairable; R1, R2, R5, R6 = blocking (with IDM exception for R5) | None in production. | NEW MATTER — NO PRODUCTION CORRELATE. CIP-only. |
| ADES four-category contradiction predicates (P1–P4, §5.3.6-bis) | P1 overlap, P2 empty, P3 closed-choice-all-prohibited, P4 malformed | Production parent already discloses these four categories qualitatively at `specification.txt` §5.3.6 lines 776–790. Predicate-form re-expression has no separate runtime correlate distinct from the parent. | CONFIRMED (re-expression of already-disclosed parent content). |

**Inventor sign-off requirement:** Because every R1 operative value other than the P1–P4 re-expression is filed without a production correlate, the inventor declaration accompanying the continuation must explicitly acknowledge that R1 Claims 28, 29, and 30 of `draft_claims_additions.md` are aspirational/CIP-only and that the continuation filing date will be the priority date for these claims. See `STRATEGY_MEMO.md` §3 R1 for the conservative classification.

## R1.a — What the parent already discloses (Category A / Category B as already dated)

The parent specification already discloses, qualitatively:

- That the system extracts emotional register, symbolic resonance, and cultural/contextual meaning from user input (§5.11.4, lines 1377–1383).
- That the multi-phase engine propagates symbolic registers and tonal characteristics into a phase context made available to subsequent phases, such that subsequent phases produce outputs consistent with the user's tonal and symbolic intent (carried in Claim 6 of `claims-trimmed.md`).
- That the ADES contradiction scanner detects four categories of structural contradiction in decision-space objects: overlap_available_prohibited, empty_available_set, closed_choice_all_prohibited, malformed_object (§5.3.6, lines 776–790).

These elements stay in their existing positions in the spec and in their existing claim-coverage. The continuation does **not** modify or re-state them.

## R1.b — New: codified tone-code vocabulary

Proposed new section to be inserted into `specification.txt` immediately after §5.11.4 ("Symbolic and Tonal Analysis Layers"), as new §5.11.4-bis ("Codified Tone-Code Vocabulary"):

```
5.11.4-bis Codified Tone-Code Vocabulary

The symbolic and tonal analysis layers of §5.11.4 produce, for each user input
text string, a tone-code label drawn from a fixed enumeration. The enumeration
comprises eight tone codes:

  TC1 — declarative_neutral
        The input asks a factual question or requests information without
        emotional or evaluative load. Detection signal: absence of evaluative
        adjectives, absence of first-person affective verbs (e.g., "I feel",
        "I'm worried"), and absence of intensifiers (e.g., "really", "very").

  TC2 — directive_imperative
        The input issues a command or asks the system to perform an action.
        Detection signal: sentence-initial bare verb form, presence of
        directive modal patterns ("please", "can you", "I need you to").

  TC3 — exploratory_reflective
        The input is open-ended and reflective rather than goal-directed.
        Detection signal: presence of hedging tokens ("maybe", "perhaps",
        "I'm not sure"), absence of a single dominant constraint, and
        sentence-final question marks on multi-clause inputs.

  TC4 — emotional_expressive
        The input carries identifiable emotional register requiring tonal
        matching. Detection signal: presence of first-person affective verbs,
        intensifiers, and emotionally-loaded adjectives meeting a configurable
        density threshold (default: 1 affective marker per 25 words).

  TC5 — adversarial_challenging
        The input challenges the system or expresses skepticism. Detection
        signal: presence of negation directed at system outputs ("you're
        wrong", "that doesn't make sense"), counter-assertion patterns, or
        explicit demand for justification.

  TC6 — creative_generative
        The input requests creative or generative output (writing, ideation,
        brainstorming). Detection signal: presence of generative verbs
        ("write", "create", "imagine", "brainstorm") combined with absence
        of decision-mode markers (no constraint dominance, no time pressure).

  TC7 — analytic_decisional
        The input requests structured decision support. Detection signal:
        presence of decision-mode markers (named alternatives, comparative
        framing such as "should I X or Y", explicit constraints, or
        consequence references).

  TC8 — meta_systemic
        The input asks about the system itself, its prior outputs, or its
        operating rules. Detection signal: second-person reference to the
        system ("you said", "your earlier answer"), reference to system
        state ("how do you decide"), or self-referential pronouns directed
        at the system.

Each tone code carries a downstream effect:

  - TC1, TC7 increase the weight of factual-extraction phases.
  - TC3, TC4, TC8 increase the weight of symbolic-interpretation phases.
  - TC5 triggers an ADES adversarial-input audit gate.
  - TC2, TC6 select a packaging-family phase variant configured for the
    requested output form.

The detected tone code is recorded in the audit log entry for the symbolic-
interpretation phase that produced it (audit fields per §5.11.7) and is
incorporated into the phase context made available to subsequent phases per
§5.11.4.
```

The eight-tone enumeration and the TC4 affective-marker density threshold above are aspirational/CIP-only per the Production Verification Log at the top of this file: no production correlate exists at the continuation drafting date. Filing them here creates a prosecution-binding commitment.

## R1.c — New: explicit cross-link of the four ADES contradiction categories to claim language

Proposed new paragraph to be inserted into `specification.txt` immediately after §5.3.6 line 793, as new §5.3.6-bis:

```
5.3.6-bis Contradiction-Detection Rule Predicates

For implementation clarity, the four contradiction categories of §5.3.6 are
expressed as the following Boolean predicates over the decision-space object
DS = { available, prohibited, scope }:

  P1 — overlap_available_prohibited:
        ∃ a ∈ available such that a ∈ prohibited.

  P2 — empty_available_set:
        |available| == 0.

  P3 — closed_choice_all_prohibited:
        scope.kind == "closed_forced_choice" AND
        ∀ a ∈ available, a ∈ prohibited.

  P4 — malformed_object:
        DS == null OR typeof DS != "object" OR
        any of {available, prohibited} is not an iterable collection.

Predicate evaluation order is P4 → P2 → P1 → P3. P4 evaluates first because
later predicates require a traversable structure. P2 evaluates before P1 and
P3 because an empty available set short-circuits both. P1 evaluates before
P3 because P3 subsumes P1 in the closed-forced-choice case; ordering ensures
each input is classified by the most specific applicable predicate.

The contradiction scanner returns the first predicate that evaluates true
together with the predicate's matched-element set (for P1, the overlap set;
for P2, the empty designator; for P3, the closed-choice scope identifier;
for P4, the malformed-object diagnostic). Repair (§5.3.7) operates on the
matched-element set returned by P1, P2, or P4; P3 produces ades_contradic-
tion_unresolved without invoking repair.
```

This text is **not new matter relative to §5.3.6**; it is a re-expression in predicate form. Per `STRATEGY_MEMO.md` §3 R1.c, attorney should confirm whether predicate-form re-expression of already-disclosed categories qualifies as continuation matter or CIP matter; the conservative classification is CIP.

## R1.d — New: contradiction-detection rules beyond the four ADES categories

Proposed new section to be inserted as new §5.3.6-ter ("Cross-Phase Contradiction Detection"):

```
5.3.6-ter Cross-Phase Contradiction Detection

Beyond the decision-space contradictions of §5.3.6, the engine evaluates
contradictions that arise across phase outputs in a single session. Six
named cross-phase contradiction rules are evaluated after the final
analytical phase completes and before the delivery gate:

  R1 — tier_assertion_mismatch:
        A phase asserts an identity-tier or legal-risk-tier value that
        contradicts the tier assigned by the classification phase of §5.11.
        Severity: blocking.

  R2 — constraint_inversion:
        A later phase outputs a recommendation that violates the dominant
        constraint identified by the constraint-selection phase. Severity:
        blocking.

  R3 — tonal_register_drift:
        The packaging-family phase produces output whose tonal register
        does not match the tone code (§5.11.4-bis) detected on the input,
        as measured by re-running the tonal classifier on the proposed
        output and comparing labels. Severity: repairable (re-package).

  R4 — phase_family_contamination:
        A phase produces output exhibiting markers characteristic of a
        different phase family than its assigned family (e.g., a literal-
        observation phase emitting symbolic-interpretation language).
        Severity: repairable (re-execute phase with stricter prompting).

  R5 — confidence_floor_violation:
        A phase reports a confidence score below the per-phase configured
        floor while still emitting a non-null output. Severity: blocking
        unless the IDM gate has activated for the session.

  R6 — certificate_precondition_violation:
        At certificate generation, any field required by §5 (session
        identity, user input hash, constraint tournament data, validated
        decision output, synthesis output, per-validator results, time-
        stamp chain) is missing or malformed. Severity: blocking.

Each rule produces an audit-log entry containing the rule identifier, the
phase identifiers involved, the matched evidence, and the severity. Block-
ing rules force ades_contradiction_unresolved or, for R6, a categorical
skip code from the §5 enumerated certificate-skip set. Repairable rules
trigger a single re-attempt at the affected phase before escalating to
blocking.
```

The six-rule cross-phase contradiction set R1–R6 above is aspirational/CIP-only per the Production Verification Log at the top of this file: no production correlate exists at the continuation drafting date. Filing this rule set creates a prosecution-binding commitment.

## R1 — Anchors for §112(a) support of any continuation-classified portion

| Continuation element | Parent anchor (line range) | §112(a) sufficiency note |
|---|---|---|
| Tone-code propagation into phase context (general) | `specification.txt` lines 1377–1383 + Claim 6 | Sufficient. |
| Predicate-form expression of P1–P4 | `specification.txt` lines 776–793 | Sufficient (re-expression). |
| Repair behavior referenced in §5.3.6-bis | `specification.txt` lines 795–810 | Sufficient. |
| Audit-log fields referenced in §5.11.4-bis (phase id, phase family, ...) | `specification.txt` §5.11.7 + Claim 7 | Sufficient. |
| Codified TC1–TC8 enumeration | None — new matter | CIP only. |
| Cross-phase rules R1–R6 | None — new matter | CIP only. |
