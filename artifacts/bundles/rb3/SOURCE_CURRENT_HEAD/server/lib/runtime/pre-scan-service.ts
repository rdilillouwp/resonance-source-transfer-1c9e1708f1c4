import { callModel } from "./providers";

export interface PreScanQuestion {
  id: string;
  question: string;
  category: "contradiction" | "ambiguity" | "missing_context";
}

export interface PreScanResult {
  questions: PreScanQuestion[];
  durationMs: number;
  skipped: boolean;
  skipReason?: string;
}

export interface ContradictionFlag {
  id: string;
  tension: string;
  assumptionMade: string;
  alternativeInterpretation: string;
  sourcePhases: string[];
}

const PRE_SCAN_SYSTEM_PROMPT = `You are a pre-scan analyzer. Your job is to quickly scan user input and detect:
1. CONTRADICTIONS: The user states conflicting goals or requirements (e.g., "maximize growth" AND "avoid all risk")
2. AMBIGUITY: Key terms or goals that could be interpreted multiple ways
3. MISSING CONTEXT: Critical information that would significantly change the analysis

Return a JSON array of 0-3 questions. Each question should be short (under 100 chars) and directly actionable.

Rules:
- Return an EMPTY array [] if the input is clear and unambiguous
- Maximum 3 questions
- Each question must be genuinely useful — do not ask obvious or generic questions
- Focus on tensions that would materially change the analysis outcome
- Do NOT ask questions about format preferences or style
- Do NOT ask clarifying questions for simple factual queries

Response format (JSON only, no markdown):
[
  {"id": "q1", "question": "...", "category": "contradiction|ambiguity|missing_context"},
  ...
]`;

const CONTRADICTION_DETECTION_PROMPT = `You are analyzing phase outputs for internal contradictions and tensions. Identify cases where different analytical phases reached conflicting conclusions or where the evidence points in opposing directions.

For each contradiction found, document:
1. The tension: What two conclusions or signals conflict
2. The assumption made: Which direction the final synthesis chose
3. The alternative interpretation: What would change if the opposite assumption were made
4. Which phases contributed to this tension

Rules:
- Only flag GENUINE contradictions where evidence truly points both ways
- Do not flag normal nuance or multi-faceted analysis as contradictions
- Maximum 5 flags
- Each flag must be specific and actionable

Response format (JSON only, no markdown):
[
  {
    "id": "cf1",
    "tension": "...",
    "assumptionMade": "...",
    "alternativeInterpretation": "...",
    "sourcePhases": ["phase_1", "phase_3"]
  }
]`;

const PRE_SCAN_TIMEOUT_MS = 5000;

export async function runPreScan(userInput: string): Promise<PreScanResult> {
  const startMs = Date.now();

  const wordCount = userInput.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount <= 5) {
    return {
      questions: [],
      durationMs: Date.now() - startMs,
      skipped: true,
      skipReason: "Input too short for pre-scan",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Pre-scan timed out after ${PRE_SCAN_TIMEOUT_MS}ms`));
  }, PRE_SCAN_TIMEOUT_MS);
  timer.unref?.();

  try {
    const result = await callModel({
      provider: "openai",
      role: "pre_scan",
      messages: [
        { role: "system", content: PRE_SCAN_SYSTEM_PROMPT },
        { role: "user", content: `Scan this input for contradictions, ambiguity, or missing context:

${userInput.slice(0, 3000)}` },
      ],
      maxTokens: 500,
      skipInspection: true,
      signal: controller.signal,
    });

    const parsed = parseJsonResponse<PreScanQuestion[]>(result.output, []);
    const questions = Array.isArray(parsed)
      ? parsed.filter(q => q && typeof q.question === "string" && typeof q.category === "string").slice(0, 3)
      : [];

    for (let i = 0; i < questions.length; i++) {
      if (!questions[i].id) questions[i].id = `q${i + 1}`;
      if (!["contradiction", "ambiguity", "missing_context"].includes(questions[i].category)) {
        questions[i].category = "ambiguity";
      }
    }

    return {
      questions,
      durationMs: Date.now() - startMs,
      skipped: false,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (controller.signal.aborted) {
      console.log(`[PRE-SCAN] Timed out after ${PRE_SCAN_TIMEOUT_MS}ms — skipping`);
      return {
        questions: [],
        durationMs: Date.now() - startMs,
        skipped: true,
        skipReason: "Pre-scan timed out",
      };
    }
    console.error("[PRE-SCAN] Error:", msg);
    return {
      questions: [],
      durationMs: Date.now() - startMs,
      skipped: true,
      skipReason: `Pre-scan error: ${msg}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function detectContradictions(
  phaseOutputs: Array<{ phaseId: string; output: string }>,
  originalInput: string,
): Promise<ContradictionFlag[]> {
  if (phaseOutputs.length < 2) return [];

  const condensed = phaseOutputs
    .map(p => `[${p.phaseId}]: ${p.output.slice(0, 600)}`)
    .join("\n\n");

  try {
    const result = await callModel({
      provider: "openai",
      role: "contradiction_detection",
      messages: [
        { role: "system", content: CONTRADICTION_DETECTION_PROMPT },
        {
          role: "user",
          content: `Original user input:\n${originalInput.slice(0, 1000)}\n\nPhase outputs to analyze for contradictions:\n\n${condensed.slice(0, 6000)}`,
        },
      ],
      maxTokens: 800,
      skipInspection: true,
    });

    const parsed = parseJsonResponse<ContradictionFlag[]>(result.output, []);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter(f => f && typeof f.tension === "string" && typeof f.assumptionMade === "string")
      .slice(0, 5)
      .map((f, i) => ({
        id: f.id || `cf${i + 1}`,
        tension: f.tension,
        assumptionMade: f.assumptionMade,
        alternativeInterpretation: f.alternativeInterpretation || "",
        sourcePhases: Array.isArray(f.sourcePhases) ? f.sourcePhases : [],
      }));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[CONTRADICTION-DETECTION] Error:", msg);
    return [];
  }
}

function parseJsonResponse<T>(content: string, fallback: T): T {
  try {
    const cleaned = content.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
    return JSON.parse(cleaned) as T;
  } catch (err: unknown) {
    console.warn('[PRE-SCAN-SERVICE] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    const arrayMatch = content.match(/\[[\s\S]*\]/);
    if (arrayMatch) {
      try {
        return JSON.parse(arrayMatch[0]) as T;
      } catch (err: unknown) {
        console.warn('[PRE-SCAN-SERVICE] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
        return fallback;
      }
    }
    return fallback;
  }
}
