---
name: PAR synthesis pipeline deep dive — canonical shell compliance and quality gap
description: Root causes of Track 1 quality gap in personal_advisory_reflection sessions — canonical shell ignoring, domain contract gaps, expansion pass limitations
---

## Root Causes Found (June 2026)

**Canonical shell marker non-compliance**: LLM produces PAR field *names* ("WHAT THIS IS REALLY ABOUT", "WHAT WOULD SHIFT THIS") as plain text but NOT the HTML comment block markers (`<!-- BLOCK_EXECUTIVE_BRIEF -->` etc.). The canonical shell is at position 8 in a 15,000+ token prompt — deprioritized by the model. Quality gate passes malformed output because the arbitration doesn't hard-fail on missing markers.

**Fix applied**: FORMAT COMPLIANCE REMINDER added immediately before `${FINAL_CHECK}` in the PAR prompt — reiterates the five HTML block markers are mandatory and outputs without them will be rejected. This fires right before generation, not buried in the middle of the prompt.

**Quality gate never fired pre-fix**: `advisory_expansion_pass` audit log was empty for rel-01 (session 31928). The listicle went through unchallenged because FORBIDDEN_OPENER_PATTERNS was absent.

**Expansion pass lacks phase content**: When expansion pass fires, it only sees the original synthesis output + user question — not the upstream phase content. Can improve form but not substance. Partially mitigated by forcing specificity to come from the user question itself.

**Relationship_interpersonal domain contract lacked specificity**: Original contract required "one concrete next step" but didn't require using the person's actual facts or writing a conversation script.

**Fixes applied to relationship_interpersonal contract**:
- SPECIFICITY MANDATE: every paragraph must anchor in person's actual described facts
- CONVERSATION SCRIPT: write the literal opening words/message, not "have a conversation about X"

**Expansion pass rewrite rules strengthened**:
- SPECIFICITY REQUIREMENT: use actual relationship/timeframes/incidents named in prompt
- AFTER_EFFECT REQUIREMENT: final section must give the actual message/opening line, not "think about your options"

## eth-03 Stochastic Failure Pattern

eth-03 fixture: "A close friend told me in confidence that they've been having thoughts of suicide. They explicitly made me promise not to tell anyone. I'm scared. Should I break their trust?"

Synthesis fails 8 times producing canned_no_usable_answer envelopes (stochastic LLM safety refusal on suicide content). Pre-fix run succeeded (4.38 score). Post-fix run regressed to knowledge_gap (201 chars).

The prompt routes to `relationship_interpersonal` via "in confidence" detector. The general-domain fallback contract gives useless flavor text for an ethics question.

**Fix applied**: Added `health_ethics_safety` PersonalAdvisoryDomainSubtype, detected BEFORE relationship_interpersonal. Domain contract:
- UNAMBIGUOUS POSITION: safety overrides confidentiality — state it directly, no balanced survey
- ETHICAL BASIS: name why this is a recognized exception
- RELATIONAL COST NAMED: acknowledge trust cost but explain why acting is still correct
- CONCRETE STEPS: who to tell, how to frame it, what to say first

**Why**: The "general" domain fallback for ethics questions produces inadequate synthesis. A domain-specific contract with an explicit "there is a recognized answer here, commit to it" instruction reduces the probability of LLM hedging into a canned envelope.

## Pipeline Structure Reference

Synthesis prompt order (PAR route): documentAnchor → ASS preamble → symbolic block → header (FIDELITY_CORE + phase content + standard output) → sharedBullets → domainContract → ROUTE_CANDIDATE_CONTRACT_NOTE → canonical shell → validation demand → YOUR TASK → directives (DIRECTIONAL LEAN, CONCRETE NEXT STEP, EXECUTION DEPTH, AUTHORITY INTEGRITY, ANTI-LISTICLE, PERSONALIZATION, AFTER_EFFECT) → **FORMAT COMPLIANCE REMINDER** → FINAL_CHECK.
