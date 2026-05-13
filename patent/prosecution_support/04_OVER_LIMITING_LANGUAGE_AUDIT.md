> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Prosecution Support: Over-Limiting Language Audit

## Purpose
Identify every instance of language that unnecessarily narrows claim scope without a corresponding technical requirement. These words create prosecution estoppel and can be used by defendants to design around the claims. Each instance is flagged with a recommended broader alternative and a risk assessment.

## Severity Ratings
- **CRITICAL:** Examiner or court will likely read this as a hard limitation that narrows the claim to a single embodiment. Must fix before filing.
- **HIGH:** Creates significant design-around opportunity. Strong recommendation to replace before filing.
- **MEDIUM:** Arguable but leaves a risk. Recommend replacing in pre-filing review.
- **LOW:** Minor issue; acceptable if technically justified.

---

## Absolute Terms Audit

### "always" — CRITICAL

| Location | Current Language | Risk | Recommended Replacement |
|----------|-----------------|------|------------------------|
| Claim 38 | "the inevitability determination produced by the pattern-based fallback is **always** set to false" | Absolute rule — a defendant could argue any embodiment where fallback sets inevitability to true doesn't infringe | "the inevitability determination produced by the pattern-based fallback is set to false by default" OR "is set to a false value" |
| Abstract | "a validation gate that **must** be satisfied before the subsequent phase begins" | "Must" = absolute; narrows to synchronous sequential enforcement only | "is evaluated for satisfaction before the subsequent phase begins" |

---

### "mandatory" — HIGH

| Location | Current Language | Risk | Recommended Replacement |
|----------|-----------------|------|------------------------|
| Claim 15 | "executing a **mandatory** cognitive pipeline" | "Mandatory" implies the pipeline can never be skipped — but the codebase has the IDM path that bypasses it; this could be cited as prior art against the claim | "executing a **defined** pre-phase inference preparation pipeline" |
| Claim 4 | "enforcing a **mandatory** abstraction rule" | Narrows to a rule that applies 100% of the time with no exceptions | "enforcing an **abstraction enforcement rule** configured to cause..." |
| Spec §11 | "**mandatory** cognitive pipeline" (multiple occurrences) | Internal spec over-narrows; carries into claim construction | Replace all with "defined pre-phase pipeline" |

---

### "required" — HIGH

| Location | Current Language | Risk | Recommended Replacement |
|----------|-----------------|------|------------------------|
| Claim 1 | "upon failure of a **required** processing phase to satisfy its validation gate" | "Required" implies existence of a category of phases — implied distinction from "optional" phases could limit scope | "upon failure of a designated processing phase to satisfy its validation gate" OR "upon failure of a processing phase that is designated as enforcement-level to satisfy its validation gate" |
| Claim 4 | "the artificial intelligence is **required** to substitute outcome-describing language" | "Required" = absolute obligation; narrows to always-applying rule | "the artificial intelligence is **configured** to substitute" OR "is caused to substitute" |
| Claim 11 | "the strong band **requires** a strong grounding ratio above a first threshold" | "Requires" = hard dependency; narrows to exactly these criteria | "the strong band **is conditioned on** a strong grounding ratio above a first threshold" OR "is assigned when the strong grounding ratio is above a first threshold" |
| Spec §23 | "these phases are **required** to maintain a high entity overlap ratio" | Carries into spec → claim construction for claim 35 | Replace with "these phases are configured to enforce a high entity overlap ratio" |

---

### "exactly" / "only" — HIGH

| Location | Current Language | Risk | Recommended Replacement |
|----------|-----------------|------|------------------------|
| Claim 13 | "resolution of a publication state to **exactly one** of a certified state, an advisory state, or a withheld state" | "Exactly one" implies a system that simultaneously produces two states doesn't infringe, or that any additional state breaks infringement | "resolution of a publication state to **a single** publication state selected from the group consisting of a certified state, an advisory state, and a withheld state" |
| Claim 5 | "produces a response using **only** the set of permitted disclosures, **without producing any content** from the set of prohibited disclosures" | "Only" + "without any" is absolute; a single prohibited token could break infringement | "produces a response **primarily** using the set of permitted disclosures and **substantially free of** content from the set of prohibited disclosures" — OR maintain as-is if this absolute exclusion is core to the invention's anti-abuse function (defensible) |
| Claim 4 | "without per-call reactivation" | "Without" = absolute negative — argues that any system that re-injects the NDL per call doesn't infringe | Consider deleting — the inventive concept is the injection itself, not the absence of re-injection |

---

### "fixed" — MEDIUM

| Location | Current Language | Risk | Recommended Replacement |
|----------|-----------------|------|------------------------|
| Claim 15 | "in a **fixed** sequential order" | "Fixed" implies the order is hardcoded and cannot vary across embodiments | "in a **defined** sequential order" OR "in a **specified** sequential order" |
| Spec §11 | "**fixed** sequential order" (multiple) | Carries into claim construction | Replace globally with "defined sequential order" |

---

### "deterministic" — MEDIUM

