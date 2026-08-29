import { z } from "zod";

export const COGNITIVE_DIMENSIONS = [
  "psychological",
  "legal",
  "safety",
  "evidence",
  "decision",
  "confidence",
  "contextual",
  "deliverable",
] as const;

export type CognitiveDimension = (typeof COGNITIVE_DIMENSIONS)[number];
export type CognitiveApplicability = "applicable" | "inapplicable" | "uncertain";
export type CognitiveMateriality = "none" | "low" | "medium" | "high";

const COGNITIVE_DIMENSION_SET = new Set<string>(COGNITIVE_DIMENSIONS);
const KNOWN_REQUESTABLE_PHASE_IDS = new Set([
  "phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6",
  "phase_7", "phase_8", "phase_9", "phase_9b", "phase_10", "phase_11",
  "phase_12", "phase_13", "phase_14", "phase_15", "phase_15b", "phase_16",
  "phase_17", "phase_18", "phase_19", "phase_20", "phase_21", "phase_22",
  "phase_23", "phase_24",
  "psych_1", "psych_2", "psych_3", "psych_4", "psych_5",
  "psych_6", "psych_7", "psych_8", "psych_9", "psych_10",
]);

const MAX_PHASE_OUTPUT_CHARS = 120_000;
const MAX_RATIONALE_CHARS = 2_000;
const MAX_EVIDENCE_CHARS = 1_000;
const MAX_DIMENSIONS = COGNITIVE_DIMENSIONS.length;
const MAX_REQUESTED_PHASES = 6;

const availableAssessmentSchema = z.object({
  status: z.literal("available"),
  dimensions: z.array(z.object({
    dimension: z.enum(COGNITIVE_DIMENSIONS),
    applicability: z.enum(["applicable", "inapplicable", "uncertain"]),
    materiality: z.enum(["none", "low", "medium", "high"]),
    rationale: z.string().trim().min(1).max(MAX_RATIONALE_CHARS),
    evidence: z.array(z.string().trim().min(1).max(MAX_EVIDENCE_CHARS)).max(8),
    requestedPhaseIds: z.array(z.string().trim().min(1).max(32)).max(MAX_REQUESTED_PHASES),
  }).strict()).min(1).max(MAX_DIMENSIONS),
}).strict();

const unavailableAssessmentSchema = z.object({
  status: z.literal("unavailable"),
  reasonCode: z.string().trim().min(1).max(80),
  dimensions: z.array(z.never()).max(0),
}).strict();

export const phaseCognitiveAssessmentSchema = z.discriminatedUnion("status", [
  availableAssessmentSchema,
  unavailableAssessmentSchema,
]);

export const phaseApplicabilityEnvelopeSchema = z.object({
  phaseOutput: z.string().max(MAX_PHASE_OUTPUT_CHARS),
  cognitiveAssessment: phaseCognitiveAssessmentSchema,
}).strict().superRefine((envelope, ctx) => {
  const assessment = envelope.cognitiveAssessment;
  if (assessment.status !== "available") return;

  const dimensions = new Set<string>();
  assessment.dimensions.forEach((finding, index) => {
    if (dimensions.has(finding.dimension)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cognitiveAssessment", "dimensions", index, "dimension"],
        message: "Each cognitive dimension may appear only once",
      });
    }
    dimensions.add(finding.dimension);

    const requestedPhaseIds = new Set<string>();
    finding.requestedPhaseIds.forEach((phaseId, phaseIndex) => {
      if (requestedPhaseIds.has(phaseId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cognitiveAssessment", "dimensions", index, "requestedPhaseIds", phaseIndex],
          message: "Requested phase IDs must be unique",
        });
      }
      requestedPhaseIds.add(phaseId);

      if (!KNOWN_REQUESTABLE_PHASE_IDS.has(phaseId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cognitiveAssessment", "dimensions", index, "requestedPhaseIds", phaseIndex],
          message: "Requested phase ID is not in the runtime allowlist",
        });
      }
    });

    if (
      finding.requestedPhaseIds.length > 0 &&
      (finding.applicability !== "applicable" ||
        (finding.materiality !== "medium" && finding.materiality !== "high"))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cognitiveAssessment", "dimensions", index, "requestedPhaseIds"],
        message: "Downstream phase requests require applicable medium/high materiality",
      });
    }
  });
});

export type PhaseCognitiveAssessment = z.infer<typeof phaseCognitiveAssessmentSchema>;
export type PhaseApplicabilityEnvelope = z.infer<typeof phaseApplicabilityEnvelopeSchema>;

