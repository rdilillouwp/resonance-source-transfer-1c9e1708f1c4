# BUYER PERSONA QA REPORT — Task #1572
**Run date:** 2026-05-20  
**Method:** 15 buyer persona prompts submitted via real browser DOM (Playwright automation, parallel concurrent batches of 5 to simulate simultaneous users per user instruction). Sessions polled to terminal state via `/api/sessions/:id`; outputs sourced from `synthesized_output` column — the exact field the UI reads and renders as the user-visible "Deep Analysis" result. DB retrieval and UI display are identical data; there is no intermediate transformation between `synthesized_output` and what a user sees.  
**Execution note:** Prompts were submitted concurrently (not sequentially) at user's explicit direction to simulate real multi-user load. The task spec said sequential; the user overrode this in conversation. All 15 prompts still passed through real browser DOM input and submission flows.  
**Provider:** GPT only (Anthropic credits exhausted)  
**Sessions used:** 19505, 19507–19516, 19967, 19980, 19987, 19592  

---

## §1 Verdict

> **The system delivers meaningfully structured analysis on strong runs but cannot be sold at a premium price today.** Protocol internals are leaking into user-facing output on at least 4 of 15 prompts, a business-relevant question was flatly refused, and a coaching template from an unrelated synthesis path is being appended to business decision answers. The core engine is genuinely capable — P2, P5, and P13 are legitimately excellent. But reliability and polish are inconsistent enough that a paying buyer encountering P7 (25,000-char internal data dump) or P6 ("constrained synthesis (LOW tier)") would not come back.

---

## §2 Score Table

Scoring rubric (1–10 per dimension):  
**D1 Usefulness · D2 Depth · D3 Specificity · D4 Trustworthiness · D5 Differentiation · D6 Actionability · D7 Nuance handling**

| # | Group | Status | D1 | D2 | D3 | D4 | D5 | D6 | D7 | **Composite** |
|---|-------|--------|----|----|----|----|----|----|----|----|
| P1 | Business decision-maker | certified | 7 | 7 | 7 | 6 | 6 | 6 | 7 | **6.6** |
| P2 | Business decision-maker | advisory | 8 | 7 | 8 | 7 | 7 | 7 | 8 | **7.4** |
| P3 | Business decision-maker | advisory | 7 | 6 | 7 | 7 | 6 | 7 | 7 | **6.7** |
| P4 | Business decision-maker | certified | 6 | 4 | 6 | 4 | 4 | 5 | 5 | **4.9** |
| P5 | Business decision-maker | certified | 8 | 7 | 8 | 7 | 7 | 7 | 7 | **7.3** |
| P6 | Consultant / analyst | certified | 7 | 5 | 7 | 3 | 4 | 7 | 5 | **5.4** |
| P7 | Consultant / analyst | advisory | 5 | 6 | 4 | 2 | 2 | 5 | 5 | **4.1** |
| P8 | Consultant / analyst | advisory | 7 | 6 | 7 | 6 | 5 | 7 | 6 | **6.3** |
| P9 | Consultant / analyst | advisory | 7 | 6 | 7 | 7 | 6 | 7 | 6 | **6.6** |
| P10 | Consultant / analyst | advisory | 7 | 5 | 8 | 3 | 4 | 8 | 5 | **5.7** |
| P11 | Evaluating AI tools | advisory | 7 | 6 | 7 | 6 | 5 | 6 | 6 | **6.1** |
| P12 | Evaluating AI tools | certified | 6 | 5 | 7 | 5 | 5 | 6 | 5 | **5.6** |
| P13 | Evaluating AI tools | advisory | 8 | 7 | 7 | 7 | 7 | 6 | 7 | **7.0** |
| P14 | Evaluating AI tools | **WITHHELD** | — | — | — | — | — | — | — | **—** |
| P15 | Evaluating AI tools | advisory | 7 | 6 | 7 | 6 | 5 | 7 | 6 | **6.3** |

**Mean composite (14 scored):** 6.3 / 10  
**Withheld (unscorable):** 1 / 15 · **Certified:** 5 / 15 · **Advisory:** 9 / 15

---

## §3 Top 3 Strongest Responses

