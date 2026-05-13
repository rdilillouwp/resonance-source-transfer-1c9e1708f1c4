> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# CIP Document 04: Attorney Filing Checklist
## Continuation-in-Part of 63/804,085

---

## ⚠️ DEADLINE: May 12, 2026 — ONE DAY FROM TODAY

---

## Step 1 — Confirm Filing Strategy (Today)

- [ ] Confirm with inventor (Russell Dilillo) that a CIP is the right vehicle vs. straight non-provisional conversion
- [ ] Confirm inventor understands: CIP adds new matter; new matter carries CIP filing date, not May 12, 2025
- [ ] Confirm micro entity status still applies (income check for current calendar year)
- [ ] Decide whether to file a second provisional simultaneously as a backup for any new matter not captured in the CIP

---

## Step 2 — Assemble Application Documents

### Required for CIP filing:
- [ ] **Specification** — Use `CIP_02_DRAFT_CIP_SPECIFICATION.md` as base; attorney to: add formal section headers, verify enablement, integrate drawings references, ensure USPTO-compliant formatting
- [ ] **Claims** — Use `patent/claims/10_cip_claims.md` as base; attorney to: reformulate into proper claim syntax, verify antecedent basis, check dependency structure, confirm no inadvertent scope disclaimer
- [ ] **Abstract** — Draft is in `CIP_02`; attorney to confirm 150-word limit compliance
- [ ] **Drawings** — Commission formal drawings from patent draftsperson using Mermaid diagrams in `patent/diagrams/FIG_01–FIG_18.mmd` as reference; 18 figures total
- [ ] **Application Data Sheet (ADS)** — Include cross-reference to 63/804,085 in the ADS
- [ ] **Micro Entity Certification** — File fresh SB0015A if still qualifying; confirm current-year income
- [ ] **Filing fee** — Micro entity CIP filing fee (attorney to confirm current fee schedule at USPTO)

### Cross-reference language for ADS and spec:
> "This application claims the benefit of U.S. Provisional Application No. 63/804,085, filed May 12, 2025, entitled 'Urban Wolf Protocol: RESONANCE,' the contents of which are incorporated herein by reference in their entirety."

---

## Step 3 — Claims Review

- [ ] Review `patent/claims/10_cip_claims.md` — draft independent and dependent claims
- [ ] Review `CIP_03_CLAIMS_PRIORITY_MAP.md` — confirm which independent claims can argue May 12, 2025 priority
- [ ] Verify each independent claim is fully enabled by either: (a) the provisional spec, or (b) the CIP detailed description
- [ ] Confirm no claim uses terms that appear only in the CIP detailed description while being argued for the provisional priority date
- [ ] Check for 35 USC 112 written description support for all claim elements
- [ ] Ensure claims do not inadvertently read on prior art identified in `patent-handoff/10_PRIOR_ART_RESEARCH_QUESTIONS.md` and `patent/prior_art_notes/`

---

## Step 4 — Prior Art Check

- [ ] Review `patent-handoff/10_PRIOR_ART_RESEARCH_QUESTIONS.md` — 10 prior art question categories
- [ ] Review `patent/prior_art_notes/` — prior art notes already assembled
- [ ] Commission professional prior art search if not already done — particularly for:
  - Sequential phase AI execution pipelines
  - Cryptographic AI output provenance
  - Tiered confidence classification for AI output gating
  - Self-learning AI failure hardening
  - Forward-looking AI prediction verification (falsifiability ledger)
- [ ] Review `patent-handoff/15_OPEN_SOURCE_AND_DEPENDENCY_REVIEW.md` — open source components used in the system

---

## Step 5 — Trade Secret Decisions

- [ ] Review `patent-handoff/16_TRADE_SECRET_CANDIDATES.md` with inventor
- [ ] Confirm which of the following to protect vs. disclose:
  - ECPE dimension weights (exact floats)
  - SLFL severity thresholds (exact values)
  - Composite retrieval formula coefficients
  - Execution Governor classifier weights
  - Corrective rule similarity threshold
  - ECRE five-dimension alignment weights
  - Knowledge confidence composite scoring weights
- [ ] Ensure CIP specification describes each trade-secret system structurally without disclosing the specific protected values

---

## Step 6 — Inventorship

- [ ] Confirm Russell Dilillo is sole inventor, or identify any additional contributors to the conception of the claimed inventions
- [ ] For each independent claim, confirm which inventor(s) contributed to the conception of that specific claimed invention
- [ ] Document inventorship basis per claim (attorney work product)

---

## Step 7 — File

- [ ] File through Patent Center (patentcenter.uspto.gov)
- [ ] Upload: Specification + Claims + Abstract + Drawings + ADS + Micro Entity Cert + Fee authorization
- [ ] Confirm cross-reference to 63/804,085 appears in ADS
- [ ] Obtain Electronic Acknowledgement Receipt
- [ ] Confirm filing date stamped on or before May 12, 2026

---

## Step 8 — Post-Filing

- [ ] File Information Disclosure Statement (IDS) within 3 months with prior art identified in search
- [ ] Consider filing continuation/divisional strategy for any claims not pursued in this CIP
- [ ] Consider PCT filing if international protection desired (12 months from CIP filing date)
- [ ] Assess whether a second provisional covering any remaining new matter should be filed immediately after CIP to start a new 12-month window

---

## Key Document Reference

| Need | Document |
|------|---------|
| Technical understanding of all 80+ RESONANCE systems | `patent-handoff/` docs 01–40 |
| CIP specification draft | `CIP_02_DRAFT_CIP_SPECIFICATION.md` |
| Priority date analysis | `CIP_03_CLAIMS_PRIORITY_MAP.md` |
| Draft claims | `patent/claims/10_cip_claims.md` |
| Bridging narrative (provisional → CIP) | `CIP_01_CORRECTED_FRAMING.md` |
| Prior art questions | `patent-handoff/10_PRIOR_ART_RESEARCH_QUESTIONS.md` |
| Trade secret candidates | `patent-handoff/16_TRADE_SECRET_CANDIDATES.md` |
| Competitor comparison | `patent-handoff/18_COMPETITOR_AND_PRIOR_SYSTEM_COMPARISON.md` |
| Inventorship matrix | `patent-handoff/14_INVENTORSHIP_MATRIX.md` |
| Figures (Mermaid source) | `patent/diagrams/FIG_01–FIG_18.mmd` |
| Inventor information | `CIP_00_URGENT_DEADLINE_ALERT.md` |
