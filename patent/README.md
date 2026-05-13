> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# RESONANCE Protocol — Patent Filing Package

**Status:** Substantively complete. Ready for attorney review (see `attorney_consult_email.md`) and then USPTO Patent Center submission.

**Hard deadline:** **May 12, 2026** — the one-year anniversary of provisional application 63/804,085 (filed May 12, 2025) under 35 USC 119(e). Filing on or after May 13, 2026 destroys the priority date and likely destroys patentability of the entire claim set.

---

## Limit of competence — read this first

This package was prepared by an AI assistant working from your specification, source code, and the public USPTO documentation. It is **not** legal advice and is **not** a substitute for a registered patent practitioner. Patent prosecution is a regulated legal practice; only a US patent attorney or patent agent registered with the USPTO may render legal advice on patentability, claim scope, or prosecution strategy.

The package is designed to be:

- **Comprehensive** — every document USPTO requires for a pro se utility filing is drafted.
- **Verifiable** — every fee, every threshold, every legal citation is marked `[VERIFY: ...]` for re-confirmation against the live USPTO website on the day of filing.
- **Honest about its limits** — every section that depends on a legal judgment (priority strategy, §101 eligibility, claim scope, written-description support) flags the dependency and asks the attorney to confirm.

If you can possibly engage a registered practitioner before filing — even for a 2–4 hour limited-scope review — do so. `attorney_consult_email.md` is drafted as a focused outreach email asking for exactly that scope. Free / reduced-cost options (USPTO Pro Bono, USPTO Pro Se Assistance, law school IP clinics) are listed in `INTAKE.md` §12.

If you must file pro se without attorney review, this package gives you the best chance of a clean filing, but the success rate of pro se prosecution (defending the application against examiner rejections over 18–36 months) is materially lower than represented prosecution. Plan to engage assistance for prosecution if at all possible.

---

## How to use this package — order of operations

1. **Read `INTAKE.md`** end-to-end. Fill every `[USER: ...]` placeholder with your actual data.
2. **Read `specification/specification.txt`** end-to-end. Confirm you are the original inventor of every concept described.
3. **Read `specification/claims-trimmed.md`** end-to-end. Confirm you are the original inventor of every claim.
4. **Read `specification/abstract.md`**.
5. **Render the drawings.** Run `node drawings/render-pdfs.mjs` and follow the on-screen guidance (one of three rendering paths — see `drawings/_DRAWING_NOTES.md`). Visually inspect each PDF.
6. **Read `prior_art/PRIOR_ART_REPORT.md`** and add any prior art you personally know of to `forms/IDS_SB08_companion.md`.
7. **Send `attorney_consult_email.md`** to one or more registered patent practitioners. The email is scoped for a 2–4 hour limited-scope engagement.
8. **Apply attorney feedback.** Specifically: confirm direct conversion vs. CIP, confirm trimmed-vs-full claim set, confirm §101 eligibility, confirm Oath language, confirm Micro Entity qualification.
9. **Read `filing/COVER_CHECKLIST.md`** and complete every item.
10. **Read `filing/PATENT_CENTER_WALKTHROUGH.md`** and execute the submission per the script.
11. **After filing:** save the Acknowledgement Receipt and Filing Receipt in `filing/`. Back up the entire `patent/` directory.

---

## Directory map

