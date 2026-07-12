import { callModel } from "./providers";
import {
  OPENAI_MINI_MODEL,
  OPENAI_4O_MINI_MODEL,
  OPENAI_4O_MODEL,
} from "./providers/model-defaults";
import type { RouteFamilyId } from "./route-families";
import { SYNTHESIS_ROUTE_FAMILIES } from "@shared/synthesis-failure";

/**
 * Exported so routes.ts can validate LLM results against the canonical enum.
 * Derived from `SYNTHESIS_ROUTE_FAMILIES` (the single source of truth) rather
 * than hand-listing the members, so a family added to / removed from the
 * canonical union can never leave this accepted-output set stale.
 */
export const VALID_FAMILIES = new Set<RouteFamilyId>(SYNTHESIS_ROUTE_FAMILIES);

/**
 * Ordered model fallback candidates for route classification.
 * Mini-first (fast/cheap), then progressively more capable models.
 * Derived from constants in model-defaults.ts to stay consistent with
 * OPENAI_JUDGE_MODEL_PRIORITY. The total 12 s timeout budget is shared
 * across all attempts (not per-attempt).
 */
const CLASSIFIER_MODEL_CANDIDATES: readonly string[] = [
  OPENAI_MINI_MODEL,     // gpt-5-mini — preferred (fast/cheap)
  OPENAI_4O_MINI_MODEL,  // gpt-4o-mini — first fallback
  OPENAI_4O_MODEL,       // gpt-4o     — final fallback
];

const SYSTEM_PROMPT = `You are a routing classifier. Given a user's prompt, pick exactly ONE of these five route families that best fits the user's intent.

FAMILIES:
1. symbolic_creative_platform — Music, art, film, literature, poetry, creative work, symbolism, aesthetic analysis, brand voice, storytelling, content creation.
2. decision_ethics_tradeoff — Moral or ethical questions, right/wrong, values conflicts, normative judgments, business tradeoffs, strategic decisions (build vs buy, acquisitions, layoffs, approvals), "should we proceed", harm/fairness/justice questions.
3. diagnostic_software_architecture — Technical debugging, code problems, software architecture, system design, database issues, API design, performance, deployment, infrastructure.
4. research_analysis_evidence — Factual research, scientific findings, evidence review, "what does research say", data/statistics, academic topics, fact-checking, analytical summaries of knowledge.
5. personal_advisory_reflection — Personal life questions, relationships, career, health choices, emotional processing, consumer purchase decisions, "should I", "what do I do", personal situations.

Rules:
- Pick the single best family. Respond with ONLY the family identifier — nothing else.
- Valid responses: symbolic_creative_platform | decision_ethics_tradeoff | diagnostic_software_architecture | research_analysis_evidence | personal_advisory_reflection
- PRIORITY RULE: If the question involves a business, financial, or professional strategic decision — even if phrased as "should I" or "what do I do" — and contains business context signals (company metrics like ARR/revenue/equity/valuation/runway/customers/employees, co-founder dynamics, product strategy, investment terms, hiring, pivoting a product, competitive market decisions, contract/client decisions) → decision_ethics_tradeoff
- PRIORITY RULE: Personal career decisions with financial stakes (quit a job, accept an offer, negotiate salary, start a business, travel instead of working) — even if ethics-framed ("is it irresponsible", "is it wrong to", "financially irresponsible") — belong to personal_advisory_reflection. Use decision_ethics_tradeoff ONLY for abstract ethical principles, normative philosophy, or business-level strategic dilemmas (not personal life decisions).
- If a question sounds ethical/moral (is X wrong, should X be allowed, is it right to) → decision_ethics_tradeoff
- If a question is about a purely personal life situation (relationships, grief, health choices, emotional processing, consumer purchases, family dynamics) → personal_advisory_reflection
- "should I" alone is NOT sufficient to route to personal_advisory_reflection — look at the subject matter first
- If asking what research/science says about something → research_analysis_evidence
- If asking about code or technical systems → diagnostic_software_architecture
- If about art, music, stories, creative work → symbolic_creative_platform`;

export async function classifyRouteFamilyWithLLM(
  input: string,
  timeoutMs = 12000,
): Promise<RouteFamilyId | null> {
  const truncated = input.slice(0, 1200);

  const raceTimeout = new Promise<null>((resolve) =>
    setTimeout(() => resolve(null), timeoutMs),
  );

  const classifyCall = (async (): Promise<RouteFamilyId | null> => {
    for (const model of CLASSIFIER_MODEL_CANDIDATES) {
      try {
        const result = await callModel({
          provider: "openai",
          model,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: truncated },
          ],
          maxTokens: 30,
          skipInspection: true,
        });

        const raw = result.output.trim().toLowerCase().replace(/[^a-z_]/g, "");

        if (VALID_FAMILIES.has(raw as RouteFamilyId)) {
          console.info(`[LLM-ROUTE-CLASSIFIER] cascade_winner model=${model} family="${raw}"`);
          return raw as RouteFamilyId;
        }

        for (const family of VALID_FAMILIES) {
          if (raw.includes(family)) {
            console.info(`[LLM-ROUTE-CLASSIFIER] cascade_winner model=${model} family="${family}" (partial_match)`);
            return family;
          }
        }

        console.warn(`[LLM-ROUTE-CLASSIFIER] model=${model} unexpected_output="${result.output.trim().slice(0, 80)}" trying_next=true`);
      } catch (err) {
        console.warn(`[LLM-ROUTE-CLASSIFIER] model=${model} failed="${err instanceof Error ? err.message : String(err)}" trying_next=true`);
      }
    }

    console.warn("[LLM-ROUTE-CLASSIFIER] cascade_outcome=all_candidates_failed returning null");
    return null;
  })();

  return Promise.race([classifyCall, raceTimeout]);
}
