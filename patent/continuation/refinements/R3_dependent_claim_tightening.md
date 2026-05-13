> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# R3 — Tightened Cat-A Dependent-Claim Fallback Positions

**Audit origin:** `patent/SELF_AUDIT.md` Section H.3 item 3 and Section E Risk 3.
**Parent disclosure anchors:** Provisional 63/804,085 (apparel/creative-AI literal embodiments) + parent utility `specification.txt` §5.11 ("Provisional Coverage Map").
**Filing classification:** Continuation. All R3 dependents narrow toward provisional-supported language; none introduce new matter.
**Effective date for R3 dependents:** May 12, 2025 (Category A, inherited from base claims 1, 2, 3).

## R3 — Strategy

The audit Risk 3 entry warns that Claims 1–3 of `claims-trimmed.md` use generalized language ("phase family", "validator chain", "structural-deviation rule") that may exceed the provisional's literal apparel/creative-AI register. The current Claims 4–7 are dependents on Claim 2 that provide some narrowing (resonance refinement, phase-family enumeration, symbolic/tonal context propagation, audit-log per-phase recording) but do not provide a complete §112(a) fallback ladder.

R3 adds **eight new dependent claims** (proposed Claims 4'–11' in `draft_claims_additions.md`, replacing existing Claims 4–7 and adding four further dependents) that:

1. Track provisional language more literally where the provisional was specific.
2. Bind generic terms ("phase family", "validator chain") to the provisional's named instances.
3. Narrow the validator chain to the specific validators the provisional identified.
4. Bind "identity tier" and "legal risk tier" to the specific tier names and meanings the provisional used.
5. Bind "dominant constraint" to the provisional's selection algorithm.
6. Provide additional Method-class and CRM-class dependents (parent's Claims 4–7 are System-only).

## R3 — Proposed tightened dependent claims (replacing Claims 4–7)

The following replace `claims-trimmed.md` Claims 4–7 in the continuation. Each is a dependent claim of Claim 2 (the Cat-A System independent) unless otherwise marked. Each anchors to a specific paragraph of the parent specification, identifying the provisional-supported narrower scope.

### Claim 4' (dependent on Claim 2) — Iterative Resonance Refinement (replaces existing Claim 4)

The system of Claim 2, wherein the multi-phase recursive processing engine is further configured to evaluate, after each said locked analytical phase, a degree-of-resonance score by comparing a representation of the current candidate output against a representation of the user input text string along at least a symbolic-register axis and a tonal-register axis; to inject one or more additional refinement phases into the ordered sequence when the degree-of-resonance score falls below a configurable resonance threshold; and to terminate the ordered sequence when the degree-of-resonance score meets or exceeds the resonance threshold.

*Anchor:* `specification.txt` §5.11.6 lines 1393–1400 (resonance convergence). Tighter than current Claim 4 because (a) it specifies the two axes (symbolic + tonal) along which resonance is measured, mirroring §5.11.4, and (b) it specifies that the threshold is configurable, mirroring the provisional's tunable convergence behavior.

### Claim 5' (dependent on Claim 2) — Five-Family Phase Taxonomy (replaces existing Claim 5)

The system of Claim 2, wherein the plurality of phase families consists of: (i) a decision family for phases performing constraint analysis and outcome selection; (ii) a symbolic-interpretation family for phases performing symbolic and emotional register analysis; (iii) a literal-observation family for phases performing objective factual extraction; (iv) a media-analysis family for phases performing content-object analysis; and (v) a packaging family for phases performing output formatting; and wherein each said locked analytical phase is assigned to exactly one of the five families.

*Anchor:* `specification.txt` §5.11.3 + the family list already in current Claim 5. Tightened by closing the enumeration ("consists of" rather than "comprises at least") and by stipulating exclusive assignment, both of which the provisional supports.

### Claim 6' (dependent on Claim 2) — Symbolic & Tonal Context Propagation (replaces existing Claim 6)

The system of Claim 2, wherein the multi-phase recursive processing engine is further configured to extract a symbolic-register vector and a tonal-register vector from the user input text string using one or more symbolic-interpretation-family phases of Claim 5'; to store the extracted vectors in a phase-context object made available as input to each subsequently executed phase; and to constrain at least each packaging-family phase to produce output whose tonal-register vector, re-measured by re-executing the symbolic-interpretation-family extractor against the candidate output, falls within a configurable tonal-distance bound from the input tonal-register vector.

*Anchor:* `specification.txt` §5.11.4 lines 1377–1383 + the propagation language of current Claim 6. Tightened by (a) depending on Claim 5' rather than Claim 2 for the "symbolic interpretation phase" referent, (b) adding the re-measurement and bounded-distance constraint that mirrors the provisional's resonance check, and (c) specifying that the constraint applies at least to the packaging-family phase.

### Claim 7' (dependent on Claim 2) — Audit-Log Per-Phase Provenance (replaces existing Claim 7)

The system of Claim 2, wherein the multi-phase recursive processing engine is further configured to record, in the audit log, for each said locked analytical phase executed: (a) a phase identifier; (b) a phase-family designation drawn from the enumeration of Claim 5'; (c) an identity-tier designation drawn from the set { NONE, LOW, MEDIUM, HIGH }; (d) a legal-risk-tier designation drawn from a set of at least { intellectual-property, contractual-obligation, harm-potential }; (e) a timestamp; (f) a list of validators executed and their respective pass/fail results; (g) a count of retries performed; (h) a representation of the phase output; and (i) the symbolic-register vector and tonal-register vector of Claim 6' as they existed in the phase-context object at the time the phase executed.

*Anchor:* `specification.txt` §5.11.7 lines 1402–1408 + parent §5.1 description of identity tiers (lines 304–306) + current Claim 7. Tightened by enumerating the identity-tier and legal-risk-tier sets (mirroring the provisional's literal taxonomy) and adding the symbolic/tonal vector to the recorded fields.

## R3 — New dependent claims (Claims 8'–11')

These add four further fallback positions that did not exist in `claims-trimmed.md` Claims 4–7.

### Claim 8' (dependent on Claim 2) — Validator Chain Enumeration

The system of Claim 2, wherein the runtime validation chain of the structural-deviation rule consists of: (i) the heading validator, configured to verify presence of all required section headings as enumerated for the active phase family; (ii) the forbidden-pattern validator, configured to test the candidate output against a configurable set of forbidden surface patterns including at least summarization markers ("In summary", "TL;DR", "Key takeaway"), compression markers ("briefly", "in short"), and fallback-to-default markers identifying default-model behaviors; (iii) the completeness validator, configured to verify that each required output field for the active phase family is present and non-empty; and wherein the runtime validation chain executes the validators in the order (i) → (ii) → (iii) and, on failure of any validator, triggers the per-phase retry strategy.

*Anchor:* §5.11.4-equivalent provisional language on Section 0 enforcement; current Claim 1/2/3 already names the three validators generically. Tightening adds the named forbidden-pattern markers and the execution order.

### Claim 9' (dependent on Claim 2) — Retry Strategy Enumeration

The system of Claim 2, wherein the per-phase retry strategy is selected from a set consisting of: (i) rehydrate-then-repair, comprising re-loading the phase's required prior-phase outputs from the audit log and re-executing the phase against the rehydrated context; and (ii) repair-only, comprising re-executing the phase against the existing phase-context object without rehydration; and wherein the per-phase retry limit is set to a configurable maximum of at most three attempts before escalation to the hardlock state.

*Anchor:* current Claim 1/2/3 already describes the two-strategy set generically; tightening closes the enumeration and adds the explicit "at most three attempts" cap mirroring provisional language.

### Claim 10' (dependent on Claim 1) — Method-class counterpart of Claim 6'

The method of Claim 1, further comprising extracting a symbolic-register vector and a tonal-register vector from the user input text string in a symbolic-interpretation-family phase, storing the extracted vectors in a phase-context object made available to each subsequently executed phase, and constraining at least each packaging-family phase to produce output whose tonal-register vector, re-measured by re-executing the symbolic-interpretation-family extractor against the candidate output, falls within a configurable tonal-distance bound from the input tonal-register vector.

*Rationale:* `claims-trimmed.md` Claims 4–7 are System-only. The audit recommended providing matching Method and CRM dependents so that a §101 rejection of the System form does not leave the Cat-A subject matter without a fallback in the other statutory classes. Claim 10' provides the Method counterpart.

### Claim 11' (dependent on Claim 3) — CRM-class counterpart of Claim 7'

The non-transitory computer-readable medium of Claim 3, wherein the instructions further cause the computing system to record, in the audit log, for each said locked analytical phase executed: (a) a phase identifier; (b) a phase-family designation drawn from the five-family enumeration of decision, symbolic-interpretation, literal-observation, media-analysis, and packaging; (c) an identity-tier designation drawn from { NONE, LOW, MEDIUM, HIGH }; (d) a legal-risk-tier designation drawn from at least { intellectual-property, contractual-obligation, harm-potential }; (e) a timestamp; (f) a list of validators executed and their respective pass/fail results; (g) a count of retries performed; (h) a representation of the phase output; and (i) a symbolic-register vector and a tonal-register vector as they existed in a phase-context object at the time the phase executed.

*Rationale:* CRM-class counterpart of Claim 7' for the same reason as Claim 10'.

## R3 — Anchors for §112(a) support of each tightened dependent

| Claim | Specific anchor (line range or section) | Provisional-language tracking? |
|---|---|---|
| 4' | `specification.txt` §5.11.6 lines 1393–1400 | Yes — resonance convergence is a literal provisional concept. |
| 5' | `specification.txt` §5.11.3 + Claim 5 (current) | Yes — five-family taxonomy is in the provisional. |
| 6' | `specification.txt` §5.11.4 lines 1377–1383 | Yes — symbolic/tonal extraction is a literal provisional concept. |
| 7' | `specification.txt` §5.11.7 + §5.1 lines 304–306 | Yes — identity-tier and legal-risk-tier enumerations track provisional. |
| 8' | Provisional Section 0 enforcement language; parent §5 validator descriptions | Yes — three named validators are provisional-supported. |
| 9' | Provisional retry/hardlock pattern; parent §5 retry descriptions | Yes — two-strategy set is provisional-supported. |
| 10' | Same as Claim 6' (Method counterpart) | Yes. |
| 11' | Same as Claim 7' (CRM counterpart) | Yes. |

## R3 — Effect on the consolidated continuation claim set

The authoritative numbering for the consolidated continuation claim set is in `draft_claims_additions.md`. The mapping from the R3 working labels (4'–11') used above to the final continuation numbers is:

| R3 working label | Final continuation number (per `draft_claims_additions.md`) | Base claim | Tier |
|---|---|---|---|
| Claim 4' (Iterative Resonance Refinement) | **Claim 4** | Claim 2 | Cat-A |
| Claim 5' (Five-Family Phase Taxonomy) | **Claim 5** | Claim 2 | Cat-A |
| Claim 6' (Symbolic & Tonal Context Propagation) | **Claim 6** | Claim 2 | Cat-A |
| Claim 7' (Audit-Log Per-Phase Provenance) | **Claim 7** | Claim 2 | Cat-A |
| Claim 8' (Validator Chain Enumeration) | **Claim 11** | Claim 2 | Cat-A |
| Claim 9' (Retry Strategy Enumeration) | **Claim 12** | Claim 2 | Cat-A |
| Claim 10' (Method counterpart of 6') | **Claim 13** | Claim 1 | Cat-A |
| Claim 11' (CRM counterpart of 7') | **Claim 14** | Claim 3 | Cat-A |