```
patent/
├── README.md                           — this file
├── INTAKE.md                           — inventor data and qualification checklist
├── SELF_AUDIT.md                       — what is in the package, what is missing, what is risky
├── attorney_consult_email.md           — pre-drafted outreach email to a patent practitioner
│
├── specification/
│   ├── specification.txt               — 2,155-line specification body (Sections 1–9)
│   ├── specification.md                — USPTO-section-structured Markdown master with §119(e) cross-reference
│   ├── claims-trimmed.md               — 23 claims, 6 independents (sys+method+CRM × Cat-A and Cat-B)
│   ├── claims-full-50.md               — full 50-claim set (alternative; incurs higher excess-claim fees)
│   └── abstract.md                     — 148-word abstract
│
├── drawings/
│   ├── _DRAWING_NOTES.md               — Rule 84 compliance, render instructions
│   ├── drawings-index.md               — per-figure index with reference numerals
│   ├── render-pdfs.mjs                 — SVG → PDF helper (rsvg / inkscape / chromium / browser fallback)
│   ├── fig_01.svg … fig_10.svg         — 10 SVG sources (USPTO Letter, black linework only)
│   ├── index.html                      — generated by render-pdfs.mjs (browser print-to-PDF fallback)
│   └── (fig_01.pdf … fig_10.pdf)       — generated by render-pdfs.mjs when a converter is installed
│
├── prior_art/
│   ├── PRIOR_ART_REPORT.md             — 10-query search, 10 NPL references, examiner-aiding summary
│   ├── search_log.md                   — query-by-query search log
│   └── cited_references.md             — canonical IDS reference list
│
├── forms/
│   ├── ADS_AIA14.md                    — Application Data Sheet field-fill master
│   ├── ADS_AIA14_companion.md          — extended walkthrough/explanation
│   ├── OATH_AIA01.md                   — Oath / Declaration field-fill master
│   ├── OATH_AIA01_companion.md         — extended walkthrough/explanation
│   ├── MICRO_ENTITY_SB15A.md           — Micro Entity certification field-fill master
│   ├── MICRO_ENTITY_SB15A_companion.md — extended walkthrough/explanation
│   ├── IDS_SB08.md                     — Information Disclosure Statement field-fill master
│   └── IDS_SB08_companion.md           — extended walkthrough/explanation
│
├── COVER_CHECKLIST.md                  — pre-flight checklist at package root (mirror of filing/COVER_CHECKLIST.md)
│
└── filing/
    ├── COVER_CHECKLIST.md              — pre-flight checklist (every USPTO error category)
    ├── PATENT_CENTER_WALKTHROUGH.md    — step-by-step submission script
    └── FEE_CALCULATION.md              — entity-status × component fee worksheet
```

Files you will create at filing time (intentionally not pre-generated):

- `filing/SPECIFICATION_FOR_FILING.pdf` — combined Spec + Claims + Abstract PDF.
- `filing/OATH_signed.pdf`, `filing/MICRO_ENTITY_signed.pdf`, `filing/IDS_signed.pdf` — your signed copies of the three forms.
- `filing/DRAWINGS.pdf` (or `fig_01.pdf` through `fig_10.pdf`) — formal drawings.
- `filing/ACKNOWLEDGEMENT_RECEIPT.pdf` — Patent Center submission receipt.

---

## Filing fees — micro entity

Confirmed against the USPTO fee schedule at package preparation; **VERIFY at https://www.uspto.gov/learning-and-resources/fees-and-payment/uspto-fee-schedule on the day of filing** as USPTO updates these periodically.

| Fee component | Micro entity (≈ USD) |
|---|---|
| Basic filing fee (utility, e-filed) | $80 |
| Search fee | $140 |
| Examination fee | $160 |
| Excess claim fee (3 claims over base 20) | $60 |
| Excess independent claim fee (3 indeps over base 3) | $360 |
| Application size fee | $0 (under 100 sheets) |
| **Total at filing** | **≈ $800** |

The 3 excess independent claims (Claims 8, 9, 10 (Cat-B method, system, CRM) plus the three Cat-A independents (Claims 1, 2, 3)) are deliberate: they provide statutory-class coverage (system + method + computer-readable medium) for both the Category A (May 2025) and Category B (utility filing date) priority tiers. See `patent/specification/claims-trimmed.md` filing-strategy note and `patent/filing/FEE_CALCULATION.md` for the reasoning.

If you do not qualify as Micro Entity, the Small Entity total is approximately **$1,780**. If undiscounted, approximately **$3,560**. (Always **VERIFY** before paying.)

---

## What this package does NOT include

These are **deliberate omissions** because they require human signature, human judgement, or human verification:

- Your signatures on the four forms (you sign on the day of filing).
- The combined `SPECIFICATION_FOR_FILING.pdf` (you generate from the markdown sources during step 9 above).
- Final fee figures (you verify on the day of filing).
- Attorney sign-off on direct-conversion vs. CIP (request via `attorney_consult_email.md`).
- A professional patent search (the included search is an AI-assisted starting point — `prior_art/PRIOR_ART_REPORT.md` recommends commissioning a professional search if budget permits).

See `SELF_AUDIT.md` for the complete list of disclosed gaps and the risk attached to each.

---

## Where to get help

