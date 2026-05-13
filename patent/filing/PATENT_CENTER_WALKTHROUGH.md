> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# USPTO Patent Center — Step-by-Step Filing Walkthrough

This is the script you follow on the day you file. Sit down with the entire `patent/` directory open, this document on screen, and `patent/filing/COVER_CHECKLIST.md` as your pre-flight checklist (complete that checklist *first*, then return here).

**Patent Center URL:** https://patentcenter.uspto.gov/

**Estimated time to complete a clean filing:** 90–120 minutes the first time. Set aside an uninterrupted afternoon.

---

> **Bundled download:** A consolidated archive of the entire `patent/` directory is maintained at `exports/RESONANCE_patent_package.tar.gz`, with a sidecar checksum at `exports/RESONANCE_patent_package.tar.gz.sha256`. On filing day, verify integrity with `sha256sum exports/RESONANCE_patent_package.tar.gz` and compare against the sidecar before extracting.

## 0. Pre-Flight (do this hours, not minutes, before)

- [ ] You have a USPTO.gov account in good standing. (Account creation can take 24–48 hours due to identity verification — do not start this on the day of filing.)
- [ ] You have completed `patent/filing/COVER_CHECKLIST.md` — every item checked.
- [ ] All `[USER: ...]` placeholders across the package are filled.
- [ ] All `[VERIFY: ...]` fee/threshold values have been confirmed against the live USPTO website **today**.
- [ ] Your payment method is ready (credit card with available limit, or USPTO deposit account funded).
- [ ] All ten figures have been re-rendered with `node patent/drawings/render-pdfs.mjs` and you have visually inspected each PDF.
- [ ] The specification has been converted to a single PDF (instructions in §1 below).
- [ ] You have signed PDFs of the Oath, Micro Entity certification, and IDS.

If anything above is incomplete, **stop and complete it first**. Filing wrong is worse than filing late by one day. (Filing late, however, is fatal — the May 12, 2026 deadline is hard.)

---

## 1. Convert the Specification to PDF

USPTO Patent Center accepts only PDF for the specification body. **The single canonical source of truth for the filing specification body is `patent/specification/specification.txt`** — that file is the complete, full-prose, USPTO-section-ordered text of the specification (~2,155 lines, sections 1 through 9). The companion file `patent/specification/specification.md` is a Markdown navigation wrapper that mirrors the same USPTO section order with cross-references back into `specification.txt`; it is **not** the filing source. The specification body, in the order it must appear in the filed PDF, is:

```
TITLE
CROSS-REFERENCE TO RELATED APPLICATIONS  (recites priority to provisional 63/804,085 under 35 U.S.C. 119(e))
FIELD OF THE INVENTION
BACKGROUND OF THE INVENTION
SUMMARY OF THE INVENTION
BRIEF DESCRIPTION OF THE DRAWINGS  (FIG. 1 – FIG. 10)
DETAILED DESCRIPTION OF THE INVENTION
CLAIMS  (the 23-claim trimmed set — 6 independents covering method+system+CRM for both Category A and Category B, inlined verbatim from claims-trimmed.md)
ABSTRACT OF THE DISCLOSURE
```

`specification.txt` is the file you convert to the filing PDF. The Markdown wrapper `specification.md` is for navigation/cross-referencing only and must **not** be used as the filing source (it is a structural index, not the full prose).

Open `specification.txt` in a word processor (LibreOffice Writer, Google Docs, MS Word) and apply the following formatting (USPTO requirements per 37 CFR 1.52):
- Paper size: US Letter (8.5 × 11)
- Margins: top 1", left 1", right 0.75", bottom 1"
- Font: Times New Roman 12 pt (or any non-script font ≥ 10 pt)
- Single column
- 1.5 or double line spacing
- Number every paragraph in the Detailed Description with a 4-digit bracketed paragraph number (e.g., `[0001]`, `[0002]`, …) — this is required for all utility specifications.
- Number every page at the bottom-center.

Save the combined file as `patent/filing/SPECIFICATION_FOR_FILING.pdf`. Open and visually verify that the PDF is complete, paginated, and legible.

(If the attorney consult email returns guidance to file the broader 50-claim set, substitute `claims-full-50.md` content and accept the higher excess-claim fees.)

---

