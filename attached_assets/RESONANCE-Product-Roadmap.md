# RESONANCE — Product Differentiation Roadmap

**Phase:** Post-validation. Runtime is stable. Goal shifts from "make it not fail" to "make it feel more intelligent than frontier models."

**Rule:** Internal runtime stays as complex as needed. Public output must feel calm, coherent, intelligent, and human. Users should never feel like they're reading middleware.

**Patent boundary:** Everything below is presentation-layer and delivery-layer work. Core phases, validation enforcement, publication gating, and authoritative state architecture do not change.

---

## Agreed Execution Order

| # | Task | Depends On |
|---|------|-----------|
| 1 | #1696 — Clean public output | nothing |
| 2 | #1699 — Competitive benchmark suite | #1696 |
| 3 | #1697 — Domain-aware structure enforcement | #1699 |
| 4 | #1698 — Trust signal alignment | #1697 |
| 5 | #1700 — Domain generalization / template smell | #1698 |
| 6 | #1701 — Cognitive modes | #1700 |

---

## Task #1696 — Clean Public Output

**Depends on:** nothing
**Run:** first

### The Problem

Phases 3–5 of the decision stack (Adversarial Pressure, Commitment Binding, Monitoring Dashboard) append their raw output directly to `synthesizedOutput` with `════` separators. Users see:

- `DECISION MONITORING DASHBOARD (Phase 5)`
- `USER INPUT REQUIRED`
- `PHASE STATUS: FAILED`
- `inferred estimate: 12%` (internal audit label leaking into prose)

This destroys trust immediately. A correct answer looks broken.

### The Fix

After the decision stack completes, split `synthesizedOutput` at the first `════` separator. Everything before = clean public output. Everything after = stored in `decisionStackDetail` for admin access only. Add explicit sanitization guards — don't rely only on the separator. Strip `inferred estimate:` prefix from public output (leave the number, remove the label). Trust LLM WHY output over template fallback.

### Done Looks Like

- Public users see: decision, WHY, primary risk, reversal conditions, action step — nothing else
- Admins retain full Phase 3–5 stack detail — stored, not deleted
- Before/after example from one live decision session proves it
- Invariant tests: no public output may contain runtime headers, separators, or audit markers
- Admin-retention tests: removed detail is still retrievable

### Out of Scope

Phase logic redesign, non-decision synthesis, frontend changes.

### Steps

1. Split `currentResult.synthesizedOutput` at the first `════` separator after the decision stack completes. Store pre-separator content as clean public output. Store post-separator content in `decisionStackDetail` for admin access.
2. Add explicit sanitization guards for: `PHASE STATUS:`, `USER INPUT REQUIRED`, `ADVERSARIAL PRESSURE SIMULATION`, `DECISION MONITORING DASHBOARD`, `inferred estimate:`, `DECISION COMMITMENT & ACTION BINDING`, `════` separators.
3. In the synthesis correction layer, strip the `inferred estimate:` prefix — leave the bare number, remove the internal label.
4. Strengthen LLM WHY passthrough in `buildSemanticWhy` — use LLM output directly when substantive; only invoke constraint-injection template when LLM output is empty or fails banned-language check.
5. Persist `decisionStackDetail` in session metadata for admin retrieval.
6. Add invariant tests and before/after fixtures. Add live smoke validation using a real decision prompt.

### Key Files

- `server/lib/runtime/final-answer-synthesizer.ts` (lines 7747–8038)
- `server/lib/runtime/decision-serializers.ts`
- `server/lib/runtime/output/banned-language-filter.ts` (lines 274–330)

---

## Task #1699 — Competitive Benchmark Suite

**Depends on:** #1696
**Run:** second

### The Problem

There is no objective proof RESONANCE produces better answers than GPT, Claude, or Gemini. One hand-tested comparison is not scalable and not investor-credible. Every quality improvement after this is vibes-based optimization without a truth signal. This task creates the measuring instrument that makes all subsequent work objectively verifiable.