The four new R1/R2 dependents introduced elsewhere in this package take final numbers **28, 29, 30, 31** in the consolidated set:

| Refinement | Final continuation number | Base claim | Tier |
|---|---|---|---|
| R1.b — Codified tone-code vocabulary | **Claim 28** | Claim 9 | Cat-B+ (CIP) |
| R1.b — TC4 ambiguity-density threshold | **Claim 29** | Claim 28 | Cat-B+ (CIP) |
| R1.d — Cross-phase contradiction rules | **Claim 30** | Claim 9 | Cat-B+ (CIP) |
| R2.b — Numeric W2–W5 step functions | **Claim 31** | Claim 9 | Cat-B (continuation) or CIP per attorney |

Carried-forward Cat-B dependents from the parent occupy Claims 15–27 (parent Claims 11–23). Total consolidated continuation claim count: **32** (6 independents + 8 R3 Cat-A dependents + 13 carried-forward Cat-B dependents + 4 new R1/R2 dependents at Claims 28–31 + 1 new cross-session pattern dependent at Claim 32, the latter added per the second-pass refinement integrating the one usable element from the user-supplied alternate spec). Excess-claim fee impact analyzed in `STRATEGY_MEMO.md` §4.

Important: the prior versions of this section referenced the new R1/R2 dependents as Claims 12–15 dependent on Claim 9 (and 6'). That working numbering has been retired in favor of the final numbering above. There is no R1/R2 dependent on Claim 6' in the consolidated set; tonal-register matching is fully covered within Claim 6 itself (the renumbered 6'), so a separate dependent for that purpose was unnecessary.
