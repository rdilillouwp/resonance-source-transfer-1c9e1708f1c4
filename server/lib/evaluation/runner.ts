import { callModel } from "../runtime/providers/index";
import { OPENAI_DEFAULT_MODEL } from "../runtime/providers/model-defaults";
import { normalizeLoopBound } from "../util/normalize-loop-bound";
import { PERSONAS, EVALUATION_DIMENSIONS, PRICING_TIER_DESCRIPTION, type Persona } from "./persona-config";

export type EvaluationPhase = "idle" | "running" | "scoring" | "synthesizing" | "complete" | "error";

export interface PersonaProgress {
  personaId: string;
  personaName: string;
  role: "user" | "admin_buyer";
  phase: EvaluationPhase;
  question: string;
  protocolOutput?: string;
  judgeNarrative?: string;
  error?: string;
  startedAt?: number;
  completedAt?: number;
}

export interface EvaluationProgress {
  status: EvaluationPhase;
  currentPersonaIndex: number;
  totalPersonas: number;
  currentPersonaName?: string;
  currentPersonaPhase?: EvaluationPhase;
  personas: PersonaProgress[];
  finalScores?: FinalScores;
  synthesisNarrative?: string;
  error?: string;
}

export interface FinalScores {
  clarity: number;
  outputQuality: number;
  realWorldUsefulness: number;
  trust: number;
  pricingAcceptance: number;
  consistency: number;
}

export type ProgressCallback = (progress: EvaluationProgress) => void;

const MIN_PERSONAS_FOR_SYNTHESIS = 5;

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchWithRetry(
  url: string,
  options: RequestInit,
  maxRetries = 5,
  baseDelayMs = 2000
): Promise<Response> {
  // Task #1073 — guard against invalid maxRetries (undefined / NaN / negative)
  // slipping past the loop guard and throwing "Max retries exceeded" without
  // ever issuing the request.
  const bound = normalizeLoopBound(maxRetries, { safeMin: 1 });
  if (bound.wasNormalized) {
    console.warn(
      `[EVAL-RUNNER-NORMALIZED] fetchWithRetry: invalid maxRetries (type=${bound.originalType} value=${bound.originalSerialized}); using safe minimum ${bound.normalized}`,
    );
  }
  const effectiveMaxRetries = bound.normalized;
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < effectiveMaxRetries; attempt++) {
    try {
      const res = await fetch(url, options);
      if (res.status === 429) {
        const delay = baseDelayMs * Math.pow(2, attempt) + Math.random() * 1000;
        console.log(`[EVAL-RUNNER] Rate limited (429). Retrying in ${Math.round(delay)}ms (attempt ${attempt + 1}/${effectiveMaxRetries})`);
        await sleep(delay);
        continue;
      }
      return res;
    } catch (err: unknown) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const delay = baseDelayMs * Math.pow(2, attempt) + Math.random() * 500;
      console.log(`[EVAL-RUNNER] Fetch error: ${lastError.message}. Retrying in ${Math.round(delay)}ms (attempt ${attempt + 1}/${effectiveMaxRetries})`);
      await sleep(delay);
    }
  }
  throw lastError ?? new Error("Max retries exceeded");
}

async function parseJsonBody(res: Response): Promise<Record<string, unknown>> {
  return res.json() as Promise<Record<string, unknown>>;
}

/**
 * Step 1: POST /api/public/invite/redeem
 * Redeems the invite code to obtain a session token for subsequent requests.
 */
async function redeemInviteCode(inviteCode: string, baseUrl: string): Promise<string> {
  const res = await fetchWithRetry(`${baseUrl}/api/public/invite/redeem`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: inviteCode, termsAccepted: true }),
  }, 5, 3000);

  if (!res.ok) {
    const body = await parseJsonBody(res).catch(() => ({} as Record<string, unknown>));
    throw new Error(`Failed to redeem invite code (${res.status}): ${String(body.message ?? res.statusText)}`);
  }

  const data = await parseJsonBody(res);
  if (typeof data.token !== "string" || !data.token) {
    throw new Error("Invite redemption did not return a token");
  }
  return data.token;
}

/**
 * Step 2: POST /api/public/run
 * The standard user execution path. Performs route detection, creates the
 * session with input recorded in an audit log, and fires the sequential
 * protocol execution loop. Returns the sessionId for the created session.
 * Note: the loop starts here; Step 3 (auto-run) then follows the required
 * public user flow contract to explicitly trigger auto-run.
 */