### The Fix

15 stable decision prompts across all domains — life decisions, career, relationships, grief/loss, ethics, ambiguity, strategic tradeoffs, personal growth, practical decisions. For each prompt: collect outputs from RESONANCE, GPT-4.1, Claude, and Gemini. Apply a blind scoring rubric across 7 dimensions. Produce a comparison report.

### Done Looks Like

- 15 prompts committed as stable fixtures — neutral, not designed to favor RESONANCE
- All 60 outputs (15 × 4 models) collected and stored in structured format
- Blind scoring applied — evaluator doesn't know which model produced which output
- 7 scoring dimensions: usefulness, trustworthiness, specificity, emotional intelligence, actionability, decisiveness, nuance (1–5 each)
- Report shows where RESONANCE leads, ties, and trails per domain and dimension
- Re-runnable: one command to add a prompt or rerun against a new model version
- Usable as investor material and internal quality truth signal

### Out of Scope

Automated LLM-judge scoring in v1 (human-scored for credibility), frontend visualization, runtime code changes, prompts designed to favor RESONANCE.

### Steps

1. Define 15 benchmark prompts across all target domains. Select the hardest, most ambiguous, most nuanced decisions where good judgment matters most. Commit as fixture files.
2. Define the blind scoring rubric with explicit 1/3/5 definitions for each of the 7 dimensions. Include an overall impression score.
3. Collect outputs: run RESONANCE via live API, run GPT-4.1, Claude, and Gemini directly. Store all outputs as structured JSON/markdown alongside each prompt fixture.
4. Score outputs blind.
5. Aggregate scores by model and dimension. Produce comparison report. Identify where RESONANCE leads, ties, and trails.

### Key Files

- `scripts/qa/run-task1684-smoke-test.ts`

---

## Task #1697 — Domain-Aware Output Structure Enforcement

**Depends on:** #1699
**Run:** third

### The Problem

After #1696 cleans the channel, what remains still lacks consistent structure. The runtime prompts for a 5-element decision structure but does not enforce it post-generation. Decisions appear halfway through. Action steps are buried.

Critical constraint: the 5-element structure (decision → WHY → risk → reversal → next action) breaks for emotional domains. A grief prompt that ends with "Concrete next action: schedule therapy" is clinical, detached, and wrong. Structure enforcement must be domain-aware — not universal serialization.

**Target structure for decision-type prompts:**
1. Core decision — first, not buried
2. WHY reasoning — the dominant driver
3. Primary risk / uncertainty
4. What would change the recommendation
5. Concrete next action *(omitted or reframed for emotional/reflective domains)*

### Done Looks Like

- Decision-type runs consistently open with the decision (within first 200 characters)
- All applicable structural elements present per domain
- Grief, loss, and values prompts do not get mandatory action items
- Output reads as natural prose with stable cognitive arc — not a form
- Benchmark scores show measurable improvement in structure consistency after this task vs. before
- Invariant tests assert correct element presence per domain

### Out of Scope

Visible section headers or form-like structure, non-decision prompts, frontend changes.

### Steps

1. Audit structure consistency: run 5 decision prompts from the benchmark suite through the pipeline. Document which elements are missing or out of order.
2. Implement domain classification at the structure enforcement layer to determine which elements are mandatory vs. optional per domain.
3. Add semantic presence enforcement pass: after Phase 1+2 produces clean public output, check for each required element using pattern/length heuristics. Missing elements trigger a targeted repair prompt.
4. Enforce decision-first ordering: if the core decision is not in the first 150 characters, surface it to the top.
5. Add invariant tests per domain.

### Key Files

- `server/lib/runtime/final-answer-synthesizer.ts`
- `server/lib/runtime/decision-serializers.ts`

---

## Task #1698 — Trust Signal Alignment

**Depends on:** #1697
**Run:** fourth

### The Problem

