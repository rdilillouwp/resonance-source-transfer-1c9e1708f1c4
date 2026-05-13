> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# Fee Calculation — Filing Day Worksheet

**VERIFY every figure on the day of filing** at https://www.uspto.gov/learning-and-resources/fees-and-payment/uspto-fee-schedule. USPTO updates the fee schedule periodically; what Patent Center calculates at submission is authoritative.

## Inventor's Entity Status

- [ ] **Micro Entity** (37 CFR 1.29) — inventor self-certified all four conditions on the SB/15A form. Discount: ~75% off undiscounted fees.
- [ ] **Small Entity** (37 CFR 1.27) — fallback if any micro condition fails. Discount: 50% off.
- [ ] **Undiscounted (Large Entity)** — only if neither above qualifies.

## Application Profile

- Application type: Utility nonprovisional, e-filed via Patent Center.
- Independent claims: **6** (Claims 1, 2, 3, 8, 9, 10) — 3 over the 3-claim base.
- Total claims: **23** — 3 over the 20-claim base.
- Multiple-dependent claims: **none** — no multiple-dependent surcharge.
- Application size: **< 100 sheets** — no application-size surcharge.

The 3 excess independent claims are deliberate: statutory-class coverage (system + method + CRM) for both Category A and Category B subject matter. See `patent/specification/claims-trimmed.md` filing-strategy note.

## Component-by-Component Fee Calculation

Approximate values per the fee schedule effective at package preparation (April 2026). **VERIFY on filing day.**

| 37 CFR Reference | Description | Undiscounted (≈ USD) | Small Entity (≈ USD) | Micro Entity (≈ USD) |
|---|---|---|---|---|
| 1.16(a) | Basic filing fee, utility | 320 | 160 | 80 |
| 1.16(k) | Search fee, utility | 700 | 350 | 140 |
| 1.16(o) | Examination fee, utility | 800 | 400 | 160 |
| 1.16(h) | Excess claim fee × 3 (claims 21–23 over the base 20) | 3 × 100 = 300 | 3 × 50 = 150 | 3 × 20 = 60 |
| 1.16(i) | Excess independent claim fee × 3 (six independents — Claims 1, 2, 3 = Cat-A method/system/CRM; Claims 8, 9, 10 = Cat-B method/system/CRM — over the base of 3 included independents) | 3 × 480 = 1,440 | 3 × 240 = 720 | 3 × 120 = 360 |
| 1.16(j) | Multiple-dependent claim surcharge | 0 | 0 | 0 |
| 1.16(s) | Application size fee (each 50 sheets > 100) | 0 | 0 | 0 |
| **TOTAL AT FILING** | | **≈ 3,560** | **≈ 1,780** | **≈ 800** |

## If You Elect the Full 50-Claim Set Instead

`patent/specification/claims-full-50.md` has 50 claims and 8 independents. Excess fees would be (Micro Entity figures, **VERIFY**):

| Component | Count | Per-claim fee | Subtotal |
|---|---|---|---|
| Excess claims fee (1.16(h)): claims over 20 | 30 | ≈ $20/claim micro | ≈ $600 |
| Excess independent claims fee (1.16(i)): indeps over 3 | 5 | ≈ $120/claim micro | ≈ $600 |
| **Added fees over base** | | | **≈ $1,200** |
| **Total at filing (Micro Entity, full set)** | | | **≈ $1,580** |

## Reconciliation Across the Package

The Micro Entity ≈ $800 total figure (base $380 + excess $420) appears in:
- `patent/README.md` ("Filing fees — micro entity" table)
- `patent/filing/PATENT_CENTER_WALKTHROUGH.md` §6
- `patent/specification/claims-trimmed.md` (filing-strategy note)
- This file

If you update the figure here after live verification, **also update the other files** so the package stays consistent.

## Payment Readiness Checklist

- [ ] Live USPTO fee schedule confirmed today.
- [ ] Patent Center calculated total matches your expected total within ±$20 (line-item differences are USPTO updates).
- [ ] Payment method (credit / ACH / deposit account) has at least 1.5× the calculated total available.
- [ ] If using deposit account, account is pre-authorized for the filing.
- [ ] You have screenshot the final fee summary in Patent Center BEFORE clicking "Pay".

## What to Do If the Total Is Materially Higher Than Expected

Common causes and fixes:
1. Patent Center believes you are Small Entity / Undiscounted instead of Micro Entity → re-verify entity status selection on the ADS.
2. Patent Center counted more than 6 independent claims → confirm you uploaded the trimmed 23-claim set, not the 50-claim set.
3. Patent Center counted more than 23 total claims → same cause as above.
4. Application size surcharge applied → confirm specification PDF is under 100 sheets.
5. Late-submission surcharge under 1.16(f) → make sure you uploaded all required documents in the same submission (specification, drawings, oath, ADS).

If the discrepancy is unexplained, **stop, do not pay, contact USPTO Inventor Assistance Center** at 1-800-786-9199 before resubmitting.
