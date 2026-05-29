// Task #1738 — Decision Guidance Generator
//
// Generates structured decision guidance fields for completed sessions
// (certified / advisory / withheld-soft). Runs after the terminal write as
// a fire-and-forget background task. Each call is independent; failures in
// individual fields are swallowed and stored as null. A `generationError`
// text field captures partial-failure summaries for observability.

import type { IStorage } from "../../storage";

const SOFT_WITHHELD_CODES = new Set([
  "WITHHELD_CLARIFICATION_REQUEST",
  "WITHHELD_EMPTY_OR_INVALID",
  "WITHHELD_MISSING_CORE_OUTPUT",
]);

export function shouldGenerateGuidance(
  publicationState: string,
  publicationReasonCode: string | null | undefined,
): boolean {
  if (publicationState === "certified" || publicationState === "advisory") return true;
  if (publicationState === "withheld") {
    return SOFT_WITHHELD_CODES.has(publicationReasonCode ?? "");
  }
  return false;
}

interface GuidanceInput {
  sessionId: number;
  synthesizedOutput: string;
  publicationState: string;
  publicationReasonCode: string | null | undefined;
  storage: IStorage;
}

export async function generateAndPersistGuidance(input: GuidanceInput): Promise<void> {
  const { sessionId, synthesizedOutput, publicationState, publicationReasonCode, storage } = input;

  if (!shouldGenerateGuidance(publicationState, publicationReasonCode)) return;
  if (!synthesizedOutput || synthesizedOutput.trim().length < 50) return;

  const errors: string[] = [];
  const synth = synthesizedOutput.slice(0, 7000);

  const { callModel } = await import("./providers");

  // Run all LLM calls in parallel
  const [wmm, pt, wct, idn, sup, fva] = await Promise.allSettled([
    generateWhatMattersMost(callModel, synth),
    generatePrimaryTradeoff(callModel, synth),
    generateWhatWouldChangeThis(callModel, synth),
    generateIfYouDoNothing(callModel, synth),
    generateSupports(callModel, synth),
    deriveFactsVsAssumptions(sessionId, synth, storage, callModel),
  ]);

  function extractOrNull<T>(r: PromiseSettledResult<T>, name: string): T | null {
    if (r.status === "fulfilled") return r.value;
    errors.push(`${name}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
    return null;
  }

  const guidanceWhatMattersMost = extractOrNull(wmm, "whatMattersMost");
  const guidancePrimaryTradeoff = extractOrNull(pt, "primaryTradeoff");
  const guidanceWhatWouldChangeThis = extractOrNull(wct, "whatWouldChangeThis");
  const guidanceIfYouDoNothing = extractOrNull(idn, "ifYouDoNothing");
  const guidanceSupports = extractOrNull(sup, "supports");
  const guidanceFactsVsAssumptions = extractOrNull(fva, "factsVsAssumptions");

  try {
    await storage.upsertSessionGuidance(sessionId, {
      sessionId,
      guidanceWhatMattersMost,
      guidancePrimaryTradeoff,
      guidanceFactsVsAssumptions,
      guidanceWhatWouldChangeThis,
      guidanceIfYouDoNothing,
      guidanceSupports,
      generationError: errors.length > 0 ? errors.join("; ") : null,
    });
    console.log(`[GUIDANCE] Session ${sessionId}: persisted guidance (errors=${errors.length})`);
  } catch (err) {
    console.error(`[GUIDANCE] Session ${sessionId}: upsert failed:`, err instanceof Error ? err.message : String(err));
  }
}

async function generateWhatMattersMost(
  callModel: Awaited<ReturnType<() => Promise<typeof import("./providers")>>>["callModel"],
  synth: string,
): Promise<string | null> {
  const result = await callModel({
    provider: "openai",
    model: "gpt-4.1-mini",
    messages: [
      {
        role: "system",
        content: "You extract the single most important factor from a completed analysis. Respond with ONE sentence only — no preamble, no label. The sentence must name a specific factor from the content, not a generic category.",
      },
      {
        role: "user",
        content: `From this analysis, state the single most important factor in one specific sentence:\n\n${synth}`,
      },
    ],
    maxTokens: 120,
    skipInspection: true,
  });
  const text = result.output?.trim();
  return text && text.length > 10 ? text : null;
}

async function generatePrimaryTradeoff(
  callModel: Awaited<ReturnType<() => Promise<typeof import("./providers")>>>["callModel"],
  synth: string,
): Promise<string | null> {
  const result = await callModel({
    provider: "openai",
    model: "gpt-4.1-mini",
    messages: [
      {
        role: "system",
        content: "You identify the core tension in a decision analysis. Respond with ONE line naming both sides of the tradeoff — e.g. 'Higher long-term upside versus lower short-term stability.' No preamble. Specific to this content.",
      },
      {
        role: "user",
        content: `State the primary tradeoff in one line:\n\n${synth}`,
      },
    ],
    maxTokens: 100,
    skipInspection: true,
  });
  const text = result.output?.trim();
  return text && text.length > 10 ? text : null;
}

async function generateWhatWouldChangeThis(
  callModel: Awaited<ReturnType<() => Promise<typeof import("./providers")>>>["callModel"],
  synth: string,
): Promise<string[] | null> {
  const result = await callModel({
    provider: "openai",
    model: "gpt-4.1-mini",
    messages: [
      {
        role: "system",
        content: `You identify 2-3 specific conditions that would change this conclusion. Respond ONLY with a JSON array of strings, e.g. ["If X changes by more than Y", "If Z happens", "If A is confirmed"]. Each item must name a specific, concrete condition from the analysis — never generic like "if circumstances change". No preamble, no markdown, just the JSON array.`,
      },
      {
        role: "user",
        content: `List 2-3 specific conditions that would change this conclusion:\n\n${synth}`,
      },
    ],
    maxTokens: 200,
    skipInspection: true,
  });
  try {
    const raw = result.output?.replace(/```json\n?|```/g, "").trim() ?? "";
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const items = parsed
      .filter((s): s is string => typeof s === "string" && s.trim().length > 5)
      .slice(0, 3);
    return items.length >= 2 ? items : null;
  } catch {
    return null;
  }
}

async function generateIfYouDoNothing(
  callModel: Awaited<ReturnType<() => Promise<typeof import("./providers")>>>["callModel"],
  synth: string,
): Promise<string | null> {
  const result = await callModel({
    provider: "openai",
    model: "gpt-4.1-mini",
    messages: [
      {
        role: "system",
        content: "You describe the status quo path. Write ONE short paragraph (2-3 sentences) describing what happens if no action is taken — what is preserved and what opportunity cost is incurred. Be specific to this content, not generic.",
      },
      {
        role: "user",
        content: `Describe what happens if the person does nothing (status quo path):\n\n${synth}`,
      },
    ],
    maxTokens: 150,
    skipInspection: true,
  });
  const text = result.output?.trim();
  return text && text.length > 20 ? text : null;
}

async function generateSupports(
  callModel: Awaited<ReturnType<() => Promise<typeof import("./providers")>>>["callModel"],
  synth: string,
): Promise<"acting" | "waiting" | "gathering" | null> {
  const result = await callModel({
    provider: "openai",
    model: "gpt-4.1-mini",
    messages: [
      {
        role: "system",
        content: `Classify what this analysis supports. Respond with EXACTLY one word — one of: acting, waiting, gathering

acting = evidence supports moving forward, main risks are external
waiting = more information would meaningfully improve the decision  
gathering = conclusion is sensitive to a specific unknown that should be resolved first`,
      },
      {
        role: "user",
        content: `What does this analysis support — acting, waiting, or gathering?\n\n${synth}`,
      },
    ],
    maxTokens: 10,
    skipInspection: true,
  });
  const word = result.output?.trim().toLowerCase();
  if (word === "acting" || word === "waiting" || word === "gathering") return word;
  return null;
}

async function deriveFactsVsAssumptions(
  sessionId: number,
  synth: string,
  storage: IStorage,
  callModel: Awaited<ReturnType<() => Promise<typeof import("./providers")>>>["callModel"],
): Promise<{ facts: string[]; assumptions: string[] } | null> {
  // Try to derive from existing evidence claims + credibility scores first
  try {
    const [claims, scores] = await Promise.all([
      storage.getEvidenceClaimsBySession(sessionId),
      storage.getCredibilityScoresBySession(sessionId),
    ]);
    if (claims.length >= 3) {
      const scoreMap = new Map(scores.map(s => [s.claimId, s]));
      const facts: string[] = [];
      const assumptions: string[] = [];
      for (const claim of claims) {
        const score = scoreMap.get(claim.id);
        const verif = score ? Number(score.verification) : 0;
        const trace = score ? Number(score.traceability) : 0;
        const credibility = (verif + trace) / 2;
        const text = (claim.normalizedText || claim.claimText).trim();
        if (!text || text.length < 8) continue;
        if (credibility >= 0.5) {
          facts.push(text);
        } else {
          assumptions.push(text);
        }
      }
      const topFacts = facts.slice(0, 5);
      const topAssumptions = assumptions.slice(0, 5);
      if (topFacts.length >= 1 && topAssumptions.length >= 1) {
        return { facts: topFacts, assumptions: topAssumptions };
      }
    }
  } catch {
    // fall through to LLM
  }

  // LLM fallback: extract facts vs assumptions from synthesis text
  const result = await callModel({
    provider: "openai",
    model: "gpt-4.1-mini",
    messages: [
      {
        role: "system",
        content: `You split the analysis into facts (things drawn from concrete inputs the user provided) versus assumptions (inferences the system had to make where information was absent).

Respond ONLY with valid JSON:
{"facts": ["...", "...", "..."], "assumptions": ["...", "...", "..."]}

Include 2-5 items per bucket. Each item is a short phrase. No preamble, no markdown wrapper.`,
      },
      {
        role: "user",
        content: `Extract facts vs assumptions from this analysis:\n\n${synth.slice(0, 4000)}`,
      },
    ],
    maxTokens: 350,
    skipInspection: true,
  });
  try {
    const raw = result.output?.replace(/```json\n?|```/g, "").trim() ?? "";
    const parsed = JSON.parse(raw) as { facts?: unknown; assumptions?: unknown };
    const f = Array.isArray(parsed.facts)
      ? (parsed.facts as unknown[]).filter((s): s is string => typeof s === "string" && s.trim().length > 3).slice(0, 5)
      : [];
    const a = Array.isArray(parsed.assumptions)
      ? (parsed.assumptions as unknown[]).filter((s): s is string => typeof s === "string" && s.trim().length > 3).slice(0, 5)
      : [];
    if (f.length >= 1 && a.length >= 1) return { facts: f, assumptions: a };
    return null;
  } catch {
    return null;
  }
}