async function submitInputAndRun(
  input: string,
  token: string,
  baseUrl: string
): Promise<number> {
  const res = await fetchWithRetry(`${baseUrl}/api/public/run`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Cookie": `resonance_session=${token}`,
    },
    body: JSON.stringify({ input }),
  }, 5, 3000);

  if (!res.ok) {
    const body = await parseJsonBody(res).catch(() => ({} as Record<string, unknown>));
    throw new Error(`Failed to start public run (${res.status}): ${String(body.message ?? body.error ?? res.statusText)}`);
  }

  const data = await parseJsonBody(res);
  if (typeof data.sessionId !== "number") {
    throw new Error("Public run did not return a sessionId");
  }
  return data.sessionId;
}

/**
 * Step 3: POST /api/public/sessions/:id/auto-run
 * Explicitly invokes the auto-run path per the required execution contract.
 *
 * Expected non-error responses:
 * - 200 already_running: /api/public/run already started the loop. Continue normally.
 * - 200 running: auto-run accepted and loop started (edge case where /run loop hadn't started yet)
 * - 400 completed/knowledgeGap: session reached terminal state before we got here. Continue to poll.
 *
 * Unexpected failure (4xx/5xx other than above): throws, which surfaces as
 * a persona-level error and prevents that persona from being judged.
 */
async function triggerAutoRun(
  sessionId: number,
  token: string,
  baseUrl: string
): Promise<void> {
  const res = await fetchWithRetry(
    `${baseUrl}/api/public/sessions/${sessionId}/auto-run`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Cookie": `resonance_session=${token}`,
      },
      body: JSON.stringify({}),
    },
    3,
    1500
  );

  if (!res.ok) {
    const body = await parseJsonBody(res).catch(() => ({} as Record<string, unknown>));

    // Expected: session already reached terminal state before auto-run call
    if (res.status === 400 && (body.completed === true || body.knowledgeGap === true)) {
      console.log(`[EVAL-RUNNER] Auto-run for session ${sessionId}: session already terminal (${String(body.message ?? "done")})`);
      return;
    }

    // Unexpected contract violation: surface as persona error
    const msg = String(body.message ?? body.error ?? res.statusText);
    throw new Error(`Auto-run contract violation for session ${sessionId} (${res.status}): ${msg}`);
  }
}

/**
 * Step 4: Poll GET /api/public/sessions/:id/auto-run-status
 * Polls until the session reaches a terminal state. Returns status only;
 * actual output is retrieved separately via fetchSessionOutput.
 */
async function waitForSessionCompletion(
  sessionId: number,
  token: string,
  baseUrl: string,
  timeoutMs = 300000
): Promise<{ status: string }> {
  // Task #1073 — guard against invalid timeoutMs. With NaN / undefined the
  // comparison `Date.now() - startTime < NaN` is always false, the loop never
  // executes, and the function throws "timed out after 0s" immediately
  // without ever polling. Normalize to a 1-minute safe minimum so we still
  // poll at least a few times rather than degenerate to instant timeout.
  const SAFE_MIN_TIMEOUT_MS = 60_000;
  const bound = normalizeLoopBound(timeoutMs, { safeMin: SAFE_MIN_TIMEOUT_MS });
  if (bound.wasNormalized) {
    console.warn(
      `[EVAL-RUNNER-NORMALIZED] waitForSessionCompletion(session=${sessionId}): invalid timeoutMs (type=${bound.originalType} value=${bound.originalSerialized}); using safe minimum ${bound.normalized}ms`,
    );
  }
  const effectiveTimeoutMs = bound.normalized;

  const startTime = Date.now();
  let pollInterval = 4000;
  const maxPollInterval = 20000;

  while (Date.now() - startTime < effectiveTimeoutMs) {
    await sleep(pollInterval);
    pollInterval = Math.min(pollInterval * 1.3, maxPollInterval);

    try {
      const res = await fetchWithRetry(
        `${baseUrl}/api/public/sessions/${sessionId}/auto-run-status`,
        { headers: { "Cookie": `resonance_session=${token}` } },
        3,
        1000
      );

      if (!res.ok) {
        console.warn(`[EVAL-RUNNER] Poll non-OK (${res.status}) for session ${sessionId}`);
        continue;
      }

      const data = await parseJsonBody(res);
      const sessionStatus = String(data.status ?? "");

      if (
        sessionStatus === "completed" ||
        sessionStatus === "hardlocked" ||
        sessionStatus === "hardlocked_reviewable" ||
        sessionStatus === "knowledge_gap"
      ) {
        return { status: sessionStatus };
      }

      if (sessionStatus === "failed") {
        throw new Error(`Session ${sessionId} failed during execution`);
      }
    } catch (pollErr: unknown) {
      if (pollErr instanceof Error && pollErr.message.includes("failed during execution")) throw pollErr;
      console.warn(`[EVAL-RUNNER] Poll error for session ${sessionId}:`, pollErr instanceof Error ? pollErr.message : String(pollErr));
    }
  }

  throw new Error(`Session ${sessionId} timed out after ${Math.round(effectiveTimeoutMs / 1000)}s`);
}

