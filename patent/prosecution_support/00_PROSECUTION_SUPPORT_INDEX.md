> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Prosecution Support Package — Index
## RESONANCE Runtime Engine — USPTO CIP of 63/804,085

This directory contains nine prosecution-support documents prepared for attorney use during CIP preparation and prosecution. These are targeted, actionable materials — not general descriptions. Each document is keyed to specific claims, specification sections, and implementation files.

---

## Suggested Attorney Reading Order

### Before Any Prosecution Work
1. **`09_USPTO_READINESS_AUDIT.md`** — Start here. Identifies all BLOCKING items that must be resolved before filing, followed by HIGH and MEDIUM recommendations. Includes formal requirements checklist, fee estimates, and overall readiness assessment.

### During Specification Review
2. **`01_TERMINOLOGY_NORMALIZATION.md`** — Canonical terminology map. Identifies every inconsistent term across claims and spec, with recommended replacements. Perform global find/replace actions before filing.
3. **`04_OVER_LIMITING_LANGUAGE_AUDIT.md`** — Every "always," "mandatory," "required," "exactly," "deterministic," and "fixed" in the claims and spec, with recommended broader alternatives. Priority-ranked.

### During Claims Review
4. **`02_101_HARDENING_PASS.md`** — §101 analysis of every at-risk claim. Provides specific rewrite recommendations and prepared Alice step 1/step 2 arguments. Claim 15 requires urgent attention.
5. **`03_CLAIM_SUPPORT_MAPPING.md`** — Maps every claim limitation to its specification section and implementation file. Flags weak-support areas. Use to respond to §112 rejections.

### During Specification Drafting / Supplement
6. **`05_EMBODIMENT_EXPANSION.md`** — Per-subsystem alternate embodiments. Add to §19 Alternative Embodiments before filing to maximize embodiment coverage and support continuation applications.
7. **`06_FIGURE_GENERATION_PLAN.md`** — Nine additional suggested figures (FIG. 23–31) with component descriptions, data flows, and patentability rationale. Priority-ranked for production.

### During Strategy Planning
8. **`07_PATENTABLE_CORE_IDENTIFICATION.md`** — Ranks 12 patentable cores by novelty, §101 strength, design-around difficulty, and commercial importance. Core priority matrix at the end.
9. **`08_CONTINUATION_STRATEGY.md`** — Eight continuation families with claim targets, commercial justification, and filing timeline. Includes divisional strategy if restriction requirement issues.

---

## Document Summary

| File | Content | Priority |
|------|---------|----------|
| `01_TERMINOLOGY_NORMALIZATION.md` | 6-tier canonical term map; inconsistency register with 14 items requiring pre-filing normalization | HIGH |
| `02_101_HARDENING_PASS.md` | §101 risk assessment for every claim; Alice step 1/2 arguments; claim-by-claim rewrite recommendations | URGENT |
| `03_CLAIM_SUPPORT_MAPPING.md` | Claim-to-spec-to-code mapping for all 39 claims; 10 weak-support items identified | HIGH |
| `04_OVER_LIMITING_LANGUAGE_AUDIT.md` | 25+ over-limiting instances with severity ratings; priority action list | HIGH |
| `05_EMBODIMENT_EXPANSION.md` | 40+ alternate embodiments for 9 major subsystems; continuation-reserved embodiments | MEDIUM |
| `06_FIGURE_GENERATION_PLAN.md` | 9 suggested additional figures (FIG. 23–31); component descriptions, data flows, patentability rationale | MEDIUM |
| `07_PATENTABLE_CORE_IDENTIFICATION.md` | 12 patentable cores ranked by strength; core priority matrix | HIGH |
| `08_CONTINUATION_STRATEGY.md` | 8 continuation families; divisional strategy; filing timeline | MEDIUM |
| `09_USPTO_READINESS_AUDIT.md` | 10 blocking items; formal requirements audit; prosecution risk assessment; overall readiness score | URGENT |

---

## Critical Actions Before Filing (Summary)

| # | Action | From |
|---|--------|------|
| 1 | Rename Claim 15 title from "cognition" to "inference preparation" | §101 Hardening |
| 2 | Replace "always set to false" with "set to false by default" (Claim 38) | Over-Limiting Audit |
| 3 | Replace "exactly one" with "a single publication state selected from" (Claim 13) | Over-Limiting Audit |
| 4 | Replace all "mandatory" → "defined" in spec and claims | Terminology + Over-Limiting |
| 5 | Add input substitution attack description to spec §16 | Claim Support Mapping |
| 6 | Add multi-version proof schema description to spec §16 | Claim Support Mapping |
| 7 | Add credibility asymmetry threshold definition to spec §18 | Claim Support Mapping |
| 8 | Render FIG. 19–22 to patent-compliant SVG/PDF | Readiness Audit |
| 9 | Prepare and sign Inventor Declaration (PTO/AIA/08) | Readiness Audit |
| 10 | Prepare and sign Micro-Entity Certification (PTO/SB/15A) | Readiness Audit |
| 11 | Conduct professional prior art search and prepare IDS | Readiness Audit |
| 12 | Calculate and arrange filing fee payment | Readiness Audit |