A strong public answer currently receives "advisory" or a degraded certification badge because internal phase mechanics experienced recoverable issues — a retry, a short intermediate output, a signal validation warning. Users interpret this as "the answer is unreliable" even when the public answer is excellent. This is a category-level product problem.

This is NOT "ignore all internal problems." The distinction is precise:

| Internal issue | User trust impact |
|---|---|
| Retry loop, recovered | None |
| Short intermediate output, recovered | None |
| Coherence degradation | Degrade signal |
| Reasoning gap | Degrade signal |
| Unsafe synthesis | Degrade signal |
| Low-confidence semantic resolution | Degrade signal |

Goal: **calibrated confidence** — honest but decisive. Not fake certainty, not cowardly hedging.

### Done Looks Like

- Sessions with recoverable internal mechanics + complete public answer → CERTIFIED
- Sessions with genuine coherence failure, reasoning gaps, or unsafe synthesis → still degraded
- Public trust signal driven by `publicAnswerQuality` (computed from the public output itself), not by internal terminal status
- Admins still see full internal execution health detail — nothing hidden
- Certification invariant tests pass. Publication-state architecture unchanged.

### Out of Scope

Changing publication-state gating (certified/advisory/withheld decision model), removing validation enforcement, frontend badge redesign, inflating confidence on genuinely weak answers.

### Steps

1. Map current signal bleed paths — identify which internal states force a public trust downgrade on runs where the public output is complete and coherent.
2. Define `publicAnswerQuality` criteria: all required structural elements present, no banned language, minimum length, coherent decision/WHY alignment.
3. Introduce `publicAnswerQuality` as a distinct computed field after the output cleanup pass.
4. Reroute certification display logic: user-facing badge driven by `publicAnswerQuality`, not internal terminal status. Internal status continues feeding admin view only.
5. Add invariant tests: session with internal retries + complete public answer ≠ degraded to users. Session with empty/incomplete public answer = still degraded.

### Key Files

- `server/lib/runtime/final-answer-synthesizer.ts`
- `server/routes.ts`
- `server/storage.ts`

---

## Task #1700 — Domain Generalization / Eliminate Template Smell

**Depends on:** #1698
**Run:** fifth

### The Problem

The WHY generation layer has career-shaped fallback logic. When a relationship, grief, health, or financial decision triggers the fallback path, it inherits the rhetorical skeleton of career reasoning. Users feel this subconsciously — "I've seen this exact reasoning cadence before." Template smell is one of the biggest hidden AI quality weaknesses. Frontier models suffer from it too, which makes eliminating it a real differentiator.

The goal is **semantic variability** — same analytical rigor, different rhetorical form, different pacing, different emotional cadence calibrated to the domain. A grief question should not read like a strategic planning memo.

### Done Looks Like

- WHY generation produces meaningfully different rhetorical structure across: business/financial, career, relationship, grief/loss, health, ethics/values
- Career-domain fallback template does not activate for non-career prompts
- A human reading 5 RESONANCE outputs across 5 domains cannot identify a repeating sentence structure or reasoning cadence
- Benchmark emotional intelligence and specificity scores improve for non-career prompts
- LLM WHY trusted and passed through when substantive; domain-aware fallback only activates when LLM output is empty or fails banned-language check

### Out of Scope

Changing decision stack phases, making outputs stylistically random (variability must be semantic not arbitrary), non-decision synthesis paths.

### Steps

1. Map fallback activation paths in `buildSemanticWhy` — document which conditions trigger the career-domain template and which domain prompts currently hit them.
2. Introduce domain classification before the fallback runs, using existing route profile and input signals (no new LLM call).
3. Replace the single career-shaped fallback template with domain-aware rhetorical guidance per domain — lightweight prompting differences, not new templates.
4. Strengthen LLM WHY passthrough: if LLM produced a substantive WHY, use it directly regardless of domain.
5. Cross-domain regression test: 6 fixture prompts (one per domain) verify correct classification, no career-template language in non-career outputs, no detectable shared cadence.

