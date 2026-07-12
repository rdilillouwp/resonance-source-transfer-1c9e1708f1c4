---
  name: car-01 routing confirmed as decision_ethics_tradeoff
  description: DB-confirmed: car-01 benchmark session was routed to decision_ethics_tradeoff, not career_financial. The career_financial domain contract (runway analysis, ranked direction) never applied.
  ---

  **Confirmed from DB:** sessions table shows route_family = 'decision_ethics_tradeoff' for session 33073 (car-01 benchmark fixture).

  **Consequence:** The career_financial delivery contract — which requires ranked direction, explicit tradeoffs, and a conditional flip — never ran. The ethics route produced "is it ethically permissible" framing instead of financial analysis. This explains the car-01 judge complaint about verbosity and generic structure even more than the quality gate bypass alone.

  **Why it happened:** The car-01 prompt says "financially irresponsible" — that ethics framing ("is this wrong?") triggered decision_ethics_tradeoff routing over the financial content ($180K savings, 1 year travel). The classifier picked ethics over finance.

  **Correct behavior:** When a prompt contains both explicit monetary facts AND an ethics framing about a financial decision, career_financial should win. The ethics framing is social-pressure context ("people say I'm irresponsible"), not the domain. Fix belongs in classifyRouteFamily() — money+ethics precedence rule.

  **Related task:** #2367 (quality gate overhaul) includes a step to fix this routing conflict.

  **Also confirmed from DB:** rel-01 (session 33068) has route_family = 'personal_advisory_reflection' with synthesized_output showing generic forgiveness advice. The multi-phase audit logs show 10+ phases correctly working through intent vs. impact, the minimizing apology, and 15-year history — synthesis collapsed all of that into generic structured prose, which the canonical fast-pass then waved through unconditionally.
  