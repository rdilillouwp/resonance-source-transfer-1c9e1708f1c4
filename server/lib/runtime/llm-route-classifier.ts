import { callModel } from "./providers";
import { OPENAI_MINI_MODEL } from "./providers/model-defaults";
import type { RouteFamilyId } from "./route-families";

const VALID_FAMILIES = new Set<RouteFamilyId>([
  "symbolic_creative_platform",
  "decision_ethics_tradeoff",
  "diagnostic_software_architecture",
  "research_analysis_evidence",
  "personal_advisory_reflection",
]);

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
- If a question sounds ethical/moral (is X wrong, should X be allowed, is it right to) → decision_ethics_tradeoff
- If a question is about a personal situation or decision (should I, what do I do, help me decide) → personal_advisory_reflection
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
    try {
      const result = await callModel({
        provider: "openai",
        model: OPENAI_MINI_MODEL,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: truncated },
        ],
        maxTokens: 30,
        skipInspection: true,
      });

      const raw = result.output.trim().toLowerCase().replace(/[^a-z_]/g, "");

      if (VALID_FAMILIES.has(raw as RouteFamilyId)) {
        return raw as RouteFamilyId;
      }

      for (const family of VALID_FAMILIES) {
        if (raw.includes(family)) return family;
      }

      console.warn(`[LLM-ROUTE-CLASSIFIER] Unexpected output: "${result.output.trim().slice(0, 80)}"`);
      return null;
    } catch (err) {
      console.warn("[LLM-ROUTE-CLASSIFIER] Call failed:", err instanceof Error ? err.message : String(err));
      return null;
    }
  })();

  return Promise.race([classifyCall, raceTimeout]);
}