/**
 * Step 5: GET /api/public/sessions/:id/phases
 * Fetches the actual protocol output after the session reaches terminal state.
 * For public user tokens, the final phase output (publicDecisionOutput) is
 * the user-visible analysis result we use to judge persona reactions.
 */
async function fetchSessionOutput(
  sessionId: number,
  token: string,
  baseUrl: string
): Promise<string> {
  const res = await fetchWithRetry(
    `${baseUrl}/api/public/sessions/${sessionId}/phases`,
    {
      headers: { "Cookie": `resonance_session=${token}` },
    },
    3,
    1000
  );

  if (!res.ok) {
    throw new Error(`Failed to fetch session output (${res.status}): ${res.statusText}`);
  }

  const data = await parseJsonBody(res);
  const phaseOutputs = data.phaseOutputs as Array<{ phaseId?: string; output?: string | null }> | undefined;

  if (!Array.isArray(phaseOutputs) || phaseOutputs.length === 0) {
    throw new Error(`Session ${sessionId} has no phase outputs`);
  }

  // Collect all phase outputs and concatenate for a complete picture
  const parts: string[] = [];
  for (const phase of phaseOutputs) {
    if (typeof phase.output === "string" && phase.output.trim().length > 0) {
      parts.push(phase.output.trim());
    }
  }

  if (parts.length === 0) {
    throw new Error(`Session ${sessionId} phase outputs are all empty`);
  }

  return parts.join("\n\n---\n\n");
}

async function runPersonaJudge(
  persona: Persona,
  protocolOutput: string
): Promise<string> {
  const dimensionsText = EVALUATION_DIMENSIONS.map((d, i) => `${i + 1}. ${d}`).join("\n");

  const prompt = `You are roleplaying as the following person giving an authentic, in-character reaction to an AI system's analysis output.

PERSONA:
Name: ${persona.name}
Profile: ${persona.profile}
Their question submitted: ${persona.question}
Pricing context: ${persona.pricingContext}
What to watch for: ${persona.evaluationAngle}

THE AI SYSTEM OUTPUT THEY RECEIVED:
---
${protocolOutput.slice(0, 8000)}
---

${PRICING_TIER_DESCRIPTION}

TASK: Give a genuine, in-character reaction covering ALL of the following dimensions. Stay completely in character — use their voice, their vocabulary, their level of sophistication. Include genuine disagreement if warranted. Do not be uniformly positive or uniformly negative.

EVALUATION DIMENSIONS (address each one):
${dimensionsText}

Format your response as a personal reaction narrative — NOT a numbered list. Write as if this person is telling a trusted colleague about their experience with the system. Make the pricing reaction (dimension 9) feel authentic to this person's financial situation and priorities.

Important rules:
- If the output failed to address what this persona actually needed, say so clearly and specifically
- Avoid generic praise like "it was helpful" without explaining why
- Voice, tone, and vocabulary must match the persona's profile
- Include at least one thing they genuinely liked AND at least one thing that disappointed or fell short`;

  const result = await callModel({
    provider: "openai",
    model: OPENAI_DEFAULT_MODEL,
    modelSelectionMode: "exact",
    providerFallback: false,
    role: "evaluation_persona_judge",
    messages: [
      {
        role: "system",
        content: "You are a sophisticated evaluation agent that fully embodies assigned personas when reviewing AI outputs. Your reactions are authentic, specific, nuanced, and never uniformly positive.",
      },
      { role: "user", content: prompt },
    ],
    maxTokens: 2000,
    skipInspection: true,
  });

  return result.output;
}

