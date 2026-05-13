> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# Patent Filing Intake — RESONANCE Protocol

**Purpose:** Information you (the inventor) must supply or verify before submitting the application. Every `[USER: ...]` placeholder in this filing package must be replaced with your actual data before you click Submit on USPTO Patent Center. Every `[VERIFY: ...]` placeholder marks a fee, threshold, or USPTO procedural value that you must confirm against the live USPTO website on the day you file (USPTO updates fees periodically and an outdated value will cause rejection or wrong payment).

---

## 1. Inventor Identity (Required for ADS, Oath/Declaration, Micro Entity form)

| Field | Your value |
|---|---|
| Legal first name | `[USER: legal first name]` |
| Legal middle name (or initial) | `[USER: middle name or "(none)"]` |
| Legal last name | `[USER: legal last name]` |
| Suffix (Jr., Sr., III, etc.) | `[USER: suffix or "(none)"]` |
| City of residence | `[USER: city]` |
| State / Province of residence | `[USER: state]` |
| Country of residence | `[USER: country]` |
| Country of citizenship | `[USER: country of citizenship]` |
| Mailing address (street) | `[USER: street address]` |
| Mailing address (city / state / ZIP) | `[USER: city, state, ZIP]` |
| Email (USPTO correspondence) | `[USER: email]` |
| Phone (USPTO correspondence) | `[USER: phone]` |
| USPTO.gov account email (Patent Center login) | `[USER: USPTO account email]` |

**If there are co-inventors:** list every additional inventor in the same form. Each co-inventor must sign their own Oath/Declaration and (if claiming micro entity) their own Micro Entity certification. The package as drafted assumes a **single inventor**. If you have a co-inventor, tell the attorney during your consult — this changes the Oath form and the Micro Entity form requirements.

## 2. Title of the Invention

The title used throughout the package is:

**RESONANCE Protocol — Multi-Layered Artificial Intelligence Governance and Decision Analysis System with Cryptographic Hash-Chain Step Integrity, Inevitable Decision Mode Gate, Output Containment, and Tamper-Evident Decision Certificate Generation**

USPTO recommends ≤ 500 characters. The above is 271 characters. You may shorten if you prefer; if you do, change it consistently across the ADS, Oath, and Specification cover page.

## 3. Provisional Application Priority

| Field | Value |
|---|---|
| Provisional application number | **63/804,085** |
| Provisional filing date | **May 12, 2025** |
| Utility filing deadline (do not miss) | **May 12, 2026** |
| Claim type | Domestic benefit under 35 USC 119(e) |

**Days remaining as of intake creation:** see `patent/SELF_AUDIT.md` for current count.

## 4. Entity Status — Micro Entity (Gross Income Basis)

You stated: pro se, no revenue, sick mother, financial constraints — these are not legal qualifications, but they suggest you likely qualify for **Micro Entity (Gross Income Basis)** under 37 CFR 1.29(a). The four certification elements you must be able to truthfully sign are:

1. You qualify as a small entity under 37 CFR 1.27 (true if you are an individual inventor not assigned to a large entity).
2. You have NOT been named on more than 4 prior US non-provisional patent applications (excluding provisionals, non-paid PCT, and applications you assigned because of prior employment). **Confirm:** `[USER: yes / no — count of prior US non-provisional applications you've been named on]`
3. Your **prior calendar year** gross income (as defined in 26 USC 61(a)) did NOT exceed the USPTO Maximum Qualifying Gross Income. The 2025 figure (used for filings paid in 2026) is **$223,740 USD** per the most recent USPTO publication. **VERIFY** the current threshold at https://www.uspto.gov/patents/laws/micro-entity before signing. **Confirm:** `[USER: yes / no — 2025 gross income did not exceed threshold]`
4. You have NOT assigned, granted, or are obligated to assign any ownership interest to an entity exceeding that same gross income threshold. **Confirm:** `[USER: yes / no]`

If any answer to (2)–(4) is "no", you do NOT qualify for micro entity and must file as **small entity** (fees roughly 2× micro entity). If any answer to a small entity test fails, you file as undiscounted (4× micro entity). Consult `patent/forms/MICRO_ENTITY_SB15A_companion.md` and the attorney consult email before signing.

## 5. Inventor Contribution Statement

For the Oath/Declaration (AIA/01) you must affirm under penalty of fine or imprisonment that you are an original inventor of the claimed subject matter. The package assumes you are the sole inventor of all claims. If any portion of the claimed subject matter was conceived by someone else (employee, contractor, collaborator), they must be named as a co-inventor or you risk invalidity / inequitable conduct. **Confirm:** `[USER: I am the sole original inventor of all claimed subject matter — yes / no]`

If "no": stop. Do not file until inventorship is corrected.

## 6. Prior Art Known to You

Under 37 CFR 1.56 (duty of disclosure) you must disclose any prior art you are personally aware of that is material to patentability. The Information Disclosure Statement (`patent/forms/IDS_SB08_companion.md`) is pre-populated with the references identified during the prior-art search in `patent/prior_art/`. You must add any additional references you personally know about, including:

- Any prior publications (papers, blog posts, conference talks, GitHub READMEs) you authored or read describing the same or similar architecture.
- Any prior public disclosure of the system you made (demos, public commits, social posts, customer pitches) — record the date.
- Any prior art a friend, advisor, or potential investor pointed you to.

**Confirm:** `[USER: list any additional prior art you know of, or write "none beyond what is already cited in the IDS"]`

## 7. Public Disclosure Bar Check (35 USC 102(b))

Have you publicly disclosed the invention more than 1 year before the utility filing date (i.e., before approximately April 19, 2025)? Public disclosure includes: published papers, conference presentations, public GitHub commits with the architecture documented, public product demos, public sales, public web posts. The provisional protects you against disclosures made after May 12, 2025 because you have priority back to that date. But disclosures **before** May 12, 2025 may bar patentability of the elements they disclosed.

