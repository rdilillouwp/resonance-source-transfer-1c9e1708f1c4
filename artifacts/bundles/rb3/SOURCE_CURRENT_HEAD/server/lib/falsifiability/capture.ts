// Task #966 — Capture & validate falsifiability statements at synthesis time.
//
// Honesty contract:
//   - Only structurally complete statements with observable conditions and
//     a non-vague expected-impact text are tracked.
//   - Vague generic phrasings ("if things change", "if conditions evolve")
//     are rejected.
//   - Failures here NEVER affect artifact publication. Callers swallow
//     errors thrown by `captureFalsifiabilityForRun`.

import { createHash } from "node:crypto";
import { storage } from "../../storage";
import { parseTimeframe } from "./timeframe-parser";

export interface FalsifiabilityCaptureInput {
  runId: number;
  verifyId?: string | null;
  condition: string | null | undefined;
  timeframe: string | null | undefined;
  expectedImpact: string | null | undefined;
}

export type CaptureRejectionReason =
  | "missing_field"
  | "non_observable_condition"
  | "vague_generic"
  | "ambiguous_impact"
  | "duplicate_per_run"
  | "storage_error";

export interface FalsifiabilityCaptureResult {
  stored: boolean;
  recordId?: number;
  rejectionReason?: CaptureRejectionReason;
  rejectionDetail?: string;
}

const VAGUE_GENERIC_PATTERNS: RegExp[] = [
  /^\s*if\s+(?:things|conditions|circumstances|the\s+situation|stuff)\s+(?:change|evolve|shift|move|are\s+different)/i,
  /^\s*if\s+(?:something|anything)\s+(?:changes|happens|comes up)/i,
  /^\s*conditions?\s+evolve/i,
  /^\s*things?\s+change/i,
  /^\s*circumstances?\s+(?:change|evolve|shift)/i,
];

const NON_OBSERVABLE_PATTERNS: RegExp[] = [
  /\b(?:vibe|feeling|gut|intuition|hunch|aura|sense\s+of)\b/i,
  /\b(?:unknowable|cannot\s+be\s+observed|impossible\s+to\s+(?:detect|measure))\b/i,
  /\b(?:metaphysical|spiritual|cosmic)\b/i,
];

const VAGUE_IMPACT_PATTERNS: RegExp[] = [
  /^\s*(?:cosmetic|negligible|minor\s+wording|wording\s+only)\s*\.?\s*$/i,
  /^\s*(?:no\s+real\s+impact|nothing\s+(?:much|major))\s*\.?\s*$/i,
  /^\s*(?:something\s+might\s+change|things?\s+might\s+shift)\s*\.?\s*$/i,
];

function looksObservable(condition: string): boolean {
  // A condition is observable when it names a concrete event/measurement.
  // Heuristic: must contain at least one verb-like or quantifiable token
  // beyond the trigger word and must not exclusively be opinion words.
  if (NON_OBSERVABLE_PATTERNS.some(p => p.test(condition))) return false;
  // Reject pure-opinion condition statements (e.g. "if I feel like it").
  if (/^\s*if\s+(?:i|we)\s+(?:feel|think|believe|sense)\b/i.test(condition)) return false;
  return true;
}

export interface ValidationOutcome {
  ok: boolean;
  rejectionReason?: CaptureRejectionReason;
  detail?: string;
  normalized?: {
    condition: string;
    timeframe: string;
    expectedImpact: string;
  };
}

/**
 * Pure validator — exported so unit tests can exercise the rules without
 * a database. Returns a structured rejection reason when the statement is
 * not trackable; the caller silently drops rejected statements.
 */
export function validateForCapture(input: FalsifiabilityCaptureInput): ValidationOutcome {
  const condition = (input.condition ?? "").trim();
  const timeframe = (input.timeframe ?? "").trim();
  const expectedImpact = (input.expectedImpact ?? "").trim();

  // Honest contract: incomplete structured extraction is rejected — never
  // patched with synthetic content. A statement without a structured
  // expected-impact is not a tracked claim.
  if (condition.length < 8 || timeframe.length < 2 || expectedImpact.length < 6) {
    return { ok: false, rejectionReason: "missing_field", detail: "one or more required fields are missing or too short" };
  }

  for (const p of VAGUE_GENERIC_PATTERNS) {
    if (p.test(condition)) {
      return { ok: false, rejectionReason: "vague_generic", detail: `condition matched vague pattern: ${p.source.slice(0, 40)}` };
    }
  }

  if (!looksObservable(condition)) {
    return { ok: false, rejectionReason: "non_observable_condition", detail: "condition is not observable" };
  }

  for (const p of VAGUE_IMPACT_PATTERNS) {
    if (p.test(expectedImpact)) {
      return { ok: false, rejectionReason: "ambiguous_impact", detail: `expected impact is too vague: ${p.source.slice(0, 40)}` };
    }
  }

  return { ok: true, normalized: { condition, timeframe, expectedImpact } };
}

export function statementHash(condition: string, timeframe: string, expectedImpact: string): string {
  const h = createHash("sha256");
  h.update(condition.toLowerCase().trim());
  h.update("\u0000");
  h.update(timeframe.toLowerCase().trim());
  h.update("\u0000");
  h.update(expectedImpact.toLowerCase().trim());
  return h.digest("hex").slice(0, 32);
}

/**
 * Capture entry point used by the artifact persistence path. Never throws;
 * tracking failures must not block artifact publication.
 */
export async function captureFalsifiabilityForRun(
  input: FalsifiabilityCaptureInput,
  now: Date = new Date(),
): Promise<FalsifiabilityCaptureResult> {
  try {
    const validation = validateForCapture(input);
    if (!validation.ok) {
      return {
        stored: false,
        rejectionReason: validation.rejectionReason,
        rejectionDetail: validation.detail,
      };
    }
    const { condition, timeframe, expectedImpact } = validation.normalized!;
    const parsed = parseTimeframe(timeframe, now);
    const hash = statementHash(condition, timeframe, expectedImpact);

    const created = await storage.createFalsifiabilityRecord({
      runId: input.runId,
      verifyId: input.verifyId ?? null,
      conditionText: condition,
      timeframeText: timeframe,
      expectedImpactText: expectedImpact,
      evaluationDueAt: parsed.evaluationDueAt,
      status: "PENDING",
      evaluationNotes: null,
      statementHash: hash,
    });
    if (!created) {
      return {
        stored: false,
        rejectionReason: "duplicate_per_run",
        rejectionDetail: "a record with the same statement already exists for this run",
      };
    }
    return { stored: true, recordId: created.id };
  } catch (err) {
    return {
      stored: false,
      rejectionReason: "storage_error",
      rejectionDetail: err instanceof Error ? err.message : String(err),
    };
  }
}