async function runFinalSynthesis(
  personaResults: PersonaProgress[]
): Promise<{ scores: FinalScores; narrative: string }> {
  const completedPersonas = personaResults.filter(p => p.judgeNarrative && !p.error);

  if (completedPersonas.length === 0) {
    throw new Error("No completed personas to synthesize");
  }

  const personaSummaries = completedPersonas.map(p => {
    return `--- ${p.personaName} (${p.role}) ---\n${(p.judgeNarrative ?? "").slice(0, 1500)}`;
  }).join("\n\n");

  const prompt = `You have received authentic persona reactions from ${completedPersonas.length} distinct evaluators who tested a multi-phase AI analysis system called Resonance.

PERSONA REACTIONS:
${personaSummaries}

TASK: Synthesize these into a final evaluation report with two parts:

PART 1 — SIX NUMERIC SCORES (0-100):
Produce exactly six scores based on the aggregate evidence across all personas:
- Clarity: How clearly does the system communicate its analysis?
- Output Quality: Overall quality, depth, and accuracy of outputs
- Real-World Usefulness: Does it solve real problems people actually bring to it?
- Trust: Do people trust the reasoning and conclusions?
- Pricing Acceptance: Based on persona reactions, does the pricing feel appropriate for the value?
- Consistency: Does the system perform consistently across different types of inputs and personas?

Be honest with these scores. If the evidence is mixed, reflect that.

PART 2 — SYSTEM VERDICT NARRATIVE:
Write a 300-500 word verdict narrative that covers:
- What the system does well across persona types
- Where it struggles or fails specific persona types
- Which types of users or use cases it's best suited for
- Which types of users or use cases it underserves
- Overall recommendation: one of (deploy / conditional deploy / needs work / not ready)

Return your response in this EXACT JSON format:
{
  "scores": {
    "clarity": <number 0-100>,
    "outputQuality": <number 0-100>,
    "realWorldUsefulness": <number 0-100>,
    "trust": <number 0-100>,
    "pricingAcceptance": <number 0-100>,
    "consistency": <number 0-100>
  },
  "narrative": "<full verdict narrative as a single string>"
}`;

  const result = await callModel({
    provider: "openai",
    model: OPENAI_DEFAULT_MODEL,
    modelSelectionMode: "exact",
    providerFallback: false,
    role: "evaluation_final_synthesis",
    messages: [
      {
        role: "system",
        content: "You are a rigorous product evaluator synthesizing multi-persona feedback into actionable intelligence. Produce honest verdicts that reflect both strengths and weaknesses.",
      },
      { role: "user", content: prompt },
    ],
    maxTokens: 2500,
    skipInspection: true,
  });

  let parsed: { scores: FinalScores; narrative: string };
  try {
    const jsonMatch = result.output.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("No JSON found in synthesis response");
    parsed = JSON.parse(jsonMatch[0]) as { scores: FinalScores; narrative: string };

    const requiredKeys: (keyof FinalScores)[] = ["clarity", "outputQuality", "realWorldUsefulness", "trust", "pricingAcceptance", "consistency"];
    for (const key of requiredKeys) {
      if (typeof parsed.scores[key] !== "number") {
        throw new Error(`Missing score key: ${key}`);
      }
    }
    if (typeof parsed.narrative !== "string") {
      throw new Error("Missing narrative in synthesis response");
    }
  } catch (parseErr: unknown) {
    throw new Error(`Failed to parse synthesis response: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`);
  }

  return parsed;
}