**Confirm:** `[USER: list any public disclosure you made before May 12, 2025 of (a) the locked phase chain / Section 0 / validator-hardlock-retry pattern / identity-legal tiering, or (b) any of the post-provisional Category B inventions: Execution Governor, IDM Gate, ADES, hash-chain certificates, decision certificate generation, route family registry, deterministic cognition pipeline, multi-provider abstraction. If none, write "no public disclosure before May 12, 2025."]`

If you disclosed any element publicly before May 12, 2025, raise it with the attorney during the consult before filing.

## 8. Foreign Filing License (Required for ADS)

When you file via Patent Center, the system automatically requests a foreign filing license. No action required unless you intend to file in another country first or have already done so. **Confirm:** `[USER: have you filed for or do you plan to file for patents in any non-US jurisdiction within 6 months of the US filing? — yes / no]`

If yes, raise this with the attorney before filing.

## 9. Payment Method

You will pay USPTO fees through Patent Center using one of: credit card, debit card, ACH bank transfer, or USPTO deposit account. Patent Center walks you through this at the end of the submission flow. **Confirm:** `[USER: payment method you intend to use — credit / debit / ACH / deposit account]`

## 10. Files You Must Generate / Print Before Filing

Before you sit down to file, ensure you have on disk and ready to upload:

- `patent/specification/specification.txt` — the application body (will be uploaded as PDF; conversion script in `patent/specification/`).
- `patent/drawings/fig_01.pdf` through `patent/drawings/fig_10.pdf` — formal drawings (rendered from the SVG sources via `patent/drawings/render-pdfs.mjs`).
- `patent/forms/ADS_AIA14_companion.md` — your filled-in Application Data Sheet content (Patent Center has an interactive ADS — you can either upload a PDF or fill the interactive form using this companion as your reference).
- `patent/forms/OATH_AIA01_companion.md` — your signed Oath/Declaration.
- `patent/forms/MICRO_ENTITY_SB15A_companion.md` — your signed Micro Entity certification.
- `patent/forms/IDS_SB08_companion.md` — your signed Information Disclosure Statement, with any references you added.
- `patent/filing/COVER_CHECKLIST.md` — your pre-flight checklist.
- `patent/filing/PATENT_CENTER_WALKTHROUGH.md` — step-by-step submission script.
- A USPTO.gov account in good standing — create at https://www.uspto.gov/patents/apply if you do not already have one. **VERIFY:** account creation can take 24–48 hours due to verification; do not leave this for the last day.

## 11. Critical Limitations of This Package

This package was prepared by an AI assistant. It is comprehensive, but it is **not** legal advice and is **not** a substitute for review by a registered patent practitioner before filing. Specific limits you must understand:

1. **Claim drafting.** The 23-claim set in `patent/specification/claims-trimmed.md` provides system + method + computer-readable medium coverage for both Category A (May 2025 priority) and Category B (utility filing date priority) subject matter, at a modest excess-claim cost (~$420 micro entity — see `patent/filing/FEE_CALCULATION.md`). The full 50-claim draft in `patent/specification/claims-full-50.md` is preserved if your attorney prefers to file the broader set (substantially higher excess-claim fees).
2. **Priority date strategy.** Whether to file as a **direct conversion** under 35 USC 119(e) or as a **continuation-in-part (CIP)** is a strategic decision that must be made by a human practitioner based on the strength of the provisional's written description for Category A claims. The package as drafted assumes direct conversion; the attorney consult email asks the attorney to confirm or override this.
3. **35 USC 101 eligibility.** Software/AI claims are subject to Alice/Mayo subject-matter eligibility scrutiny. The specification argues concrete technical improvements (cryptographic chains, certified outputs, tamper-evident credentials), but no guarantee can be made that the examiner will accept these arguments without amendment.
4. **35 USC 112 written description for Category A.** The provisional was an emotional-cognition / apparel-creative document; some Category A claim language has been broadened from the provisional's literal wording. An attorney must confirm that the broader claim language is supported by the provisional's disclosure under 35 USC 112(a).
5. **Prior art completeness.** The prior-art search in `patent/prior_art/` is not exhaustive. A professional patent search would be broader. Material prior art the inventor personally knows of MUST be added to the IDS.
6. **Drawings format.** USPTO Rule 84 has specific requirements (paper size, margins, line weight, no shading except as required, sheet numbering). The drawings provided are USPTO-compliant in design but the PDF rendering must be inspected before upload. The attorney consult email asks the attorney to review.

## 12. Where to Get Help if You Cannot Afford an Attorney

If you cannot afford the recommended attorney consult before May 12, 2026:

- **USPTO Pro Bono Program** — https://www.uspto.gov/patents/basics/using-legal-services/pro-bono — free patent attorney representation for inventors who meet income limits. **VERIFY** current eligibility criteria. Application takes time; do not start this on May 11.
- **USPTO Patent Pro Se Assistance Program** — https://www.uspto.gov/patents/basics/using-legal-services/pro-se-assistance-program — USPTO staff who answer procedural questions for pro se filers.
- **Law school IP clinics** — many US law schools run free patent clinics. Search "patent law clinic [your state]".
- **USPTO Inventor Assistance Center** — 1-800-786-9199 (M-F, 8:30am–8pm ET) — answers procedural questions about Patent Center, fees, forms.

These resources exist specifically because the USPTO recognizes that inventors in your position deserve protection regardless of ability to pay.

---

**End of intake. Fill in every `[USER: ...]` value above before proceeding to the rest of the package. Verify every `[VERIFY: ...]` value against the live USPTO website on the day of filing.**
