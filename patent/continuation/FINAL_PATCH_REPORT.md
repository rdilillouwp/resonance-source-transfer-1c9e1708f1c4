> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# FINAL PATCH REPORT — Round 6

This report documents the round-6 surgical patch applied to the patent filing package. The objective of round 6 was to make the package consistently frame the invention as a **non-bypassable system-wide invariant enforcement architecture for machine-generated or programmatically generated outputs**, while preserving every prior round's hardening (rounds 1–5) intact.

The package after round 6 comprises:

- `CLAIMS.md` — 38 claims (3 independent, 35 dependent).
- `PATENT_SPECIFICATION.md` — adds [0013b]; sweeps generic uses of "single chokepoint write" to "single authorized persistence pathway".
- `ABSTRACT.md` — re-opened on the broader output framing; adds the system-wide invariant statement and the failure-mode sentence.
- `DRAWINGS.md` — component 150 renamed; component 470 re-described.
- `APPLICATION_DATA_SHEET.md` — claim count updated to 38; counsel-note inventorship reference re-aligned to current canonical terminology.
- `FIGURES_INSTRUCTIONS.md` — unchanged; its references to "single chokepoint writer" describe the disclosed-embodiment realization and are not in conflict with the broadened terminology of CLAIMS.md and the specification.
- Prior reports `HARDENING_REPORT.md` (round 4) and `FINAL_CONSISTENCY_REPORT.md` (round 5) — preserved as-is and appended to the published PDF for the historical record.

---

## 1. Why round 6 was undertaken

Rounds 1–5 produced an internally consistent and structurally stronger application. However, on a final read, three framing weaknesses remained:

1. **Subject-matter framing.** The independent-claim preambles still used "artificial-intelligence output governance system"/"artificial-intelligence-generated output", which is narrower than the disclosure supports. The claimed enforcement architecture is independent of the producer's identity and applies equally to any machine-generated or programmatically generated output.

2. **System-wide invariant articulation.** The package described the chokepoint write, the single coercion site, the orthogonal write asserts, and the multi-boundary integrity function as separate enforcement mechanisms. It did not, in a single place, state the **non-bypassable system-wide invariant** that those mechanisms jointly enforce: *no externally observable output may exist in a state logically inconsistent with the authoritative release-state record.* That invariant is the unifying structural property of the invention and needed to appear as a first-class element in Claim 1, as a numbered method step in Claim 2, in the Summary, and in the Abstract.

3. **Failure-mode coverage.** The package's enforcement language was implicitly "happy-path." It did not explicitly state how the same invariant is upheld under ambiguity, validation failure, conflict between the embedded mirror and the canonical field, incomplete processing, or unknown release-state values. A new dependent claim (Claim 38) and parallel language in [0013b] and the abstract close that gap.

---

## 2. Inventory of changes

### 2.1 `CLAIMS.md`

| # | Change | Rationale |
|---|--------|-----------|
| C1 | Definitions paragraph: "authoritative release-state record" broadened from "a single record on a transactional substrate" to "a canonical system state, implemented as a single transactional record, a logically authoritative record, or a deterministic state derived from an append-only event log". | Aligns the claim-side definition with the storage-agnostic disclosure of [0073] and with dependent Claim 36, removing a lingering implication that the authoritative record must be a single DB row. |
| C2 | Claim 1 preamble: "computer-implemented artificial-intelligence output governance system" → "computer-implemented output governance system for machine-generated or programmatically generated output". | Subject-matter scope. |
| C3 | Claim 2 preamble: "release of artificial-intelligence-generated output" → "release of machine-generated or programmatically generated output". | Subject-matter scope. |
| C4 | Claim 1: new element added between the canonical-source-of-truth contract clause and the projection-layer cross-surface consistency clause — "a **non-bypassable system-wide invariant** enforced by the system requiring that no externally observable output exist in a state logically inconsistent with the authoritative release-state record, the invariant being upheld by the single authorized persistence pathway controlling all mutations of the authoritative release-state record and by the single shared coercion site controlling all reads of the authoritative release-state record by surfaces of the projection layer, such that any candidate output, mutation, or surface state inconsistent with the authoritative release-state record is structurally barred from external exposure". | Promotes the unifying invariant to an enumerated Claim 1 element, structurally tying the persistence-side and projection-side mechanisms together. |
| C5 | Claim 2: new step **(f)** inserted before the prior output-integrity step, with the prior **(f)** renumbered to **(g)**. New (f): "**enforcing a system-wide invariant** such that no externally observable output exists in a state logically inconsistent with the authoritative release-state record, the invariant being maintained by routing every mutation of the authoritative release-state record through the single authorized persistence pathway and every read of the authoritative release-state record by a projection-layer surface through the single shared coercion site". | Method-side parallel of C4. |
| C6 | Section heading "Single chokepoint write and four-assert validation" → "Single authorized persistence pathway and orthogonal write-validation invariants". | Heading was the last generic use of the embodiment phrase; aligns with CLAIM 1 element labeling. |
| C7 | Claim 21: "the closed-vocabulary release-reason value persisted by the chokepoint write" → "persisted through the single authorized persistence pathway". | Generic reference, brought into alignment. |
| C8 | New Claim 38 appended under new heading "Failure, ambiguity, and unknown-value enforcement of the system-wide invariant" — recites that on ambiguity, mirror/canonical conflict, validator failure, incomplete processing, or unknown release-state value, the enforcement layer upholds the invariant by one or more of: blocking publication, downgrading through the single authorized persistence pathway, substituting a constrained safe-fallback output, withholding the candidate, or folding to the typed sentinel at the single shared coercion site. | Closes the failure-mode gap and makes the invariant defensively claimed. |