export async function runEvaluation(
  inviteCode: string,
  baseUrl: string,
  onProgress: ProgressCallback
): Promise<EvaluationProgress> {
  const progress: EvaluationProgress = {
    status: "running",
    currentPersonaIndex: 0,
    totalPersonas: PERSONAS.length,
    personas: PERSONAS.map(p => ({
      personaId: p.id,
      personaName: p.name,
      role: p.role,
      phase: "idle",
      question: p.question,
    })),
  };

  function emit(): void {
    onProgress({ ...progress, personas: progress.personas.map(p => ({ ...p })) });
  }

  emit();

  for (let i = 0; i < PERSONAS.length; i++) {
    const persona = PERSONAS[i];
    progress.currentPersonaIndex = i;
    progress.currentPersonaName = persona.name;
    progress.currentPersonaPhase = "running";
    progress.personas[i] = { ...progress.personas[i], phase: "running", startedAt: Date.now() };
    emit();

    try {
      console.log(`[EVAL-RUNNER] Persona ${i + 1}/${PERSONAS.length}: ${persona.name}`);

      // Step 1: POST /api/public/invite/redeem — obtain per-persona session token
      const token = await redeemInviteCode(inviteCode, baseUrl);
      console.log(`[EVAL-RUNNER] Token obtained for ${persona.name}`);

      await sleep(500);

      // Step 2: POST /api/public/run — standard user execution path
      // Creates the session, records input, performs route detection, and fires
      // the sequential protocol execution loop internally.
      const sessionId = await submitInputAndRun(persona.question, token, baseUrl);
      console.log(`[EVAL-RUNNER] Session ${sessionId} started for ${persona.name}`);

      // Step 3: POST /api/public/sessions/:id/auto-run — required explicit trigger
      // per the public user flow contract. If /run already started the loop,
      // this returns already_running (200 OK). If the session reached a terminal
      // state before we get here, this returns 400 with completed:true (also OK).
      await triggerAutoRun(sessionId, token, baseUrl);
      console.log(`[EVAL-RUNNER] Auto-run triggered for session ${sessionId}`);

      // Step 4: Poll GET /api/public/sessions/:id/auto-run-status until terminal state
      const { status: sessionStatus } = await waitForSessionCompletion(sessionId, token, baseUrl);
      console.log(`[EVAL-RUNNER] Session ${sessionId} reached terminal state: ${sessionStatus} for ${persona.name}`);

      // Step 5: GET /api/public/sessions/:id/phases — retrieve actual protocol output
      // The phases endpoint returns the real user-visible analysis content from each
      // phase, including publicDecisionOutput for the final phase. This is the content
      // the AI judge will evaluate in-character as each persona.
      const output = await fetchSessionOutput(sessionId, token, baseUrl);
      if (!output || output.trim().length === 0) {
        throw new Error(`Session ${sessionId} completed but returned empty protocol output`);
      }
      console.log(`[EVAL-RUNNER] Output fetched for ${persona.name}: ${output.length} chars`);

      progress.personas[i] = { ...progress.personas[i], protocolOutput: output, phase: "scoring" };
      progress.currentPersonaPhase = "scoring";
      emit();

      // Step 4: AI judge generates in-character persona reaction across all 10 dimensions
      const judgeNarrative = await runPersonaJudge(persona, output);
      console.log(`[EVAL-RUNNER] Judge complete for ${persona.name}`);

      progress.personas[i] = {
        ...progress.personas[i],
        judgeNarrative,
        phase: "complete",
        completedAt: Date.now(),
      };
      progress.currentPersonaPhase = "complete";
      emit();

      // Brief pause between personas to avoid rate limits
      await sleep(2000);

    } catch (personaErr: unknown) {
      const msg = personaErr instanceof Error ? personaErr.message : String(personaErr);
      console.error(`[EVAL-RUNNER] Error for ${persona.name}:`, msg);
      progress.personas[i] = {
        ...progress.personas[i],
        error: msg,
        phase: "error",
        completedAt: Date.now(),
      };
      progress.currentPersonaPhase = "error";
      emit();

      await sleep(3000);
    }
  }

  const completedCount = progress.personas.filter(p => p.judgeNarrative && !p.error).length;

  if (completedCount < MIN_PERSONAS_FOR_SYNTHESIS) {
    progress.status = "error";
    progress.error = `Insufficient personas completed for synthesis (${completedCount}/${PERSONAS.length}). At least ${MIN_PERSONAS_FOR_SYNTHESIS} are required.`;
    emit();
    return progress;
  }

  progress.status = "synthesizing";
  progress.currentPersonaName = undefined;
  progress.currentPersonaPhase = "synthesizing";
  emit();

  try {
    console.log(`[EVAL-RUNNER] Running final synthesis across ${completedCount}/${PERSONAS.length} personas`);
    const { scores, narrative } = await runFinalSynthesis(progress.personas);
    progress.finalScores = scores;
    progress.synthesisNarrative = narrative;
    progress.status = "complete";
    progress.currentPersonaPhase = "complete";
    emit();
  } catch (synthErr: unknown) {
    const msg = synthErr instanceof Error ? synthErr.message : String(synthErr);
    console.error(`[EVAL-RUNNER] Synthesis error:`, msg);
    progress.status = "error";
    progress.error = `Synthesis failed: ${msg}`;
    emit();
  }

  return progress;
}