## 2. Log In and Start a New Application

1. Go to https://patentcenter.uspto.gov/.
2. Click **Sign In** and authenticate with your USPTO.gov account.
3. From the dashboard, click **New submission** → **Original**.
4. Choose application type:
   - Type: **Utility — Nonprovisional**
   - Filed under: **35 U.S.C. 111(a)** (this is the standard utility filing)
   - Sub-type: **Original (not a continuation, divisional, or CIP)** — *unless* the attorney has advised CIP, in which case select **Continuation-in-Part** instead.
5. Click **Continue**.

## 3. Fill the Application Data Sheet (ADS)

Patent Center walks you through the ADS interactively. Use `patent/forms/ADS_AIA14_companion.md` as your reference for every field. Critical entries:

- **Title of Invention:** copy verbatim from the companion (271 characters, fits within USPTO's 500-character limit).
- **Inventor information:** must match exactly the values on your Oath/Declaration. Any mismatch (a missing middle name, an apartment number on one but not the other) creates an Office Action requiring correction.
- **Domestic Benefit Claim:** click "Add prior application," enter:
  - Application Number: **63/804,085**
  - Filing Date: **2025-05-12**
  - Continuity Type: **Claims benefit of provisional under 35 U.S.C. 119(e)**
- **AIA Statement:** check the box **"Application discloses subject matter with effective filing date on or after March 16, 2013"** (post-AIA — yes).
- **Drawing sheet count:** **10**.
- **Suggest figure for publication:** **FIG. 1**.
- **Correspondence email:** the email you check daily — USPTO sends time-sensitive notices.

When the ADS is complete, Patent Center will display a preview. Read every line. Click **Save** before continuing.

## 4. Upload the Application Documents

Patent Center will prompt you to upload one PDF per document type. Upload these files:

| Document Type (Patent Center label) | File to upload |
|---|---|
| Specification | `patent/filing/SPECIFICATION_FOR_FILING.pdf` (the combined PDF you created in §1) |
| Claims | (already in the Specification; you can re-upload `patent/filing/SPECIFICATION_FOR_FILING.pdf` here as well, OR extract the claims pages into a separate Claims.pdf — Patent Center accepts either approach) |
| Abstract | (already in the Specification; same options as above) |
| Drawings | `patent/drawings/fig_01.pdf` through `patent/drawings/fig_10.pdf` (upload as ten separate files OR concatenate into a single `DRAWINGS.pdf` — Patent Center accepts either) |
| Application Data Sheet (ADS) | (Patent Center generates this automatically from your interactive ADS entry — no upload required unless you used a fillable PDF instead of the interactive form) |
| Oath or Declaration | Signed PDF of the Oath/AIA-01 (use `patent/forms/OATH_AIA01_companion.md` as your reference, fill the official PDF, sign, save as `patent/filing/OATH_signed.pdf`) |
| Information Disclosure Statement (IDS) | Signed PDF of `patent/forms/IDS_SB08_companion.md` content on Form SB/08a |
| Micro Entity Certification | Signed PDF of Form SB/15A using `patent/forms/MICRO_ENTITY_SB15A_companion.md` as your reference |

Patent Center has a file size limit per upload (currently ~25 MB; **VERIFY** at https://patentcenter.uspto.gov/help). Each of your files will be far smaller than the limit.

**After each upload**, Patent Center renders a preview of the document. Click through to verify each PDF is the correct file before clicking **Continue**.

## 5. Review Section

Patent Center presents a final review screen showing every field of the ADS, every uploaded file, and the calculated fees. Read every line, top to bottom. Common errors caught at this stage:

- Wrong provisional number (typo).
- Wrong inventor name (middle initial vs. full name).
- Wrong drawing sheet count.
- Wrong entity status (you forgot to claim Micro Entity).
- Missing Oath upload.
- Wrong PDF uploaded under one of the document type slots.

Fix any errors before continuing.

## 6. Fee Calculation

Patent Center calculates fees automatically based on:
- Application type (utility nonprovisional)
- Entity status (you selected Micro Entity)
- Number of independent claims (6) — 3 over the base; excess-independent-claim fee applies
- Total claims (23) — 3 over the base; excess-claim fee applies
- Application size — under 100 sheets, so no excess size fee
- No multiple-dependent claims

The expected fee components for Micro Entity are:

| Fee | Approximate amount (USD) | Source |
|---|---|---|
| Basic filing fee (utility, e-filed) | **$80** | 37 CFR 1.16(a) |
| Search fee (utility) | **$140** | 37 CFR 1.16(k) |
| Examination fee (utility) | **$160** | 37 CFR 1.16(o) |
| Excess claims fee (3 claims over base 20) | **$60** | 37 CFR 1.16(h) |
| Excess independent claims fee (3 indeps over base 3) | **$360** | 37 CFR 1.16(i) |
| Application size fee (sheets > 100) | **$0** | 37 CFR 1.16(s) |
| **Total at filing (Micro Entity, with excess fees)** | **≈ $800 USD** | — |

**VERIFY** the current fees at https://www.uspto.gov/learning-and-resources/fees-and-payment/uspto-fee-schedule on the day of filing. USPTO updates fees periodically; the values above are based on the schedule effective at package preparation. A different total displayed by Patent Center is normal — pay what Patent Center shows after re-verifying the line items match.

If the calculated fee is significantly higher than ≈ $800, something is wrong — most commonly:
- Patent Center believes you are filing as Small Entity or Undiscounted (re-check your entity selection).
- Patent Center detects more than 6 independent claims or more than 23 total claims (re-check that you uploaded the trimmed claim set, not the 50-claim set).
- A surcharge has been added (e.g., late submission of basic filing fee, oath, or basic specification components — the surcharge under 37 CFR 1.16(f) applies only if any required document is missing at filing; this should not apply because you are filing everything together).

## 7. Payment

Click **Pay and submit**. Choose your payment method:

- **Credit / debit card:** Patent Center will tokenise via Pay.gov.
- **ACH bank transfer:** entered through Pay.gov.
- **USPTO deposit account:** authorise charge from your deposit account.

Submit payment.

## 8. Submission and Confirmation

After payment is accepted, Patent Center submits the application. You will receive:

1. An **Acknowledgement Receipt** displayed on screen (download and save as `patent/filing/ACKNOWLEDGEMENT_RECEIPT.pdf`). This is your proof of filing date — **do not lose this**.
2. An **Electronic Filing Receipt** sent to your correspondence email within minutes (under normal load) or within hours (under heavy load on the last days before quarterly fee changes).
3. The official **Filing Receipt** by mail and electronically within 1–4 weeks. This contains your assigned application number (in the format 19/xxx,xxx) and confirms the filing date.

**Verify on the Filing Receipt that:**
- The filing date is on or before May 12, 2026.
- The provisional priority claim to 63/804,085 (filed 2025-05-12) is shown.
- The inventor name and entity status match what you entered.

If anything is wrong, file a **Request for Corrected Filing Receipt** within 1 month — corrections after that may require petitions and fees.

## 9. Save Everything

Save in `patent/filing/`:
- `ACKNOWLEDGEMENT_RECEIPT.pdf` (the screen receipt)
- A copy of the email Filing Receipt
- A screenshot of the Patent Center submission page after submission
- The Filing Receipt PDF when it arrives by mail / email

Make a backup copy of the entire `patent/` directory and the Patent Center confirmation files to a separate location (cloud drive, second computer). Patent applications are unrecoverable if lost.

---

## 10. After Filing — Next 30 Days

- The application is now on file. Priority date is preserved.
- Patent Center will display the application under your dashboard.
- Average time to first Office Action for utility applications: **18–24 months**. There is nothing more for you to do until the examiner issues an action.
- You may receive a **Notice of Missing Parts** if any document was incomplete (e.g., Oath not signed correctly). You have 2 months (extendable) to respond — respond promptly to avoid abandonment.
- Track docket via Patent Center alerts.

## 11. After Filing — If You Have Resources for an Attorney Later

The ideal next step (when affordable) is to engage a registered patent practitioner for **prosecution** — responding to Office Actions, claim amendments, and (if needed) appeals. Pro se prosecution is possible but the success rate of pro se filings receiving a granted patent is materially lower than represented filings. Use the resources in INTAKE.md §12 (USPTO Pro Bono Program, Patent Pro Se Assistance Program, law school IP clinics) if a paid attorney remains out of reach.