If you cannot afford an attorney:

- **USPTO Pro Bono Program** — https://www.uspto.gov/patents/basics/using-legal-services/pro-bono — free patent attorney representation for income-qualified inventors. Apply early (intake takes time).
- **USPTO Pro Se Assistance Program** — https://www.uspto.gov/patents/basics/using-legal-services/pro-se-assistance-program — USPTO staff who answer procedural questions.
- **Law school IP clinics** — many US law schools run free patent clinics; search "patent law clinic [your state]".
- **USPTO Inventor Assistance Center** — 1-800-786-9199 (M–F, 8:30 AM – 8 PM ET) — answers Patent Center, fee, and form questions.

These resources exist because the USPTO recognises that inventors in your circumstances deserve the same protection as well-funded inventors. Use them.

---

## Final note

The most common failure mode for pro se filings is missing the priority deadline. **The May 12, 2026 deadline is non-negotiable.** Do not leave Patent Center submission for the last 48 hours — historically the system is heavily overloaded near deadlines. Plan to submit by **May 9, 2026** at the latest, leaving a 3-day buffer.

If the package as drafted is unclear, ask. If something feels wrong, stop. A late filing destroys the application; a delayed filing with a corrected detail does not.

---

## Inventory of `[USER: ...]` placeholders (must be replaced before submit)

Every `[USER: ...]` token in this package marks a value only the inventor knows. There are 112 such occurrences (43 unique placeholder labels) across the following files. Replace **every one** with your actual data before clicking Submit on Patent Center.

| File | Approx. count of `[USER:]` tokens | Examples of what they cover |
|---|---|---|
| `INTAKE.md` | ~40 | Legal name, residence, citizenship, mailing address, payment method, employer relationship, revenue figures |
| `forms/ADS_AIA14.md` + `_companion.md` | ~25 | All ADS fields: applicant name, residence, mailing, citizenship, correspondence address, customer number, continuity data |
| `forms/OATH_AIA01.md` + `_companion.md` | ~6 | Inventor signature block, date of execution |
| `forms/MICRO_ENTITY_SB15A.md` + `_companion.md` | ~10 | Gross income certifications (you, spouse, prior assignees), prior-application count |
| `forms/IDS_SB08.md` + `_companion.md` | ~5 | Any prior art you personally know of beyond what is pre-listed |
| `attorney_consult_email.md` | ~8 | Attorney name/firm, your name/email, dates, case-specific commentary |
| `COVER_CHECKLIST.md` (root + `filing/`) | ~6 | Self-attestation of having read/signed/uploaded each component |
| `PATENT_CENTER_WALKTHROUGH.md` | ~3 | Patent Center login, filing date, submission timestamp |
| `SELF_AUDIT.md` | ~3 | Inventor verification of risk acknowledgements |

To find every token in your editor: search for the literal string `[USER:` across the `patent/` directory.

## Inventory of `[VERIFY: ...]` placeholders (must be reconfirmed against live USPTO data)

Every `[VERIFY: ...]` token marks a fee, threshold, or USPTO procedural value that the USPTO can update at any time. There are 17 such occurrences.

| File | Token | What to verify |
|---|---|---|
| `INTAKE.md` (multiple) | `[VERIFY: micro entity gross income limit]` | Current income ceiling on https://www.uspto.gov/patents/laws/micro-entity-status |
| `INTAKE.md` | `[VERIFY: prior-applications count threshold]` | The 4-prior-application cap rule on the same page |
| `README.md` | `[VERIFY: micro entity total fee]` | Live fee schedule total |
| `SELF_AUDIT.md` | `[VERIFY: priority deadline]` | Confirm May 12, 2026 against your provisional filing receipt |
| `PATENT_CENTER_WALKTHROUGH.md` | `[VERIFY: Patent Center URL]` | https://patentcenter.uspto.gov/ — confirm reachable on filing day |
| `PATENT_CENTER_WALKTHROUGH.md` | `[VERIFY: fee schedule URL]` | https://www.uspto.gov/learning-and-resources/fees-and-payment/uspto-fee-schedule |
| `FEE_CALCULATION.md` (table notes) | All fee figures | Recompute against live fee schedule on filing day |

Search for the literal string `[VERIFY:` across the `patent/` directory to enumerate every instance.