Claim count: 37 → 38. Independent claims unchanged at 3. Dependent claims: 34 → 35.

### 2.2 `PATENT_SPECIFICATION.md`

| # | Change | Rationale |
|---|--------|-----------|
| S1 | [0007] generic "no single chokepoint through which all writes to terminal truth must pass and no build-time check that the chokepoint property holds" → "no single authorized persistence pathway through which all writes to terminal truth must pass and no build-time check that the single-pathway property holds". | Background → problem statement aligned with claim terminology. |
| S2 | [0009] "through a single chokepoint write protected by orthogonal pre- and in-write asserts" → "through a single authorized persistence pathway protected by orthogonal pre- and in-write asserts"; "the same single chokepoint" → "the same single authorized persistence pathway". | Need-statement aligned with claim terminology. |
| S3 | [0010](b) "through a single chokepoint write that is the only authorized path" → "through a **single authorized persistence pathway** that is the only authorized path"; the authoritative-record definition expanded to "a canonical system state implemented as a single transactional row, a logically authoritative record, or a deterministic state derived from an append-only event log". | Summary-side claim alignment plus storage-agnostic record definition. |
| S4 | [0012] "route through the same single chokepoint write" → "route through the same single authorized persistence pathway". | Summary-side recovery-worker language aligned. |
| S5 | New paragraph **[0013b]** added after [0013a]: states the system-wide invariant, names the two non-bypassable enforcement points (single authorized persistence pathway; single shared coercion site), and enumerates the failure-mode behaviours (block, downgrade, substitute, withhold, fold to sentinel). | Lifts the invariant statement into the Summary so the specification, the claims, and the abstract all carry it. |
| S6 | [0034] "the chokepoint write of Section 6 is the system-wide source of truth" → "the single authorized persistence pathway of Section 6 is the system-wide source of truth"; the surrounding sentence rephrased so the persisted row is described as "the disclosed-embodiment realization of the **authoritative release-state record** — defined more generally as the canonical system state ... implementable as a single transactional row, a logically authoritative record, or a deterministic state derived from an append-only event log per the alternative embodiments of paragraph [0073]". | Detailed-Description definitional alignment with the broadened claim term. |
| S7 | [0071] alternative-embodiment language: "the build fails if any second production caller of the chokepoint write appears" → "any second production caller of the single authorized persistence pathway appears". | Final generic occurrence in alt-embodiments. |

[0050] (the disclosed-embodiment definitional paragraph that explicitly equates "single named writer," "single chokepoint write," and "writer chokepoint" to the single authorized persistence pathway) and the section-6.3 heading "The four asserts that gate the chokepoint" are intentionally **left intact**: they describe the disclosed embodiment in its own terms and provide explicit antecedent basis between the embodiment and the claim language.

### 2.3 `ABSTRACT.md`

The abstract was rewritten as a single-paragraph reframe within the existing 150–250-word envelope:

- Opening clause now reads "machine-generated or programmatically generated output, including artificial-intelligence-generated output" (was AI-generated only).
- Adds the invariant sentence: "enforces a non-bypassable system-wide invariant requiring that no externally observable output exist in a state logically inconsistent with the authoritative release-state record".
- Adds the failure-mode sentence: "On ambiguity, conflict, validation failure, incomplete processing, or any unknown release-state value, the system upholds the same invariant by preventing publication, downgrading the release-state classification, substituting a constrained output, withholding the candidate, or folding the value to the typed sentinel before external exposure."
- Preserves the "no surface independently re-derives" assurance.
- "Background recovery workers route through the same chokepoint" → "Background recovery workers route through the same single authorized persistence pathway".
- Authoritative release-state record described as "a canonical system state implementable as a single transactional row, a logically authoritative record, or a deterministic state derived from an append-only event log".

