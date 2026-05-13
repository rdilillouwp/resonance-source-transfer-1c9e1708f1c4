> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Public Disclosure and Statutory Bar Review — RESONANCE Runtime Engine

*Priority action item. Read this document first.*

---

## Summary Finding

**⚠️ HIGH URGENCY:** The RESONANCE system is deployed as a live SaaS platform at a public URL. The system description in `replit.md` describes active users, sessions, analyses, and billing. The git commit history confirms public deployment (commit: "Published your App"). This creates potential § 102(b)(1)(A) bar risk. **Consult patent counsel immediately.**

---

## Applicable Law

### United States — America Invents Act (AIA)

Under 35 U.S.C. § 102(b)(1)(A), an inventor's own disclosure is not prior art if made **one year or less before the effective filing date** of the claimed invention. This is the U.S. "grace period."

Critical implications:
- The grace period protects the inventor's OWN prior disclosures (publications, public use, sales)
- The grace period does NOT protect third-party disclosures (others' publications about the system)
- If more than 12 months have passed since the first public disclosure, the U.S. grace period may be expired
- If any third party independently published about the system before the filing date, that third-party disclosure is prior art with NO grace period protection

### Pre-AIA (Applications filed before March 16, 2013)

Not applicable to this system (developed 2024+).

### Foreign Jurisdictions — Absolute Novelty

Most foreign patent systems (EU, UK, Japan, Korea, China, Canada, Australia) do NOT have a grace period equivalent to the U.S. 12-month bar. Any public disclosure BEFORE the priority filing date can destroy novelty for foreign patents:
- **EPO (European Patent Office):** No grace period; public use or disclosure before filing = anticipation
- **Japan:** Limited grace period (6 months, inventor's own disclosure in specific venues)
- **China:** Very limited grace period (6 months, inventor's own disclosure in specific contexts)
- **Canada:** Limited grace period (12 months for inventor's own disclosure)

**If foreign patent protection is desired, file BEFORE any further public disclosure.**

---

## Public Disclosure Risk Inventory

### Category 1: Live SaaS Deployment (HIGH RISK)

**Evidence:** Git commit "Published your App" is in the commit log. The `replit.md` file describes an active SaaS platform with users, billing, sessions, and analyses.

**Risk:** Public deployment of a product that embodies the claimed invention is a public disclosure under § 102. The relevant date is when the system became publicly accessible at a URL.

**Questions for Inventor:**
1. When was the application first made publicly accessible (first live URL)?
2. Has the feature set available to public users substantially embodied any of the claimed inventions since that date?
3. Were there beta users or invite-only phases before public launch?

**Impact Assessment:**
- If public launch was within the past 12 months: U.S. grace period still available; file immediately
- If public launch was more than 12 months ago: U.S. grace period may be expired for claims that were publicly accessible through the product
- Foreign protection: potentially already barred for any feature accessible to public users

### Category 2: Provisional Application Reference (MEDIUM RISK — REQUIRES CLARIFICATION)

**Evidence:** `shared/governance-contract.ts` contains the comment: *"pro se non-provisional utility patent (priority to provisional 63/804,085)"*

**Critical questions:**
1. Was provisional application 63/804,085 actually filed?
2. If filed, what is the filing date?
3. If filed more than 12 months ago, the non-provisional must have been filed within that 12-month priority window
4. If the provisional was filed by a non-attorney ("pro se"), confirm it adequately disclosed all features being claimed in the non-provisional

**If provisional 63/804,085 was filed:**
- The non-provisional application may claim priority to it
- Features disclosed in the provisional have a priority date as of that provisional's filing date
- Features NOT disclosed in the provisional do not benefit from the provisional's priority date

**If provisional 63/804,085 was NOT filed:**
- Treat this as a new filing situation with no prior priority date
- The bar date analysis depends entirely on the earliest public disclosure date

### Category 3: Marketing, Press, and Investor Materials (MEDIUM RISK)

**Questions for Inventor:**
1. Has the system been described in any press releases, blog posts, LinkedIn posts, or social media?
2. Has the system been presented at any conferences, demos, or investor pitches?
3. Has any third party written about the system (press coverage, analyst reports)?
4. Has the system been described in any product marketing materials?

**If yes to any of the above:**
- The date of the earliest such disclosure is the potential bar date
- Third-party disclosures about the system are NOT covered by the U.S. grace period if they are independent disclosures (not derived from the inventor's own disclosure)

### Category 4: API Access and Developer Documentation (LOW-MEDIUM RISK)

**Questions for Inventor:**
1. Is there a public API for the system?
2. Is there public API documentation that describes the execution pipeline, certification system, or other claimed features?
3. Is there a public developer portal, OpenAPI specification, or technical documentation?

**If yes:** API documentation describing the claimed features is a public disclosure. The date of first publication is the bar date.

### Category 5: Open Source Code (LOW RISK — based on current information)

**Evidence:** The codebase appears to be a private repository on Replit. The implementation is not publicly disclosed as open source.

**Question:** Confirm whether any portion of the codebase has been published to GitHub, npm, PyPI, or any other public code repository.

**If code has been published:** The published code is the most complete possible disclosure of the invention. The date of first publication is the bar date.

---

## Action Plan

### Immediate (This Week)

1. **Identify the earliest possible bar date:** Determine the date of the first public disclosure of any feature that is the subject of a planned patent claim. This is the single most important fact.

2. **File a provisional application:** Even an informal provisional application establishes a priority date. If there is any bar risk, file immediately. A provisional does not need to have formal claims — it needs to adequately disclose the inventions being claimed.

3. **Determine status of provisional 63/804,085:** Contact the USPTO (or check PAIR/Patent Center) to determine whether provisional application 63/804,085 exists and what its filing date is.

4. **Compile disclosure history:** Gather all instances of public disclosure: product launch date, any press, any demos, any API documentation, any social media.

### Within 30 Days

5. **Professional prior art search:** See `10_PRIOR_ART_RESEARCH_QUESTIONS.md`.

6. **Foreign filing decision:** If foreign protection is desired and any public disclosure has occurred, immediately determine whether PCT or direct national filing is feasible before the 12-month PCT window closes (if a priority date has already been established by a provisional).

7. **Non-public disclosure confirmation:** Confirm that no third-party disclosures about RESONANCE (e.g., press coverage by journalists, analysts, or competitors) have occurred independently of the inventor's own disclosures.

---

## U.S. Grace Period Calculation Table

| Event | Date | U.S. Bar Date |
|---|---|---|
| First public deployment (estimate) | [CONFIRM] | [Event Date + 12 months] |
| Provisional 63/804,085 (if filed) | [CONFIRM] | [Priority Date established] |
| First marketing/press disclosure | [CONFIRM] | [Disclosure Date + 12 months] |
| Any third-party disclosure | [CONFIRM] | [NO GRACE PERIOD — immediate bar for any features described] |

---

## Foreign Jurisdiction Bar Summary

| Jurisdiction | Grace Period | Status |
|---|---|---|
| United States | 12 months (inventor's own) | Risk present — depends on disclosure dates |
| EPO (EU) | None | Any pre-filing disclosure = bar |
| United Kingdom | None (post-Brexit) | Any pre-filing disclosure = bar |
| Japan | 6 months (limited) | Very limited protection |
| China | 6 months (very limited) | Very limited protection |
| Canada | 12 months (inventor's own) | Similar to U.S. |
| Korea | 12 months (inventor's own) | Similar to U.S. |
| Australia | 12 months (inventor's own) | Similar to U.S. |

---

## Recommended Provisional Claim Priority

If a provisional must be filed immediately, prioritize disclosure of:
1. Multi-phase adaptive execution governor + certification (Claim Block A) — highest commercial value
2. Hardlock with credit restoration (Claim Block C) — most unique, low invalidity risk
3. Cryptographic proof chain (Claim Block D) — enterprise value, verifiability
4. Constraint selection tournament (Claim Block B) — decision AI differentiator

A provisional may be informal and does not need to include all 10 claim blocks. File what is available now and supplement with additional claims in the non-provisional.