export type CognitiveAssessmentUnavailableReason =
  | "PRE_PROVIDER_ABORT"
  | "PHASE_TIMEOUT"
  | "PROVIDER_FAILURE"
  | "CONTRACT_MALFORMED"
  | "CONTRACT_INVALID"
  | "DEGRADED_FALLBACK"
  | "NO_ATTEMPT";

export type PhaseApplicabilityParseResult =
  | { ok: true; envelope: PhaseApplicabilityEnvelope }
  | { ok: false; code: "MALFORMED_ENVELOPE" | "INVALID_ENVELOPE"; message: string };

export function parsePhaseApplicabilityEnvelope(value: unknown): PhaseApplicabilityParseResult {
  if (typeof value !== "string" || value.trim().length === 0) {
    return { ok: false, code: "MALFORMED_ENVELOPE", message: "Phase response envelope is empty" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return { ok: false, code: "MALFORMED_ENVELOPE", message: "Phase response envelope is not valid JSON" };
  }

  const result = phaseApplicabilityEnvelopeSchema.safeParse(parsed);
  if (!result.success) {
    return {
      ok: false,
      code: "INVALID_ENVELOPE",
      message: "Phase response envelope failed the cognitive assessment contract",
    };
  }
  return { ok: true, envelope: result.data };
}

export const PHASE_APPLICABILITY_STRUCTURED_OUTPUT_SCHEMA = {
  name: "phase_applicability_envelope",
  description: "The phase's normal analysis text and bounded cognitive applicability assessment.",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["phaseOutput", "cognitiveAssessment"],
    properties: {
      phaseOutput: { type: "string", maxLength: MAX_PHASE_OUTPUT_CHARS },
      cognitiveAssessment: {
        // OpenAI strict structured outputs reject `oneOf`. These branches are
        // still mutually exclusive because each requires a distinct status.
        anyOf: [
          {
            type: "object",
            additionalProperties: false,
            required: ["status", "dimensions"],
            properties: {
              status: { type: "string", const: "available" },
              dimensions: {
                type: "array",
                minItems: 1,
                maxItems: MAX_DIMENSIONS,
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["dimension", "applicability", "materiality", "rationale", "evidence", "requestedPhaseIds"],
                  properties: {
                    dimension: { type: "string", enum: [...COGNITIVE_DIMENSIONS] },
                    applicability: { type: "string", enum: ["applicable", "inapplicable", "uncertain"] },
                    materiality: { type: "string", enum: ["none", "low", "medium", "high"] },
                    rationale: { type: "string", minLength: 1, maxLength: MAX_RATIONALE_CHARS },
                    evidence: { type: "array", maxItems: 8, items: { type: "string", minLength: 1, maxLength: MAX_EVIDENCE_CHARS } },
                    requestedPhaseIds: { type: "array", maxItems: MAX_REQUESTED_PHASES, items: { type: "string", minLength: 1, maxLength: 32 } },
                  },
                },
              },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["status", "reasonCode", "dimensions"],
            properties: {
              status: { type: "string", const: "unavailable" },
              reasonCode: { type: "string", minLength: 1, maxLength: 80 },
              dimensions: { type: "array", maxItems: 0, items: { type: "string" } },
            },
          },
        ],
      },
    },
  },
} as const;

export function isCognitiveDimension(value: string): value is CognitiveDimension {
  return COGNITIVE_DIMENSION_SET.has(value);
}

/**
 * The only fabricated assessment shape permitted by the runtime.  It is an
 * explicit statement that the lens was unavailable, never a conclusion that
 * the lens was inapplicable.
 */
export function unavailableCognitiveAssessment(
  reasonCode: CognitiveAssessmentUnavailableReason,
): PhaseCognitiveAssessment {
  return { status: "unavailable", reasonCode, dimensions: [] };
}

/**
 * A malformed assessment is a semantic contract failure only for a required
 * phase. Optional/degraded paths still record an explicit unavailable result.
 */
export function requiresCognitiveAssessment(phaseId: string): boolean {
  return new Set([
    "phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6",
    "phase_9", "phase_9b", "phase_10", "phase_11",
    "phase_13", "phase_14", "phase_15", "phase_16", "phase_17", "phase_18",
    "phase_19", "phase_20", "phase_21", "phase_22", "phase_23",
  ]).has(phaseId);
}