### 2.4 `DRAWINGS.md`

- Component **150** label changed from "Single chokepoint writer" to "**Single authorized persistence pathway**", with the description noting the disclosed-embodiment realization as the single named writer function `persistTerminalOutcome` and that every mutation routes through 150.
- Component **470** rewritten as "Defense-in-depth invocation at the single authorized persistence pathway" and the description re-phrased to refer to "150 of FIG. 1 (the single authorized persistence pathway)".

`FIGURES_INSTRUCTIONS.md` retains its references to "Single chokepoint writer" and "chokepoint writer 150" because those instructions describe how to draw the disclosed-embodiment realization. Per the round-6 brief, terminology in the formal-drawings build instructions does not need to be re-aligned where it does not contradict the broadened claim language.

### 2.5 `APPLICATION_DATA_SHEET.md`

- Total claim count: 37 → **38**.
- Dependent claim count and `Claims 4–37` reference: → **35** dependent and `Claims 4–38`.
- Counsel-note inventorship line re-aligned: "single chokepoint write with four orthogonal asserts" → "single authorized persistence pathway gated by orthogonal write-validation invariants ... and the non-bypassable system-wide invariant".

---

## 3. Properties verified after round 6

1. **Single-document inventory check.** Every reference to total claim count, last claim number, or "Claims 4–N" range across the package now reads 38 / 4–38 consistently.
2. **Numbering integrity.** Claims 1–37 retain their identifiers; Claim 38 is appended cleanly under a new dependent-claim heading. Claim 2's renumbering of step (f)→(g) is the only intra-claim renumbering and it does not break any cross-claim reference (no other claim cites Claim 2's step letters by name).
3. **Antecedent basis.** "Non-bypassable system-wide invariant" is introduced as an enumerated Claim 1 element; Claim 38 then refers back to it as "the non-bypassable system-wide invariant" with proper antecedent basis. "Single authorized persistence pathway" and "single shared coercion site" remain defined in the definitions paragraph and are now reused, with consistent capitalization, in [0013b], the new Claim 1 element, the new Claim 2 step (f), the abstract, and Claim 38.
4. **Specification ↔ claim alignment.** Every generic invocation of "chokepoint write" outside the explicit disclosed-embodiment paragraph [0050] and the section-6.3 heading has been converted to the canonical claim term. The two retained instances are the embodiment-naming definitional paragraph and a section heading whose body text already uses the canonical claim term.
5. **No regression of prior rounds' work.** Round 4's hardening (terminology lock, alternative-embodiment paragraph, FIG. 5 export-boundary alignment, recovery-worker scope) and round 5's final-consistency edits (claim numbering, ADS counts, definitions paragraph) remain in place. Round 6 only adds, broadens, or aligns; it does not delete or weaken any prior-round substantive content.

---

## 4. Files newly produced or updated

```
.local/patent/CLAIMS.md                   (38 claims; Claim 1 element added; Claim 2 step f added; Claim 38 added; heading and Claim 21 wording aligned)
.local/patent/PATENT_SPECIFICATION.md     ([0013b] added; six chokepoint→pathway sweeps; [0010](b) and [0034] record-definition broadened)
.local/patent/ABSTRACT.md                 (reframed; invariant + failure-mode sentences added; substrate broadened)
.local/patent/DRAWINGS.md                 (150 renamed; 470 re-described)
.local/patent/APPLICATION_DATA_SHEET.md   (count → 38; counsel-note inventorship line re-aligned)
.local/patent/FINAL_PATCH_REPORT.md       (this document; round 6)
```

The mirrored copies under `patent/continuation/` are byte-for-byte identical to the corresponding `.local/patent/` files after this round.

The published PDF (`exports/patent_filing_package.pdf`) was rebuilt to reflect all round-6 edits and to append `HARDENING_REPORT.md` (round 4), `FINAL_CONSISTENCY_REPORT.md` (round 5), and `FINAL_PATCH_REPORT.md` (round 6) for the complete editorial trail.

---

## 5. Status

The patent filing package is, after round 6, ready for counsel review.

The two follow-ups already on file remain open and out of scope for round 6:

- formal drawings (figures), and
- a §112 cleanup pass (typography, antecedent micro-fixes, line-numbering for filing).

No further document-side edits are anticipated as part of the editorial track that produced rounds 1–6.