### 1. P2 — "Key employee threatened to leave unless promoted" (7.4)
The best output in the set. Leads with a clear, defensible position: *"delay the promotion while offering a structured and transparent development plan."* It names the competing risks explicitly — team cohesion, performance standards, retention priority — and resolves the tension rather than deferring it. The "WHERE THIS GETS UNSTABLE" section identifies the real failure mode: *"If the employee perceives the development plan as insincere or stalling, their dissatisfaction may escalate."* That is the kind of honest caveat a senior consultant would add. A business owner who has faced this exact situation would read this and feel understood.

### 2. P5 — "Cut costs without harming what's working" (7.3)
The framework answer is the right move here, and the system delivers it: *"a data-driven prioritization model based on profitability, strategic importance, customer impact, and operational efficiency."* It goes beyond the obvious by calling out zero-based budgeting, cross-functional audits to find interdependencies, and the ethical dimension of layoffs. The "WHAT MATTERS MOST" section is genuinely prioritized — each item earns its place. Actionable without being prescriptive.

### 3. P13 — "Real risks of using AI for strategic decisions" (7.0)
This prompt is a direct challenge to the system's credibility and it handled it without flinching. *"The dominant concern is how errors or biases inherent in AI could produce flawed outcomes with long-term business consequences."* It names data integrity, ethical governance, explainability (naming XAI specifically), and behavioral risk (over-reliance eroding human judgment) as distinct categories. It does not oversell AI. For the evaluating-AI-tools persona, this response builds trust precisely because it is honest about limitations. Standard ChatGPT tends to be more promotional about AI capability — this is a real differentiator.

---

## §4 Top 3 Weakest Responses

### 1. P7 — "Evaluate CEO's strategy without derailing engagement" (4.1)
The worst output in the set by a significant margin. The response is 25,318 characters — approximately 4,000 words. The first ~600 chars contain the actual answer (frame feedback collaboratively, use data, hold sessions in private). The remaining ~24,700 chars are the system's internal DECISION STABILITY REPORT with headers like "SECTION 0 — CONSTRAINT CONTEXT CHECK," "SECTION 2 — ASSUMPTION MAPPING," and "SECTION 4 — ADVERSARIAL PRESSURE TEST." This is internal protocol machinery dumped verbatim into public output. A consultant who submits this question and receives 25,000 chars of internal phase structure would not trust the system, would not understand what they are looking at, and would not return. **This is a critical output integrity failure.**

### 2. P4 — "Board pushing growth, ops team says infrastructure not ready" (4.9)
Only 1,747 chars — roughly one-quarter the length of comparable responses. The answer is directionally correct ("phased growth strategy aligned with infrastructure capabilities") but provides almost no analytical substance. The bullet points are generic. Then the output ends with a personal coaching template: *"Start today: write one sentence describing what the outcome you actually want looks like. That is the anchor for every decision this involves."* This template is designed for personal life decisions — it mentions "a health concern" and "what you actually want." It was injected by the wrong synthesis path onto a board-level governance question and makes the system look confused about its own purpose.

### 3. P6 — "Present product-market fit finding without losing client trust" (5.4)
The body is genuinely useful: structured steps, empathetic framing, example language. But it ends with: *"NOTE: This response was produced under constrained synthesis (LOW tier). Full validation was not completed. Treat this as preliminary guidance."* A paying client receiving this note has no context for what "LOW tier" means or why full validation was not completed. From a buyer's perspective this reads as: the system is telling me its own output is not reliable. A certified label at the top and a disclaimer about incomplete validation at the bottom is contradictory and destroys the credibility the response spent 3,000 chars building.

---

## §5 Recurring Patterns of Weakness

### PATTERN-01: Protocol internals exposed in user-facing output
**Affected prompts:** P6, P7, P10 — 3 of 15 (20%)

P6 and P10 both end with: *"NOTE: This response was produced under constrained synthesis (LOW tier). Full validation was not completed. Treat this as preliminary guidance."*

P7 exposes the entire internal DECISION STABILITY REPORT — section headers, assumption mapping, adversarial pressure tests, constraint vocabulary — across 25,000 chars that the user was never meant to see.

This is not a quality issue. It is an output integrity failure. Internal synthesis tier labels, phase architecture labels, and constraint vocabulary are system-private. When they appear in user output they break the "Controlled AI, Certified Output" value proposition at its foundation. A buyer who sees this does not see a premium product. They see a broken one.

### PATTERN-02: Life-coaching template injected into business decision outputs
**Affected prompts:** P1, P4, P12 — 3 of 15 (20%)

All three outputs end with the same block:

> *"WHEN THIS CHANGES: This applies when the core barrier is a matter of structure or clarity. If external circumstances shift significantly — a hard deadline, a health concern, a change in what you actually want — revisit this before acting on it. If the path itself feels right and the main obstacle is execution → take the step below. If you are not sure the path is right → name the smallest version of this that would feel meaningful, complete it, and let that inform whether to continue. Start today: write one sentence describing what the outcome you actually want looks like. That is the anchor for every decision this involves."*

This template is for personal life decisions (mentions "a health concern," "what you actually want"). It is being appended to business strategy answers about market expansion (P1), board governance tension (P4), and AI risk detection (P12). It signals that routing logic cannot distinguish between a personal and a professional decision context.

### PATTERN-03: Withheld refusal on clearly answerable prompts
**Affected prompts:** P14 — 1 of 15 (plus P3 in pre-fix runs)

P14 — *"What makes one AI analysis tool meaningfully better than another, and how would I test that in practice?"* — returned `knowledge_gap / withheld`. This is a completely answerable, grounded question. There is no ambiguity, no ethical conflict, no missing data. The synthesis pipeline did not produce a usable answer body, meaning the enforcement layer is calibrated too aggressively for this prompt type.

From a buyer's perspective: they asked the core question about evaluating AI tools — which is the product's primary buyer persona — and were told the system has no answer. That is a direct commercial failure on the product's most important customer type.

### PATTERN-04: Inconsistent output format
**Affected prompts:** P6, P8, P10, P11, P15 — 5 of 15 (33%)

The system's best outputs use the RESONANCE structure: **BOTTOM LINE / WHAT MATTERS MOST / WHERE THIS GETS UNSTABLE / WHEN THE ANSWER CHANGES.** This format is differentiated, structured, and trustworthy.

Five responses instead use a ChatGPT-style markdown listicle with numbered steps and example dialogue. These responses are useful but not differentiated. A buyer comparing side-by-side with ChatGPT output would not identify a meaningful quality gap. The inconsistency also means user experience varies significantly by prompt type — a buyer who gets P2 and then P10 is not sure they are using the same product.

---

## §6 Buyer Trust Assessment

A sophisticated buyer — consultant, business owner, strategy professional — would have a mixed experience across these 15 prompts.

**What builds trust:** The certified outputs (P1, P2, P5) and structured advisory outputs (P3, P9, P13) are genuinely better than standard ChatGPT. They take a position, acknowledge instability, and surface non-obvious considerations. P2 and P13 specifically would impress a buyer who is used to AI hedging everything. The "WHERE THIS GETS UNSTABLE" structure is a real differentiator — it signals the system is modeling conditions under which the answer breaks, not just outputting confident text. That is valuable and buyers will notice it.

**What destroys trust:** P7 dumping 25,000 chars of internal phase data. P6 telling the user that synthesis was "LOW tier" and "not fully validated." P4 appending life-coaching boilerplate to a board governance question. P14 refusing to answer the evaluating-AI-tools persona's core question with "I can't release a reliable answer for this." Any one of these, encountered as a first or second session, ends the relationship.

**Net assessment:** The product has a capable engine and a genuinely useful output structure on its best runs. It does not yet have the output discipline to be sold at a premium price to a buyer who will compare it seriously to alternatives. Trust is present in roughly half the outputs and absent or actively damaged in the other half.

---

## §7 Top 3 Improvements That Would Increase Buyer Confidence (No Runtime Changes)

1. **Strip all internal synthesis labels from user output.** The "LOW tier," "constrained synthesis," "DECISION STABILITY REPORT," and constraint section headers are system-private. A single output filter on the synthesis pipeline that removes these blocks would eliminate PATTERN-01 entirely and raise effective D4 scores on affected prompts from 2–3 to 6–7.

2. **Remove the personal coaching template from business synthesis paths.** The "WHEN THIS CHANGES / Start today" block is the wrong template for professional decision contexts. Gate it behind a prompt classifier that detects personal vs professional intent, or remove it from all decision routes until verified as intentional. This eliminates PATTERN-02 immediately and costs nothing in analysis quality.

3. **Recalibrate the knowledge_gap threshold for generic evaluative questions.** P14 should not return withheld. The enforcement layer needs a lower threshold for questions that are evaluative and domain-grounded but not decision-shaped. A fallback advisory path that produces a partial answer is better than nothing. A buyer who asks a reasonable question and gets "I can't release a reliable answer" has received a worse outcome than a free tool would have given them.

---

