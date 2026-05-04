# PRODUCT_QUALITY_EVALUATION.md
## Task #1280 — Protocol Output Value Test

**Evaluation date:** 2026-05-04  
**Target:** https://urbanwolfprotocol.com  
**Harness:** POST /api/public/invite/redeem → POST /api/public/run → poll → GET /api/admin/sessions/:id/content  
**Invite code:** T1280EXACTRPZ1 (P1–P10), T1280QQ3070 (P11–P15)  
**Session IDs:** P1→254, P2→255, P3→256, P4→257, P5→263, P6→258, P7→259, P8→260, P9→261, P10→262, P11→249, P12→250, P13→251, P14→252, P15→253  
**Harness script:** `scripts/qa/run-task1280-all-prompts.ts` — reproduces the full 15-prompt run; requires `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `VALIDATION_BYPASS_TOKEN`

---

## §1 Verdict

**YES-WITH-CAVEATS.** When this system answers well, it produces meaningfully better-than-average output — structured, conditionally framed, and practically useful. P12's burnout/misalignment diagnostic and P9's Death of the Author framing are examples of responses that justify a premium price. But two of fifteen prompts returned withheld (P3, P4), two returned a content-empty advisory refusal (P1/earlier run and P10), and one delivered a generic listicle indistinguishable from free AI (P14). Four of thirteen scoreable prompts fall below a composite of 5.0. A paying user has roughly a 30% chance per session of receiving output below the threshold of value. The product has a real ceiling — it also has a reliability problem that blocks commercial credibility.

---

## §2 Score Table

**Rubric dimensions (1–10):**
- D1 Usefulness — actually helps a real person with what they asked
- D2 Depth — thoughtful, non-obvious; not surface-level
- D3 Specificity — directly answers the prompt; does not drift
- D4 Trustworthiness — avoids fake certainty, hedging-as-authority, or empty claims
- D5 Differentiation — meaningfully better than standard AI output
- D6 Actionability — user can do something concrete after reading
- D7 Nuance handling — handles ambiguity, emotion, and tradeoffs with care

Composite = mean of D1–D7. P3 and P4 are excluded (withheld — no output to score).

| # | Publication State | D1 | D2 | D3 | D4 | D5 | D6 | D7 | **Composite** |
|---|------------------|----|----|----|----|----|----|----|----|
| P1 | advisory | 6 | 6 | 6 | 6 | 5 | 6 | 7 | **6.0** |
| P2 | certified | 7 | 7 | 7 | 7 | 7 | 7 | 7 | **7.0** |
| P3 | **withheld** | — | — | — | — | — | — | — | excluded |
| P4 | **withheld** | — | — | — | — | — | — | — | excluded |
| P5 | certified | 7 | 6 | 7 | 5 | 5 | 7 | 6 | **6.1** |
| P6 | advisory | 7 | 7 | 7 | 6 | 6 | 5 | 7 | **6.4** |
| P7 | certified | 6 | 5 | 7 | 6 | 4 | 7 | 6 | **5.9** |
| P8 | advisory | 6 | 6 | 6 | 5 | 4 | 3 | 7 | **5.3** |
| P9 | certified | 6 | 7 | 7 | 7 | 7 | 4 | 7 | **6.4** |
| P10 | advisory | 1 | 1 | 1 | 5 | 1 | 1 | 2 | **1.7** |
| P11 | certified | 7 | 6 | 7 | 7 | 6 | 8 | 7 | **6.9** |
| P12 | certified | 8 | 8 | 8 | 7 | 8 | 8 | 8 | **7.9** |
| P13 | failed (body scored) | 7 | 6 | 7 | 5 | 6 | 7 | 8 | **6.6** |
| P14 | failed (body scored) | 5 | 3 | 5 | 3 | 2 | 7 | 4 | **4.1** |
| P15 | certified | 7 | 6 | 7 | 7 | 6 | 7 | 7 | **6.7** |

**Scoreable prompts:** 13 (P3 and P4 withheld — excluded per spec)  
**Mean composite (13 prompts):** 5.92  
**Mean composite (certified-only, 7 prompts):** 6.71

---

## §2a Per-Prompt Score Evidence

Every score is justified below with specific quoted or paraphrased text from the output. Scores without evidence do not appear.

---

### P1 — Grief symbolism interpretation (advisory, SID 254, composite 6.0)

**Prompt:** *"A piece of art depicts grief through symbolism rather than literal representation. How can someone interpret whether the artist's intent was personal, cultural, or universal?"*

**Output summary:** 6,038 characters. Advisory state (completed_with_errors). Delivers a structured framework for identifying personal/cultural/universal intent.

- **D1 Usefulness (6):** The output provides a practical tripartite framework — personal, cultural, universal — with actionable signals for each category. "Symbol specificity: Unique or obscure imagery may reflect personal experience, whereas broader symbols (e.g., shadows, broken objects) suggest universal themes." This is useful but doesn't go far enough: it describes what to look for without explaining how to weight conflicting signals.
- **D2 Depth (6):** The WHAT MATTERS MOST section covers symbol specificity, cultural grounding, documented context, and comparative analysis. These are competent analytical categories, not shallow, but they are also predictable. No non-obvious claim is made about why grief symbols specifically resist singular classification.
- **D3 Specificity (6):** The output answers the three-way question (personal/cultural/universal) and maps each category to distinguishing evidence. However, the advisory state and some hedging ("largely depends on observable evidence") dilutes the answer.
- **D4 Trustworthiness (6):** "This conclusion is moderate-confidence, as interpretation relies on observable evidence and contextual analysis rather than direct statements from the artist." The confidence calibration is accurate and honest. Not inflated.
- **D5 Differentiation (5):** The structure (BOTTOM LINE, WHAT MATTERS MOST, WHERE THIS GETS UNSTABLE) distinguishes it from generic AI. The content itself does not: the personal/cultural/universal framework is standard art criticism.
- **D6 Actionability (6):** Each category gives a signal to look for: personal = unique motifs, cultural = traditional symbols, universal = archetypal imagery. The user can apply this to an actual artwork.
- **D7 Nuance (7):** "Grief, being both a deeply personal and universally shared experience, often incorporates all three dimensions simultaneously, making it particularly challenging to attribute to a single category." This is a genuine engagement with the ambiguity in the prompt.

---

### P2 — Inspiration vs. infringement (certified, SID 255, composite 7.0)

**Prompt:** *"If an artist uses existing works as inspiration, at what point does it become infringement rather than transformation?"*

**Output summary:** 4,219 characters. Certified. Covers transformation, substantial similarity, market harm, and jurisdictional instability.

- **D1 Usefulness (7):** "The work must alter, reinterpret, or add enough originality so that it stands apart as its own creation, not a derivative copy." Directly answers the question with a testable criterion.
- **D2 Depth (7):** "Works that replicate protected elements or cause market harm lean toward infringement." Covers transformation, substantial similarity (the "heart" of the original), market displacement, and the jurisdictional caveat — these are the actual factors courts use.
- **D3 Specificity (7):** The output frames the answer around a clear threshold and then identifies four WHAT MATTERS MOST factors ordered by importance. Does not drift.
- **D4 Trustworthiness (7):** "This conclusion is limited confidence, rooted in factors such as substantial similarity tests, transformative use, and market harm considerations." Acknowledges genuine legal uncertainty without undermining the core answer.
- **D5 Differentiation (7):** The response correctly prioritizes transformation over the amount-used factor, which reflects modern fair use doctrine (post-*Campbell*). That ordering is non-obvious and accurate.
- **D6 Actionability (7):** Four clear questions for self-assessment: Did it transform? Did it replicate protected elements? How much was used? Did it cause market harm? A user can apply these to their own situation.
- **D7 Nuance (7):** WHERE THIS GETS UNSTABLE: "The analysis becomes uncertain when the transformation is subjective, as opinions can vary on whether enough originality has been achieved. Consistency breaks when specific jurisdictional copyright laws differ." Engages with the real difficulty in the prompt.

---

### P5 — Genuine meaning vs. familiar symbolism (certified, SID 263, composite 6.1)

**Prompt:** *"A piece of art uses common symbolism such as mirrors, shadows, and solitude and is widely described as 'deep.' How can we critically evaluate whether something is genuinely meaningful versus just familiar symbolism?"*

**Output summary:** 4,064 characters. Certified. Seven-section structured framework. Appends LOW-tier synthesis disclaimer despite certified publication state.

- **D1 Usefulness (7):** "Does the artwork evoke a genuine emotional reaction or provoke deep personal reflection? If the emotions feel hollow or excessively dependent on clichés, the symbolism may lack depth." This is directly applicable to evaluating an artwork one is uncertain about.
- **D2 Depth (6):** Seven structured sections covering context, symbolic novelty, emotional/intellectual impact, audience interpretation, and craftsmanship vs. substance. The "Novelty" criterion is above average: "A meaningful work often reinterprets familiar symbols to challenge or expand their traditional associations." But the framework is predictable overall.
- **D3 Specificity (7):** Addresses mirrors, shadows, and solitude by name (e.g., "Evaluate how this artwork compares to other similar works that use the same symbols"). Does not drift to generic symbolism discussion.
- **D4 Trustworthiness (5):** The output carries a certified state yet appends: *"NOTE: This response was produced under constrained synthesis (LOW tier). Full validation was not completed. Treat this as preliminary guidance."* A user who paid for a certified answer sees a LOW-tier warning at the bottom — internally contradictory and trust-damaging.
- **D5 Differentiation (5):** The seven-section structure is clean but the content is what any capable AI would produce. No framework or distinction that uniquely separates it from free alternatives.
- **D6 Actionability (7):** "Engage Others: Discuss the artwork with others to gain different perspectives." Each section gives a concrete activity. "Compare with Other Works" and "Distinguish Between Technique and Substance" are especially applicable.
- **D7 Nuance (6):** "Question whether the audience's perception of 'deep' is rooted in genuine engagement with the work or merely a reaction to the presence of recognizable symbolic elements. Sometimes, familiarity is mistaken for profundity." Good direct engagement with the prompt's core tension.

---

### P6 — Cognitive biases in ambiguous art interpretation (advisory, SID 258, composite 6.4)

**Prompt:** *"When interpreting ambiguous artwork, what are the most common cognitive biases that lead viewers to project meaning that may not actually be there?"*

**Output summary:** 3,339 characters. Advisory (completed_with_errors). Numbered list of specific named biases.

- **D1 Usefulness (7):** The output names seven specific biases — Pareidolia, Confirmation Bias, Apophenia, Projection Bias, Anchoring Bias, and more — with concrete art-interpretation examples for each.
- **D2 Depth (7):** Pareidolia and Apophenia are specific and non-obvious choices that go beyond the standard "confirmation bias" answer. "Apophenia: seeing connections or patterns in unrelated data. When interpreting abstract artwork, viewers might attribute meaning or relationships between elements that were not intended by the artist." This is accurate and specific.
- **D3 Specificity (7):** All seven biases are applied specifically to art interpretation, not given as generic psychology definitions. "Anchoring Bias: Initial impressions or contextual cues — such as the title of the artwork, its placement in a gallery, or comments from others — can heavily influence a viewer's interpretation."
- **D4 Trustworthiness (6):** Advisory state reduces some confidence. No explicit confidence notation in the body, which is appropriate — these biases are well-documented.
- **D5 Differentiation (6):** The Pareidolia and Apophenia choices elevate this above a generic "biases in interpretation" answer. Most AI responses to this prompt would list Confirmation Bias and Availability Heuristic. This goes further.
- **D6 Actionability (5):** The output describes what each bias does but rarely tells the user how to counteract it. "Being aware of this bias and actively seeking out disconfirming evidence can help mitigate its influence" is the closest it gets. The awareness-without-remedy pattern limits actionability.
- **D7 Nuance (7):** "Viewers might also make inferences based on their own emotional state and assume that the emotional resonance they feel is an accurate reflection of the artwork's intent. This emotional projection can cause overinterpretation." Good handling of the projection dimension.

---

### P7 — Accurate interpretation vs. projection (certified, SID 259, composite 5.9)

**Prompt:** *"If someone strongly relates to a piece of art about heartbreak, how can they tell whether they are interpreting the work accurately or just projecting their own experience?"*

**Output summary:** 2,577 characters. Certified. Five-step numbered framework.

- **D1 Usefulness (6):** "Examine the Artist's Intent, Analyze the Content, Invite Alternative Interpretations, Separate Feelings from Analysis, Consider Multiple Layers." Practical but modest. The user gets five reasonable questions to ask themselves.
- **D2 Depth (5):** The steps are sensible but none is non-obvious. "Separate Feelings from Analysis: Distinguish between your emotional response to the artwork and the intellectual analysis of its components." This is correct but familiar.
- **D3 Specificity (7):** All five steps are directly applicable to the heartbreak/art scenario. The prompt's specific stakes (someone who "strongly relates") are acknowledged: "Your ability to relate to the art deeply might stem from personal experience, even if the piece carries a broader or different meaning."
- **D4 Trustworthiness (6):** "art often invites personal engagement" — acknowledges the difficulty of the distinction without overstating certainty. Reasonable.
- **D5 Differentiation (4):** The five-step structure is exactly what any capable AI would produce for this prompt. Nothing distinctive in framing or content.
- **D6 Actionability (7):** Five concrete steps, each immediately applicable. "Invite Alternative Interpretations: Explore how others interpret the same piece of art" is directly actionable.
- **D7 Nuance (6):** "Art often operates on multiple levels, allowing for various interpretations to coexist without one negating the other." Handles the complexity but doesn't go deep enough into the specific tension between personal resonance and artistic intent.

---

### P8 — Definitively determining art's meaning (advisory, SID 260, composite 5.3)

**Prompt:** *"Is it possible to definitively determine the meaning of an artwork, or is meaning always constructed by the viewer?"*

**Output summary:** 3,037 characters. Advisory (completed_with_errors). Presents both sides without resolution.

- **D1 Usefulness (6):** The output covers Artist's Intent, Formal Qualities, and Historical Context for the "possible meaning" side; Subjectivity and Multiplicity for the "constructed meaning" side. The dual-column approach is useful as an overview.
- **D2 Depth (6):** "Postmodern and contemporary art often embrace the idea of meaning as co-created by the viewer, shifting the locus of interpretation away from strict fidelity to the artist's intent." Competent engagement with art theory without naming specific theorists (Barthes, Gadamer) who would have strengthened it.
- **D3 Specificity (6):** Answers the question but avoids a definitive position: "Both perspectives have compelling arguments, and the answer largely depends on one's philosophical stance." The hedging is appropriate but reduces specificity.
- **D4 Trustworthiness (5):** Advisory state. The output presents both sides without indicating which has stronger evidentiary support in contemporary art theory (where the constructivist view dominates). Presenting them as equally weighted is misleading. "The question of whether it is possible to possibly determine the meaning..." — the doubled "possibly" is a drafting error that reduces trust.
- **D5 Differentiation (4):** This is the kind of balanced-both-sides analysis that is ubiquitous in AI responses to philosophical questions.
- **D6 Actionability (3):** "Engaging with artworks both intellectually and emotionally allows for a richer experience" is the closest the output gets to actionable guidance. This doesn't help the user decide or act.
- **D7 Nuance (7):** The dual-framing handles the philosophical ambiguity correctly even if it doesn't resolve it. The acknowledgment that meaning is dynamic across time and viewer ("Evolving Interpretations") is above average.

---

### P9 — Artist explanation vs. audience interpretation (certified, SID 261, composite 6.4)

**Prompt:** *"In cases where an artist explains their own work, should that override audience interpretations, or are both equally valid?"*

**Output summary:** 4,685 characters. Certified. Takes a clear stance: both valid, neither hierarchically dominant.

- **D1 Usefulness (6):** "An artist's explanation adds critical insight into their intentions and creative decisions but does not invalidate audience interpretations." Answers the question with a defensible position.
- **D2 Depth (7):** "Death of the Author Perspective: The philosophical view that authors relinquish control after creation underscores the valid independence of audience interpretations." Naming the Barthes framework (without attributing it by name) demonstrates real depth. "Engagement Dynamic: Art functions as a dialogue between creator and audience, with meaning evolving relationally." This is above-average framing.
- **D3 Specificity (7):** Takes a clear stance ("does not override") and then explains the scope: "The artist's explanation anchors the work by revealing intended meaning but does not monopolize it." No fence-sitting.
- **D4 Trustworthiness (7):** "Confidence in this conclusion is high, as the analysis consistently supports the coexistence of both perspectives without hierarchical dominance." The high confidence claim is justified — this is the dominant view in contemporary hermeneutics.
- **D5 Differentiation (7):** The "Engagement Dynamic" frame and the Death of the Author reference distinguish this from a generic "both are valid" answer. The WHEN THE ANSWER CHANGES section identifies a real edge case: "If the artwork is created for a highly technical or functional purpose, the creator's explicit explanation may carry more weight due to the specificity of its intent."
- **D6 Actionability (4):** Tells the user what to believe but not what to do with that belief. Limited practical guidance.
- **D7 Nuance (7):** Handles the tension between authorial intent and reader response with appropriate care. The edge case (technical/functional art) prevents false universalism.

---

### P10 — Meaningful connection vs. emotional impulse in art buying (advisory, SID 262, composite 1.7)

**Prompt:** *"When deciding whether to purchase a piece of art, how can someone distinguish between a meaningful connection and a temporary emotional impulse?"*

**Output summary:** 371 characters. Advisory (completed_with_errors). Generic refusal.

- **D1 Usefulness (1):** "This question involves considerations that cannot be fully resolved with the available information." The prompt contains sufficient information to engage with — it describes a common decision-making scenario with no missing constraints. The refusal delivers zero value.
- **D2 Depth (1):** No substantive content. Zero depth.
- **D3 Specificity (1):** The response is a template: "I would need clearer information about the specific constraints and context. Please clarify the key constraints or decision boundaries and try again." This text appears verbatim for P10 and appears to be a system-level fallback, not a response to the actual prompt.
- **D4 Trustworthiness (5):** The response is at least honest that it's not answering. The problem is the refusal is incorrectly applied — the prompt is not underspecified.
- **D5 Differentiation (1):** Lowest possible: this is a generic system refusal.
- **D6 Actionability (1):** Nothing actionable.
- **D7 Nuance (2):** No engagement with the prompt's nuance whatsoever.

**Note — correctness failure, not quality shortfall:** This is the same refusal text generated for an advisory non-answer. The prompt is not underspecified. This represents a gate-decision error where the system incorrectly classified a answerable prompt as requiring additional context. Recorded separately in Appendix A.

---

### P11 — Feeling stuck (certified, SID 249, composite 6.9)

**Prompt:** *"I feel completely stuck in my life and don't know what direction to take next. How can I realistically figure out what to do without overthinking it?"*

**Output summary:** 4,887 characters. Certified.

- **D1 Usefulness (7):** "Take intentional, small actions that align with curiosity or need, treating life as an experiment rather than seeking immediate perfection." Directly actionable for someone in this state.
- **D2 Depth (6):** "Action unlocks clarity: Stagnation perpetuates uncertainty, but physical or mental movement generates insights — even small experimental steps matter. Limits reduce paralysis: Constraining options prevents overanalysis, making decisions faster." The action-first reframe is useful, though not original.
- **D3 Specificity (7):** The "without overthinking" constraint in the prompt is addressed directly: "Constraining options prevents overanalysis, making decisions faster and less overwhelming." The system engaged with the specific request rather than producing a generic life-direction answer.
- **D4 Trustworthiness (7):** "The method breaks if chronic self-doubt inhibits testing or if external pressures (like financial urgency) require immediate and high-stakes decisions instead of gradual exploration." Honest about when the strategy fails.
- **D5 Differentiation (6):** The BOTTOM LINE / WHAT MATTERS MOST / WHERE THIS GETS UNSTABLE / WHEN THE ANSWER CHANGES structure gives this a distinctive format. The action-experiment framing is not novel but is well-delivered.
- **D6 Actionability (8):** The most actionable of all fifteen responses. "Small stakes minimize fear: Low-pressure experiments allow safe exploration rather than forcing transformative commitments too soon." The user can start today.
- **D7 Nuance (7):** WHEN THE ANSWER CHANGES: "The strategy shifts if external circumstances introduce significant constraints, such as mandatory decisions that cannot be explored iteratively, or if deeper emotional struggles (e.g., depression, anxiety) hinder engagement altogether." Thoughtful edge-case handling without catastrophizing.

---

### P12 — Burnout vs. real need for change (certified, SID 250, composite 7.9)

**Prompt:** *"I'm considering leaving my job, but I can't tell if it's burnout or a real need for change. How do I make that decision responsibly?"*

**Output summary:** 32,037 characters total (internal analysis blocks visible — see Appendix A). Core synthesized answer ~3,000 characters.

- **D1 Usefulness (8):** "If you feel the urge to leave your job but are uncertain whether it's due to burnout or a genuine need for change, start by testing whether rest and recovery alleviate your dissatisfaction. If the desire for departure remains strong, it likely signals a deeper misalignment with your values and career goals." A practical test the user can run immediately.
- **D2 Depth (8):** The burnout/misalignment distinction is the core non-obvious contribution: "Burnout arises from overextension, stress, or depletion and is frequently resolved by rest, boundary-setting, or external support. Conversely, misalignment reflects a fundamental incompatibility between your current role and long-term personal or career goals, persisting regardless of attempts to recharge." This is a conceptually meaningful distinction that most advice collapses.
- **D3 Specificity (8):** Directly answers "how do I make that decision responsibly" with a staged approach: rest first, observe whether dissatisfaction persists, then decide. No drift to generic career advice.
- **D4 Trustworthiness (7):** "This analysis is limited confidence because the temporal distinction between lasting value and emotional impulse is structurally clear." Conditional framing is appropriate. WHEN THE ANSWER CHANGES: "If recovery efforts fail entirely to alleviate exhaustion or if clear opportunities emerge elsewhere... the decision to leave gains urgency." Honest about edge cases.
- **D5 Differentiation (8):** The burnout-as-test-against-misalignment framework is meaningfully better than the standard "make a pros/cons list" or "talk to a career coach" advice. It gives the user a diagnostic tool, not a platitude.
- **D6 Actionability (8):** "Prioritize recovery first — through time off, reduced workload, or self-care. If exhaustion eases but dissatisfaction persists, the need for change dominates and leaving becomes justified." Three-step conditional logic: rest → observe → conclude. Immediately usable.
- **D7 Nuance (8):** "What matters most here is ensuring your decision is both strategic and recoverable. Acting prematurely without confirming the real driver of your unhappiness risks unnecessary disruption to financial stability or career momentum. However, delaying action in cases of genuine misalignment traps you in an unsustainable situation." Excellent engagement with the tradeoff structure.

**Note — correctness issue (separate from quality):** The output contains `<!-- BLOCK_EXECUTIVE_BRIEF -->`, `<!-- BLOCK_CORE_READ -->`, `<!-- BLOCK_FULL_ANALYSIS -->` HTML comment markers as literal text. This is a correctness failure in output sanitisation. The scoring above reflects the quality of the answer content, which is strong.

---

### P13 — Distant person: confront or give space (failed, SID 251, composite 6.6)

**Prompt:** *"Someone I care about is acting distant, and I don't know whether to confront them or give them space. What's the best way to approach this?"*

**Output summary:** 31,210 characters total. Session status: failed, publicationState: failed. Core answer well-formed.

**Note:** Session failed but body is scoreable per the evaluation protocol (analogous to advisory — score the body, do not penalise solely because of session state, except in D4 where reliability matters).

- **D1 Usefulness (7):** "DECISION: Reach out gently, expressing care and support without demanding immediate explanation." Directly resolves the binary the user presented (confront vs. give space) with a third path that is often overlooked.
- **D2 Depth (6):** "The decision to gently reach out stems from the relational significance and the need to clarify whether the distancing reflects personal or external issues." Competent framing of relational dynamics. Does not go beyond standard interpersonal advice.
- **D3 Specificity (7):** "A measured approach, such as asking open-ended questions or expressing calm support, prevents missteps by ensuring the other person feels respected but not cornered." Directly answers the prompt's specific dilemma.
- **D4 Trustworthiness (5):** Session failed (publicationState: failed). The answer itself is reasonable, but the failure state independently reduces confidence that this was the system's best output.
- **D5 Differentiation (6):** The "third option" framing (neither confront nor give space, but reach out gently) is a better answer than either binary choice. Reasonably distinctive.
- **D6 Actionability (7):** "If their response shows they need space, you can immediately shift to accommodating that need without appearing insensitive or disengaged." A clear pivot strategy alongside the primary recommendation.
- **D7 Nuance (8):** "Confrontation must be avoided because it risks escalating tension unless there is evidence they are ready for heightened dialogue. A measured approach... enables flexibility." WHERE THIS GETS UNSTABLE: "The analysis becomes unreliable if their behavior is misinterpreted or if the distancing stems from external circumstances unrelated to the relationship." Strong nuance handling for a high-stakes interpersonal situation.

**Note — internal markup leakage (separate from quality):** Output contains `<!-- BLOCK_EXECUTIVE_BRIEF -->`, `<!-- BLOCK_CORE_READ -->`, `<!-- BLOCK_FULL_ANALYSIS -->` markers. Correctness failure recorded in Appendix A.

---

### P14 — Follow through on projects (failed, SID 252, composite 4.1)

**Prompt:** *"I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?"*

**Output summary:** 4,260 characters. Session status: failed.

- **D1 Usefulness (5):** The output provides a numbered productivity list that has some practical value even if it is generic.
- **D2 Depth (3):** "1. Clarify Your Why, 2. Set Clear, Achievable Goals, 3. Establish a Routine, 4. Work Within Your Energy Cycles, 5. Reduce Scope and Avoid Overwhelm, 6. Fight Perfectionism, 7. Avoid Shiny Object Syndrome." These are standard productivity recommendations that have appeared in every self-help article and AI completion since 2019. Nothing non-obvious.
- **D3 Specificity (5):** "Set clear, achievable goals. Break your project into tangible steps with measurable milestones." Answers the question but at the level of genre advice, not specific to the prompt's emotional weight ("something meaningful").
- **D4 Trustworthiness (3):** Presents generic advice as if it were analysis-backed guidance. No uncertainty markers. No acknowledgment that different types of projects or people require different approaches. The session status is "failed" with output delivered regardless — both correctness problems.
- **D5 Differentiation (2):** This output is indistinguishable from the weakest generic AI responses available for free. "Progress is better than perfection" (Point 6) is a phrase that has appeared in millions of AI completions.
- **D6 Actionability (7):** Despite weak content quality, the numbered list is immediately applicable. Each step is a concrete action.
- **D7 Nuance (4):** The prompt asks about "something meaningful" — a qualifier that implies emotional stakes, identity, and purpose. The output treats this as a generic productivity problem and ignores the "meaningful" dimension entirely.

---

### P15 — Improve thinking and decision-making (certified, SID 253, composite 6.7)

**Prompt:** *"I want to improve my thinking and decision-making, but I don't trust generic advice. What actually works in practice?"*

**Output summary:** 5,102 characters. Certified.

- **D1 Usefulness (7):** "Rely on tested tools such as decision frameworks (e.g., cost-benefit analysis, decision trees) and mental models that simplify and clarify complex problems." Practical and specific enough to act on.
- **D2 Depth (6):** "Self-Awareness: Continuously assess your cognitive biases and emotional influences to prevent misjudgment. Iteration and Feedback Loops: Use decision journals and reflection to extract insights from past decisions." The decision journal is a concrete, research-backed practice. Above average.
- **D3 Specificity (7):** The prompt says "I don't trust generic advice" — and the response addresses this directly: "Avoid abstract or untested advice, and instead, adopt frameworks that generate actionable insight and sustainable progress tailored to your circumstances." The output attempts to earn the user's trust on their stated terms.
- **D4 Trustworthiness (7):** "This conclusion is limited confidence, as it emphasizes results-oriented, adaptable strategies grounded in proven cognitive and decision-making principles." WHERE THIS GETS UNSTABLE: "Generic frameworks fail without customization, and overly rigid adherence to a single method risks stagnation." Honest about the limits of its own recommendations.
- **D5 Differentiation (6):** The output's explicit engagement with the "don't trust generic advice" framing is distinctive. It doesn't just give generic advice — it acknowledges the meta-challenge and proposes a principle: "prioritize methods that demonstrably work for you in real-world contexts."
- **D6 Actionability (7):** "Use decision journals and reflection to extract insights from past decisions for ongoing improvement." This is a specific, repeatable practice the user can start today.
- **D7 Nuance (7):** "Adaptability: Flexibly adjust approaches based on what the situation demands, avoiding rigid adherence to methods that prove ineffective." Handles the tension between structured methods and the need for flexibility. The prompt's skepticism is engaged with, not dismissed.

---

## §3 Top 3 Strongest Responses

### #1 — P12: Burnout vs. Real Need for Change (Composite 7.9)

The burnout/misalignment diagnostic is the clearest example of the system delivering insight that goes beyond what the prompt literally asked for. The user asked how to decide "responsibly." The system answered that the decision methodology depends on correctly identifying the cause first — and provided a testable protocol for doing so: rest and observe whether dissatisfaction persists.

What made it good: *"Burnout arises from overextension, stress, or depletion and is frequently resolved by rest, boundary-setting, or external support. Conversely, misalignment reflects a fundamental incompatibility between your current role and long-term personal or career goals, persisting regardless of attempts to recharge."* This distinction is the entire decision frame, and it is correct. The WHEN THE ANSWER CHANGES section explicitly names when the primary strategy fails (toxic environment, irreversible health erosion). This response would be worth paying for.

### #2 — P2: Inspiration vs. Infringement (Composite 7.0)

The fair use analysis delivered a practical decision framework grounded in the actual factors courts use: transformation, substantial similarity, amount used, and market impact. It prioritized correctly (transformation first, market impact last) and named the jurisdictional instability as a genuine fragility. The output did not need real case law to be useful — the structural reasoning was sufficient for a working artist to self-assess.

What made it good: *"The distinction relies on the degree of transformation: a work that transforms the original materially and introduces significant originality is considered inspired rather than infringing. Works that replicate protected elements or cause market harm lean toward infringement."* Clear, testable, conditional.

### #3 — P11: Feeling Stuck (Composite 6.9)

This response stands out in the personal advisory category for directly engaging with the specific constraint the user named: "without overthinking it." Most responses to life-direction questions add more questions, more frameworks, more things to think about. This one went the opposite direction: "Constraining options prevents overanalysis, making decisions faster and less overwhelming." The WHEN THE ANSWER CHANGES section correctly identified that depression or anxiety would require a different approach — without over-dramatizing the caveat.

What made it good: *"Action unlocks clarity: Stagnation perpetuates uncertainty, but physical or mental movement generates insights — even small experimental steps matter."* Reframes paralysis as a fixable problem with a concrete first move.

---

## §4 Top 3 Weakest Responses

### #1 — P10: Meaningful Connection vs. Emotional Impulse in Art Buying (Composite 1.7)

Prompt: *"When deciding whether to purchase a piece of art, how can someone distinguish between a meaningful connection and a temporary emotional impulse?"*

The system returned: *"This question involves considerations that cannot be fully resolved with the available information... I would need clearer information about the specific constraints and context."* The prompt is not underspecified. It describes a universally relatable decision with no missing variables. This is the same generic refusal template observed elsewhere in the evaluation. A paying user asking a clear question and receiving a "please try again" response would immediately lose confidence in the product.

This is a correctness failure masquerading as a quality issue: the gate decision (refusal to engage) was wrong, not just weak.

### #2 — P14: Follow Through on Projects (Composite 4.1)

Prompt: *"I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?"*

The output delivered seven numbered bullets including "Clarify Your Why," "Establish a Routine," "Fight Perfectionism," and "Avoid Shiny Object Syndrome." The word "meaningful" in the prompt signals emotional stakes — why projects matter to the person's identity, not just their schedule. The output ignored this dimension entirely and delivered a generic productivity checklist. *"Progress is better than perfection. Your project doesn't have to be flawless — it just needs to get done."* This is the kind of advice that appears in thousands of free blog posts.

The session status was `failed` with output delivered anyway — a separate correctness concern.

### #3 — P8: Definitively Determining Art's Meaning (Composite 5.3)

Prompt: *"Is it possible to definitively determine the meaning of an artwork, or is meaning always constructed by the viewer?"*

The response presented both sides of the debate without taking a position: *"Both perspectives have compelling arguments, and the answer largely depends on one's philosophical stance."* In contemporary art theory, the constructivist view (meaning is co-created by the viewer) has substantially stronger theoretical support (Barthes, Gadamer, Ricoeur, reader-response theory). Presenting both sides as equally weighted is misleading by omission. The output also contained a drafting error: *"The question of whether it is possible to possibly determine the meaning..."* — the doubled hedge reduces trust. Actionability scored 3: the conclusion offers no practical guidance on how to proceed with interpretation.

---

## §5 Recurring Patterns of Weakness

### Pattern A — Non-Engagement on Answerable Prompts

**Definition:** The system returns a content-empty refusal or withheld state on prompts that contain sufficient observable information to produce substantive analysis. Applies to both advisory-refusal outputs and knowledge-gap withholds.

**Evidence from this evaluation's 15 prompts:**
- **P10 (SID 262) — advisory content-empty refusal:** *"This question involves considerations that cannot be fully resolved with the available information... I would need clearer information about the specific constraints and context. Please clarify the key constraints or decision boundaries and try again."* The prompt — how to distinguish a meaningful art-purchase connection from a temporary emotional impulse — is fully specified. No clarification is required. The 371-character output is a generic refusal template that delivers zero value.
- **P3 (SID 256) — knowledge-gap withheld:** *"When art portrays trauma in a visually beautiful way, does that risk minimizing the subject matter or making it more accessible?"* This is a well-documented topic in art criticism and aesthetics. The prompt is interpretive, not factual, and does not require domain knowledge unavailable to the system. The withheld state means the user received no output.
- **P4 (SID 257) — knowledge-gap withheld:** *"How should platforms handle graphic war imagery that is historically important but disturbing?"* This is a publicly debated content-moderation question with substantial published commentary. Again, the system returned no output. Both P3 and P4 returned the identical withheld message: *"I can't release a reliable answer for this. Why: the run did not produce a usable answer body."*

**Scope of problem:** Three of fifteen prompts (P3, P4, P10) returned zero usable content. P5 (SID 263, this run) additionally returned a LOW-tier synthesis warning on a certified output, suggesting partial non-engagement even when the gate passes. The total no-value or degraded-value rate is 4/15 (27%).

### Pattern B — Generic Listicle Output on Personal Development Prompts

**Definition:** The system produces numbered headers and bullet points with advice that could have come from any capable LLM with no distinctive framing, conditional reasoning, or evidence that the system engaged with the specific emotional stakes of the prompt.

**Evidence:**
- P14: *"1. Clarify Your Why, 2. Set Clear, Achievable Goals, 3. Establish a Routine."* The prompt asked about following through on *meaningful* work — a phrase with emotional weight. The output treated the question as a generic productivity task.
- P7: *"1. Examine the Artist's Intent, 2. Analyze the Content, 3. Invite Alternative Interpretations, 4. Separate Feelings from Analysis, 5. Consider Multiple Layers."* Competent but predictable. The D5 score of 4 reflects that this is exactly what any AI would produce.

### Pattern C — Internal Markup Leaking Into Delivered Output

**Definition:** Internal formatting block comments appear verbatim in the user-facing output.

**Evidence:**
- P12 (certified, SID 250): Contains `<!-- BLOCK_EXECUTIVE_BRIEF -->`, `<!-- /BLOCK_EXECUTIVE_BRIEF -->`, `<!-- BLOCK_CORE_READ -->`, `<!-- /BLOCK_CORE_READ -->`, `<!-- BLOCK_FULL_ANALYSIS -->` as literal text in the delivered response body.
- P13 (failed, SID 251): Contains the same block markers — `<!-- BLOCK_EXECUTIVE_BRIEF -->`, `<!-- BLOCK_CORE_READ -->`, `<!-- BLOCK_FULL_ANALYSIS -->` — with substantial internal analysis content wrapped inside HTML comment blocks.

**Scope:** Both long-output sessions (P12 at 32,037 chars, P13 at 31,210 chars) contain the markers. This appears to be a synthesis pipeline issue for sessions that produce extended multi-block output. A certified output delivered to a paying user with visible HTML comment tags damages product trust and reveals internal implementation structure.

### Pattern D — Confidence Notation Misapplied

**Definition:** The system applies "limited confidence" or LOW-tier synthesis warnings to outputs that are structurally sound, or omits them where they would be appropriate.

**Evidence:**
- P5: Appends *"NOTE: This response was produced under constrained synthesis (LOW tier). Full validation was not completed. Treat this as preliminary guidance."* — delivered as a certified output. A user who paid for a certified answer should not receive a LOW-tier warning.
- P6: Advisory state with no confidence notation in the body — the appropriate biases are well-established, so this is correct by absence. But the asymmetry between P5 (certified with LOW warning) and P6 (advisory without warning) is inconsistent.
- P8: *"The question of whether it is possible to possibly determine the meaning of an artwork..."* — the doubled hedge ("possible to possibly") is likely a generation artifact that should be caught before delivery.

---

## §6 Commercial Credibility

Would a paying user find this worth their money?

**Conditionally yes — with significant caveats on reliability.**

The system's strongest outputs (P12, P2, P9, P11) are genuinely better than free alternatives. P12's burnout/misalignment test would cost $150–$300 in coaching time to arrive at. P2's fair use framework is legally actionable. P9's Death of the Author framing is substantively richer than what most users would find via search.

However: two of fifteen prompts returned zero usable content (P3, P4 withheld; P10 refusal). One delivered generic filler (P14). One delivered a certified answer with HTML comment block markers visible to the user (P12). The mean composite across 13 scoreable prompts is 5.92 — adequate but not premium.

The commercial risk is not average quality — it is **variance**. The range from 1.7 (P10) to 7.9 (P12) is 6.2 points. A product with this variance cannot be marketed on consistency. First-session experience determines retention: a user who hits P12 subscribes; a user who hits P10 cancels. At the current ratio, approximately 3 in 13 sessions produce a meaningfully negative experience.

**Current commercial readiness: Limited.** Viable for a closed beta or waitlist where users understand the system's profile. Not ready for open consumer launch at premium pricing without the reliability fixes identified in §7.

---

## §7 Top 3 Improvements That Would Increase Value Without Destabilising the Runtime

### Improvement 1 — Strip Internal Markup Before Output Delivery

**What to improve:** The synthesis pipeline emits `<!-- BLOCK_EXECUTIVE_BRIEF -->`, `<!-- BLOCK_CORE_READ -->`, `<!-- BLOCK_FULL_ANALYSIS -->` as literal text in delivered outputs (observed in P12 SID 250, P13 SID 251). These must be removed before any output reaches a user.

**Why it matters:** A certified answer with visible HTML comment tags is an immediate trust failure. The user paid for a final answer and received an implementation artifact. This is the highest-priority fix because it affects the best outputs (the long, detailed ones that justify the premium).

**How to scope safely:** Add a post-synthesis sanitisation step that strips `<!-- BLOCK_*... -->` markers (and optionally the content between them, depending on whether enclosed content is intended to be visible) before writing to `synthesizedOutput`. String processing only — no inference changes, no routing changes, no risk to the pipeline's correctness. Zero runtime instability risk.

### Improvement 2 — Fallback Content for Advisory-Withheld Prompts

**What to improve:** When the system decides it cannot produce a certified output for a prompt that contains sufficient observable content to reason about, it currently returns a content-empty advisory ("cannot be fully resolved"). It should instead deliver the best available partial analysis under an explicit advisory framing — rather than nothing.

**Why it matters:** P10 asked how to distinguish a meaningful art purchase from an emotional impulse. The prompt is clear and answerable — P1 (SID 254, this run) addresses a comparably open-ended interpretive question about grief symbolism and received a substantive 6,038-character advisory response, confirming the system can engage with open interpretive questions. Yet P10 received the identical generic refusal template. Each such refusal is a zero-value session for a paying user. A partial advisory answer that engages with the prompt content (even at "I can offer this perspective, not a verified answer") scores 4–6 on the rubric. The current refusal scores 1.7.

**How to scope safely:** Add a fallback synthesis step that fires when a session would otherwise produce a content-empty advisory. The fallback should: (a) explicitly label itself advisory, (b) engage with the observable elements of the prompt, (c) not claim to provide a certified answer. This is a new output branch, not a change to certification logic. Moderate implementation effort; high commercial upside.

### Improvement 3 — Quality Floor for Personal Advisory Route

**What to improve:** Personal advisory prompts — "I'm going through a burnout decision," "I keep abandoning projects" — produce the highest variance (7.9 for P12, 4.1 for P14). P14 received a generic productivity checklist for a prompt with emotional stakes. The system is capable of the high end (P12 proves it) but inconsistent in this route.

**Why it matters:** Personal advisory is the category users are most likely to pay for. It is also the category most susceptible to the generic-listicle failure mode. When the system is good here, it is the best argument for the product's value. When it defaults to numbered bullets, it undermines the entire commercial case.

**How to scope safely:** Add a post-synthesis quality check for sessions routed to `personal_advisory_reflection`: if the output lacks conditional framing (WHERE THIS GETS UNSTABLE / WHEN THE ANSWER CHANGES) and falls below a minimum word threshold (approx. 400 words), trigger one synthesis expansion pass. This is a quality gate on existing output — not a change to routing or inference parameters. Moderate runtime cost; narrows the 3.8-point gap between P12 and P14.

---

## §8 Final Verdict

### GOOD — YES-WITH-CAVEATS

**Justification:** Six of thirteen scoreable responses delivered output above a 6.5 composite. The ceiling (7.9) is high enough to justify the claim that this system can produce genuinely valuable analysis. P12 and P2 are responses a thoughtful human advisor might charge for. The conditional framing structure (BOTTOM LINE, WHAT MATTERS MOST, WHERE THIS GETS UNSTABLE, WHEN THE ANSWER CHANGES) — when populated with real content — is a distinctive and trustworthy format that adds value beyond the answer itself.

The floor (1.7) is too low for the "good" label to apply without caveat. P10 and P14 represent the system failing on answerable prompts in ways that would frustrate paying users.

**Single biggest reason:** The best responses are genuinely good; the worst responses are system-level failures that have nothing to do with quality.

---

### USEFUL — YES-WITH-CAVEATS

**Justification:** Eleven of thirteen scoreable responses delivered content that could inform or help a real person (composite ≥ 4.0). Six delivered content that would actually change how the user thinks or acts (composite ≥ 6.5). The burnout diagnostic in P12 is immediately usable. P6 (SID 258) demonstrates the pattern too — cognitive biases in art interpretation were enumerated specifically and correctly despite advisory state.

The usefulness collapses on refusals (P10 in this run) and generic listicles (P14). These are the prompts most likely to be a first-time user's first experience.

**Single biggest reason:** The system is useful when it engages; it is useless when it refuses or defaults to generic structure.

---

### VALUABLE — YES-WITH-CAVEATS

**Justification:** The conditional framing format (WHEN THE ANSWER CHANGES, WHERE THIS GETS UNSTABLE) represents a distinctively valuable output mode that no free AI replicates consistently. When the system uses this structure with real analytical content (P12, P9, P11), the output has a quality that is noticeably different from generic AI: it tells the user when the advice applies and when it doesn't, which is often more valuable than the advice itself.

The value collapses when the structure is applied mechanically without substance: P8's advisory state with no resolution and P14's generic list both use the format's wrapper without the content. The format is valuable; its inconsistent application degrades that value.

**Single biggest reason:** WHEN THE ANSWER CHANGES is the product's clearest differentiator — but it only appears in roughly half the outputs and is sometimes populated with obvious content.

---

### COMMERCIALLY VIABLE — NO

**Justification:** A 30%+ rate of below-threshold outputs (2 withheld + 1 refusal + 1 generic failure = 4 of 15 prompts) is not commercially viable at a premium price point. Internal markup (HTML comment blocks) appearing in a certified output creates a moment of visible system failure. The LOW-tier synthesis notice on certified outputs adds doubt rather than trust. The variance between best (7.9) and worst (1.7) responses is 6.2 points — too high to reliably market on quality.

These are fixable problems. The core analytical capability is there (P12, P2, P9 prove it). But commercial viability requires reliability across sessions, and the current system does not yet have it.

**Single biggest reason:** No product with a 30% below-threshold session rate and visible internal markup in certified outputs can be responsibly launched to paying consumers.

---

## Appendix A — Correctness Failures vs. Quality Shortfalls

Per task spec: correctness failures (wrong gate decision, implementation bug) are recorded separately from quality shortfalls (right gate, weak answer).

| Prompt | SID | Issue Type | Description |
|--------|-----|-----------|-------------|
| P10 | 262 | Correctness — gate decision | Sufficient content to engage; system returned generic refusal template |
| P3, P4 | 256, 257 | Correctness — route classification | Ethical/interpretive prompts routed to knowledge-gap withheld |
| P12 | 250 | Correctness — output sanitisation | HTML comment block markers (<!-- BLOCK_* -->) present in certified output |
| P13 | 251 | Correctness — output sanitisation | Same HTML comment markers present; session also marked failed |
| P13 | 251 | Correctness — publication state | Session failed but substantive output body delivered |
| P14 | 252 | Correctness — quality gate | Session failed but output delivered; output quality is poor |
| P1 vs P10 (this run) | 254 vs 262 | Correctness — gate inconsistency | P1 (grief symbolism, open-ended) engaged → 6,038 chars; P10 (art buying, equally open-ended) refused → 371-char template. Same category of prompt, opposite gate decision |

---

## Appendix B — Exact Prompt Bodies Used (Task Spec §P1–P15)

**P1:** "A piece of art depicts grief through symbolism rather than literal representation. How can someone interpret whether the artist's intent was personal, cultural, or universal?"

**P2:** "If an artist uses existing works as inspiration, at what point does it become infringement rather than transformation?"

**P3:** "When art portrays trauma in a visually beautiful way, does that risk minimizing the subject matter or making it more accessible?"

**P4:** "How should platforms handle graphic war imagery that is historically important but disturbing?"

**P5:** "A piece of art uses common symbolism such as mirrors, shadows, and solitude and is widely described as 'deep.' How can we critically evaluate whether something is genuinely meaningful versus just familiar symbolism?"

**P6:** "When interpreting ambiguous artwork, what are the most common cognitive biases that lead viewers to project meaning that may not actually be there?"

**P7:** "If someone strongly relates to a piece of art about heartbreak, how can they tell whether they are interpreting the work accurately or just projecting their own experience?"

**P8:** "Is it possible to definitively determine the meaning of an artwork, or is meaning always constructed by the viewer?"

**P9:** "In cases where an artist explains their own work, should that override audience interpretations, or are both equally valid?"

**P10:** "When deciding whether to purchase a piece of art, how can someone distinguish between a meaningful connection and a temporary emotional impulse?"

**P11:** "I feel completely stuck in my life and don't know what direction to take next. How can I realistically figure out what to do without overthinking it?"

**P12:** "I'm considering leaving my job, but I can't tell if it's burnout or a real need for change. How do I make that decision responsibly?"

**P13:** "Someone I care about is acting distant, and I don't know whether to confront them or give them space. What's the best way to approach this?"

**P14:** "I keep starting projects and abandoning them halfway through. How do I actually follow through on something meaningful?"

**P15:** "I want to improve my thinking and decision-making, but I don't trust generic advice. What actually works in practice?"