| Location | Current Language | Risk | Recommended Replacement |
|----------|-----------------|------|------------------------|
| Claim 15 title | "**deterministic** pre-phase artificial intelligence cognition" | "Deterministic" implies identical inputs always produce identical outputs — probabilistic AI components could prevent infringement finding | "**systematic** pre-phase inference preparation" OR "**reproducible** pre-phase inference preparation" |
| Claim 30 body | "each dimension being resolved **deterministically** from fields of the decision state object" | Same risk — if any dimension uses a random seed or probabilistic component, non-infringement could be argued | "each dimension being resolved **from** fields of the decision state object" (delete "deterministically" — the claim structure already implies determinism) |
| Claims 39 | Title uses "deterministic decision class convergence" | Same | "systematic decision class convergence" |
| Spec §11 | "**Deterministic** Cognitive Pipeline" | Section title | "**Systematic** Pre-Phase Inference Pipeline" |
| Abstract | "**deterministic** multi-phase artificial intelligence output governance" | | "**systematic** multi-phase artificial intelligence output governance" |

---

### "critical" — MEDIUM

| Location | Current Language | Risk | Recommended Replacement |
|----------|-----------------|------|------------------------|
| Claim 11 | "a count of **critical** unverified claims" | "Critical" is undefined — what makes a claim "critical"? Gives examiner a §112(b) indefiniteness target | "a count of **high-priority** unverified claims" OR define in the spec: "a count of unverified claims that are classified by the governance system as having high influence on the output confidence" |
| Claim 11 | "no **critical** unverified claims" | Same definiteness risk | "no unverified claims classified as high-influence by the governance system" |

---

### Numeric Specificity — MEDIUM

| Location | Current Language | Risk | Recommended Replacement |
|----------|-----------------|------|------------------------|
| Claim 34 | "promotion threshold is **three**" | Hardcodes three occurrences; easy design-around (use four) | This is a dependent claim — acceptable to be specific here. Independent claim 33 uses "promotion threshold" without specifying the value. ✓ |
| Claim 31 | "first threshold is **0.85** and the second threshold is **0.30**" | Hardcodes specific values; easy design-around (use 0.84 or 0.31) | This is a dependent claim — acceptable. Independent claim 30 uses "first threshold" and "second threshold" without values. ✓ |
| Claim 37 | "defined time budget of **less than one second**" | Hardcodes sub-1s; design around with 1.001 seconds | This is an independent claim. Recommend: "within a defined time budget" (delete the specific duration from the independent claim; add it to a new dependent claim) |

---

### Structural Absolutes — MEDIUM

| Location | Current Language | Risk | Recommended Replacement |
|----------|-----------------|------|------------------------|
| Claim 13 | "**no** enforcement layer in the strictly ordered sequence **may** be skipped, reordered, or bypassed" | Double absolute — "no" + "may" creates a per se rule; any skip for any reason (including a trivially empty layer) breaks infringement | "the governance system is configured to execute the enforcement layers in the strictly ordered sequence without skipping, reordering, or bypassing any enforcement layer **unless** a recovery procedure is invoked" |
| Claim 13 | "**rather than** bypassing the failing enforcement layer" | Prohibition on bypass as an absolute | "wherein the recovery procedure is executed in place of a layer bypass" |

---

### "necessary" / "sufficient" — LOW

| Location | Current Language | Risk | Recommended Replacement |
|----------|-----------------|------|------------------------|
| Claim 4 | "sufficient detail to enable reconstruction" | "Sufficient" is subjective — what level of detail is sufficient? §112(b) definiteness risk | "detail that, in combination, enables a person skilled in the art to implement the governance system's internal processing architecture without access to the governance system's source code" |

---

## Abstract-Level Over-Limitation

The Abstract currently reads:
> "A system and method for **deterministic** multi-phase artificial intelligence output governance... **a validation gate that must be satisfied** before the subsequent phase begins..."

**Recommended abstract rewrite (first two sentences):**
> "Systems and methods for multi-phase artificial intelligence output governance are disclosed. A server-side execution governance system classifies incoming user inputs by complexity tier and routes each session to a sequential execution route comprising a plurality of processing phases, each phase being evaluated against a phase-specific validation gate before a subsequent phase is permitted to execute."

---

## Priority Action List for Attorney

| Priority | Action | Claim(s) |
|----------|--------|----------|
| 1 — CRITICAL | Replace "always set to false" with "set to false by default" | 38 |
| 2 — CRITICAL | Replace "exactly one" with "a single publication state selected from" | 13 |
| 3 — HIGH | Replace all "mandatory" with "defined" / "specified" | 15, 4 |
| 4 — HIGH | Replace all "required" (as absolute obligation) with "configured" / "designated" | 1, 4, 11 |
| 5 — HIGH | Replace "fixed sequential order" with "defined sequential order" | 15 |
| 6 — MEDIUM | Replace "deterministic" with "systematic" / "reproducible" | 15 title, 30, 39, Abstract |
| 7 — MEDIUM | Define "critical" or replace with "high-influence" | 11 |
| 8 — MEDIUM | Move sub-1s timing from independent claim 37 to a new dependent claim | 37 |
| 9 — MEDIUM | Soften "no enforcement layer may be skipped" absolute | 13 |
| 10 — LOW | Strengthen "sufficient detail" with objective standard | 4 |
