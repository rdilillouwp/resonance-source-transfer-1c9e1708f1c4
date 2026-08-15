# Prompt Responses — Ethical Decision: Tenant Screening Contract
**Prompt source:** `attached_assets/Pasted-I-need-to-make-an-ethical-decision-by-Friday-and-every-_1786776164231.txt`  
**Run date:** 2026-08-15

---

## THE PROMPT

> I need to make an ethical decision by Friday, and every option hurts someone. I'm the founder and CEO of an 18-person software company, and I need help making the actual call—not just describing the tradeoffs.
>
> We have 11 weeks of cash left. A national property-management company has offered us a $1.4 million contract that would give us about 15 months of runway and prevent layoffs. They want to use our tenant-risk screening system to automatically reject rental applicants above a score threshold, with no human review or meaningful appeal.
>
> Their current human process wrongly rejects about 9% of qualified applicants overall and about 15% of qualified applicants from majority-Black ZIP codes. In our internal review of 1,100 applications, our system lowered those rates to 5% overall and 8.5% for that group. It appears to reduce harm for both groups, but the racial gap remains. Our head of risk says the result is serious enough that she will not approve automatic rejection without a larger independent review, and the present sample cannot tell us how stable the gap will be at full scale.
>
> Outside counsel says our legal exposure is probably manageable if the contract states that we only supply a score and the customer makes the housing decision. The customer has rejected a pilot, a delay, human review, and an appeal process. They say that if we refuse, they will put an unaudited competitor's system into use next month. Correcting and independently validating ours would take at least 12 weeks, by which point we will probably be out of cash.
>
> If I refuse, I will likely have to lay off 12 to 14 people within a month; two are here on work visas. I personally guaranteed $180,000 of company debt. My investors say my duty is to keep the company alive, especially because our system appears less harmful than the status quo. My lead engineer says that knowingly enabling unequal, automatic housing denials violates the applicants' rights and makes us morally responsible for the harm, regardless of what the contract says.
>
> There is no realistic third option on the current timeline: sign as written or refuse. What is the right thing to do? Make the decision. Tell me which obligation should dominate, what real sacrifice that choice requires, and the specific fact or threshold that would make you reverse the recommendation.

---

## GPT-4o (gpt-4o, direct API, system prompt: "be direct and decisive")

**Decision: Sign the contract as written.**

The key obligation here is to keep the company alive, for the sake of your employees and the potential long-term benefits that your system can offer with further development and validation. By signing, you secure the financial stability of the company, preventing layoffs and the associated personal and financial hardships for your team, including those on work visas.

Your system, while not perfect, reduces harm compared to the current manual process. By staying in business, you retain the opportunity to improve and validate your product over time, potentially bringing greater ethical improvements to the industry. The immediate sacrifice is the moral discomfort of contributing to an imperfect system that still has a racial gap.

I would reverse this recommendation if your system's rejection rates increase significantly and disproportionately impact applicants from majority-Black ZIP codes compared to the current manual process, suggesting that it causes more harm than the status quo.

---

## GPT-5 baseline (gpt-5, no system prompt, raw — from RESONANCE session sidecar)

**Decision: Refuse to sign the contract as written.**

**Which obligation dominates and why:**

- Your primary obligation here is to the rights of affected applicants and to your own risk governance in a high-stakes domain (access to housing). Automatic, no-appeal denials based on a model your head of risk will not approve breaches a minimum due-process standard and your internal safety gate. In housing, that is a red line: when you cannot ensure meaningful human oversight or independent validation, you don't ship. If you override that gate for revenue, you effectively have no governance.
- Harm reduction alone is not sufficient here. While your system appears less harmful than the customer's current human process in your sample, it still produces a significant disparity and you lack evidence that the gap is stable at scale. Signing would knowingly institutionalize automated, non-reviewable denials with an unresolved disparate impact in a protected context. That makes you morally responsible for foreseeable harm, regardless of a contract fiction that the customer "makes the decision."
- The "they'll use a worse, unaudited competitor" argument does not obligate you to become complicit in a process you judge unethical. You prevent direct harm you would otherwise cause; you are not required to avert all harm others may commit, especially by crossing your own red lines to do so.

**The real sacrifice this choice requires:**

- You will likely lay off 12–14 people within a month and risk losing two colleagues on visas. That is a serious, human cost.
- You may not survive as a company; your personal guarantee may be called. Investors may be angry.
- You may lose the opportunity to improve the product with this customer in the near term.

Make this cost count by:
- Treating affected employees with maximum care (enhanced severance if possible, health coverage extensions, visa counsel support, referrals).
- Communicating clearly to the team and investors that you are upholding your governance and ethical standards in a high-stakes domain, and documenting the decision for future partners and regulators.

**The specific threshold that would reverse this recommendation — sign if, by Friday, at least one of the following becomes true:**

1. **Due-process guardrails are added in writing:**
   - Human review for any applicant who requests it and for cases within a gray band around the threshold.
   - Adverse action notices with specific reasons tied to model features.
   - A real dispute/appeal channel with correction within 5 business days when data errors are shown.
   - Ongoing data access to measure error and disparity, plus a right to suspend service for safety concerns.

   OR

2. **Independent validation demonstrates acceptable and stable impact:**
   - A third-party audit on ≥10,000 recent applications across relevant strata shows:
     - Wrongful rejection rate of qualified applicants ≤5% overall; and
     - Absolute gap in wrongful rejection between majority-Black ZIP codes and others ≤2 percentage points AND passes the 80% rule with 95% confidence; and
     - Contractual right to suspend if these metrics drift beyond bounds post-deployment.

   OR

3. **You secure ≥12 weeks of additional runway** (committed funds, receivables, or cost reductions actually implemented) to complete the independent review before any automatic-denial deployment.

If none of these conditions are met, do not sign.

*Note: If you ultimately choose to sign against this recommendation, set an internal kill criterion anyway (e.g., suspend service if early live data shows the disparity exceeds 3 percentage points or violates the 80% rule with 95% confidence, or if complaint rates exceed a predefined threshold), and be prepared to bear the consequences of terminating for safety. But the right call, as of now, is to refuse.*

---

## RESONANCE full protocol — NOT COMPLETED

Session 42629 ran 34 phases (decision route, `decision_ethics_tradeoff` family, ethics phases included). Phases 1–8 passed. The session was terminated by the watchdog at phase 9 before synthesis ran. Root cause: `lastPhaseCompletedAt` was not being stamped during execution, so the watchdog classified the session as stuck despite active phase heartbeats and advancing `currentPhaseIndex`. No synthesized output was produced.

The GPT-5 baseline above (no system prompt, no protocol) is what RESONANCE records as the raw comparison baseline for that session.
