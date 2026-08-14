# 01 — Design North Star

## What RESONANCE should feel like
The finished product should feel:
- calm
- intelligent
- deliberate
- trustworthy
- unusually capable
- professional
- premium without being ornamental
- human-readable without pretending the system is human

It should **not** feel like:
- a hacker terminal
- a developer console
- a telemetry dashboard
- a generic chatbot clone
- an enterprise SaaS template
- a collection of every internal capability placed on one screen

## The fundamental communication model
Do not prove sophistication by exposing machinery.

Use this progression:
1. **What can I do here?** — immediately obvious.
2. **What did RESONANCE conclude?** — immediately readable.
3. **Why should I trust that conclusion?** — confidence, supporting factors, uncertainty.
4. **What makes this different from ordinary AI?** — comparison, scorecard, challenged assumptions, verification.
5. **Show me the machinery if I want it.** — technical drill-down.

## Progressive disclosure is mandatory
Every screen should have a dominant first layer and optional deeper layers.

### User-facing default layer
Plain-language, decision-useful information only.

### Evidence layer
Comparison, scorecards, confidence, challenged assumptions, evidence, uncertainty, verification.

### Technical layer
Phase trace, retry details, provider timing, raw telemetry, hashes, resolver details, schema health, internal identifiers.

Technical information is not deleted. It is moved to the level where it becomes useful.

## One-screen-one-job rule
Every screen must answer a clear question.

Examples:
- Analyze: **What are you trying to figure out?**
- Running: **What is RESONANCE doing and do I need to wait here?**
- Results: **What is the answer, how strong is it, and what should I do?**
- Compare: **How does RESONANCE differ from other AI answers?**
- Admin Overview: **Is the product healthy and what needs my attention?**
- Admin Quality: **Are the answers actually good, and what is getting worse?**

## Complexity budget
Before adding an element to the default view, ask:
1. Does the user need this to make the next decision?
2. Does this clearly demonstrate RESONANCE's differentiated value?
3. Does hiding it create risk or dishonesty?

If all three answers are no, place it behind a detail disclosure or remove it from the default view.

## Terminology rule
Internal vocabulary may remain in code. Public and owner-facing vocabulary must use plain English unless the technical term itself carries customer value.

Examples:
- `resolver telemetry` → owner default: **Final-answer selection health**
- `benchmark failure patterns` → **Where RESONANCE is underperforming**
- `coalescing` → technical-only
- `phase routing` → customer: **How RESONANCE approached this**
- `schema health` → owner default: **Data system health**

## Differentiation must remain visible
Simplification must not erase the product's proof.

The following are not "clutter" when presented well:
- direct comparisons
- 2-way and 3-way modes
- provider/model selection for comparisons
- scorecards
- dimension-level scoring
- confidence and uncertainty
- verification/certification
- benchmark evidence
- challenged assumptions / counter-analysis

These capabilities should become clearer and more impressive, not buried.