### Key Files

- `server/lib/runtime/decision-serializers.ts`
- `server/lib/runtime/final-answer-synthesizer.ts`

---

## Task #1701 — Cognitive Modes / Domain-Aware Delivery Layer

**Depends on:** #1700
**Run:** sixth

### The Problem

GPT and Claude have one delivery mode: helpful assistant. RESONANCE can have many. This is near-term buildable and immediately visible to users — frontier models still consistently fail at delivering appropriate emotional register per domain.

This is a delivery-layer feature, not a phase redesign. No phase logic, validation, or publication gating changes. What changes is how the final answer is voiced.

**Six initial modes (auto-detected from input, not user-selected in v1):**

| Mode | Activates for | Character |
|---|---|---|
| **Decisive** | Clear decision prompts with sufficient info | Direct, picks a side in the first sentence, no hedging |
| **Strategic** | Business, competitive, planning | Structured reasoning, tradeoff emphasis, scenario framing |
| **Reflective** | Identity, values, meaning, personal growth | Slower pacing, holds complexity without premature resolution |
| **Compassionate** | Grief, loss, relationship rupture | Acknowledgment before analysis, no obligatory action items |
| **Clinical** | Health, legal, high-stakes factual | Precise, evidence-first, no emotional language |
| **Adversarial** | User wants assumptions challenged | Actively argues against the user's stated preference |

### Done Looks Like

- Mode detected from existing signals (route profile, domain classification, emotional register) — no new LLM call
- Mode-specific delivery instructions injected into synthesis system prompt before LLM call
- Grief prompts do not end with mandatory action items
- Business decisions do not use therapeutic language
- "Challenge my thinking" prompts actively argue back
- Benchmark suite includes 3+ prompts validating mode differentiation
- Mode stored in session metadata for admin review and accuracy auditing

### Out of Scope

User-selectable mode in v1 (manual override is v2), new phases or validation steps, changes to certification or publication state architecture.

### Steps

1. Map existing mode signals — audit which of: route profile, input content type, domain classification, emotional register signals can be combined to reliably detect the correct mode.
2. Define mode delivery profiles for all 6 modes: opening style, whether action items are mandatory/optional/excluded, emotional register, structural emphasis, pacing guidance.
3. Implement mode selection at synthesis entry point using existing signals. Inject mode delivery profile into synthesis system prompt.
4. Test mode differentiation with 6 fixture prompts — one per mode.
5. Store detected mode in session synthesis metadata.

### Key Files

- `server/lib/runtime/final-answer-synthesizer.ts`
- `server/lib/runtime/decision-serializers.ts`

---

## Longer-Term (Not Yet Tasked)

### BYOK Resolution — Commercial Friction
Regular people don't have Anthropic/Gemini API keys. The BYOK model means most public users run on OpenAI only, limiting the multi-model depth core to the value proposition. Path forward: credit system or subscription tier where RESONANCE provides the compute. This is a business model decision, but it is currently blocking mainstream adoption regardless of output quality.

### Latency as Perception
3–8 minutes is a long wait. Don't optimize the engine yet — optimize how the wait *feels*. Better stage labels, visible momentum, long-wait reassurance. Users tolerate latency when they trust the process and feel it working. This is presentation-layer work, not engine optimization.

### Memory-Coherent Identity
The path from chatbot to advisor. Continuity across sessions: remembering psychological patterns, tracking user contradictions, evolving guidance over time. Biggest long-term differentiator. Requires user data model changes.

### Speed Optimization
Last. Users forgive latency. They do not forgive genericity.

---

## What NOT to Do

- Rewrite the runtime architecture
- Remove publication gating or validation enforcement
- Expose more protocol internals to users
- Over-engineer visible structure ("AI sophistication theater")
- Optimize for verbosity or sounding philosophical
- Make quality improvements before the benchmark is in place to measure them

---

*RESONANCE — Post-Validation Phase Product Differentiation Roadmap*