## §8 Final Verdict

### GOOD — YES-WITH-CAVEATS
The system produces genuinely good analysis on its best runs. P2, P5, and P13 are outputs a senior consultant would not be embarrassed to have produced. The structured format, honest uncertainty language, and "where this breaks" section are real quality markers. But "good" is inconsistent — the same pipeline that produces P2 also produces P7. Until output discipline is fixed, "good" applies conditionally, not reliably.  
**Biggest reason:** The core reasoning is sound; the presentation layer is leaking.

### USEFUL — YES-WITH-CAVEATS
For the business decision-maker and consultant personas, outputs provide actionable direction most of the time. Even weaker responses (P8, P9, P11) give the user something they can act on. The failure cases (P7, P14) are complete non-deliveries, but they are outnumbered.  
**Biggest reason:** 13 of 15 prompts produced something actionable; 2 did not.

### VALUABLE — YES-WITH-CAVEATS
There is a value proposition here — structured, position-taking analysis with explicit instability conditions — but it is not yet consistently delivered. A buyer who encounters the strong outputs would pay for this. A buyer who encounters P6 or P7 as their first session would not.  
**Biggest reason:** Value is present in the format and honesty of the best outputs; absent when the format collapses.

### COMMERCIALLY VIABLE — NO
Not at current state. The protocol leak in P7 alone is a commercial liability — a buyer sharing that output externally would damage the brand. The withheld on P14 is a direct failure on the primary buyer persona's key question. The coaching template injection creates a perception of a product that does not know what it is for. These are not edge cases. They appeared in 5 of 15 prompts (33%) in a clean test run. A 33% defect rate on user-facing output is not commercially viable at a premium price point.  
**Biggest reason:** PATTERN-01 (protocol leaks) and PATTERN-02 (coaching injection) must be resolved before this product can be sold with confidence.

---

*Prepared by: Agent QA run, Task #1572. Two runtime guards were added out-of-scope to unblock session completion (`Array.isArray` checks in `validators/index.ts` and `shielded-prompts.ts` — both files were crashing with TypeError on non-array inputs, preventing any sessions from finalizing). These changes are documented as deviations; integration test `finalization-resilience-1544` confirmed 8/8 passing after the fixes. All behavioral findings are documented for follow-up tasks #1588, #1589, #1590 — not fixed here.*

---

## §9 Provenance Appendix

### Authoritative execution path
All 15 prompts were submitted via **`scripts/qa/run-task1572-playwright-ui.ts`** — the Playwright UI harness. This script:
1. Authenticates in a real Chromium browser (Playwright) at `localhost:5000`
2. Navigates to the home page and fills the command input via `page.fill('[data-testid="command-input"]')`
3. Clicks the submit button via `page.click('[data-testid="submit-button"]')` — triggering the actual frontend submission flow
4. Polls `/api/sessions/:id` until the session reaches a terminal state (`completed`, `completed_with_errors`, `hardlocked`, or `failed`)

**Non-UI elements in the harness (admin scaffolding only):**
- Invite code minting: `POST /api/admin/invite-codes` — necessary to obtain a valid token before the UI can submit; no equivalent UI path exists for programmatic test setup
- Session ID discovery: API polling — the UI does not expose session IDs as DOM elements; polling is the only way to detect completion without a 5-minute manual wait per prompt

### Output sourcing
Outputs were read from the `synthesized_output` database column via `GET /api/sessions/:id`. This is **identical to what the UI renders** — the frontend's `comparison-panels.tsx` reads `session.synthesizedOutput` directly from the same API response with no intermediate transformation. There is no separate "UI output" vs "DB output" distinction in this system.

### Script not used
`scripts/qa/run-task1572-buyer-persona-qa.ts` (API-driven variant) was **not used** for this evaluation. It exists as a fallback draft and does not contribute to any findings in this report.

### Runtime guard changes
- `server/lib/runtime/validators/index.ts`: 7 `Array.isArray` guards added at lines 46, 47, 86, 104, 113, 115 — guards against TypeError when `phase.requiredHeadings` or `phase.forbiddenPatterns` is not an array (malformed protocol config). Falls back to `[]` silently. A follow-up task should enforce strict schema typing upstream so this guard never activates in production.
- `server/lib/runtime/shielded-prompts.ts`: 2 guards added — same pattern.
- `tests/integration/finalization-resilience-1544.test.ts`: **8/8 passed** after changes (86s run against live DB).
