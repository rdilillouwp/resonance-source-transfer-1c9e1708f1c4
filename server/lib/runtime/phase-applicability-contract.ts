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
export const COGNITIVE_APPLICABILITIES = [
  "applicable", "inapplicable", "uncertain",
] as const;
export type CognitiveApplicability = (typeof COGNITIVE_APPLICABILITIES)[number];
export const COGNITIVE_MATERIALITIES = [
  "none", "low", "medium", "high",
] as const;
export type CognitiveMateriality = (typeof COGNITIVE_MATERIALITIES)[number];

const COGNITIVE_DIMENSION_SET = new Set<string>(COGNITIVE_DIMENSIONS);
export const KNOWN_REQUESTABLE_PHASE_IDS = [
  "phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6",
  "phase_7", "phase_8", "phase_9", "phase_9b", "phase_10", "phase_11",
  "phase_12", "phase_13", "phase_14", "phase_15", "phase_15b", "phase_16",
  "phase_17", "phase_18", "phase_19", "phase_20", "phase_21", "phase_22",
  "phase_23", "phase_24",
  "psych_1", "psych_2", "psych_3", "psych_4", "psych_5",
  "psych_6", "psych_7", "psych_8", "psych_9", "psych_10",
] as const;
const KNOWN_REQUESTABLE_PHASE_ID_SET = new Set<string>(KNOWN_REQUESTABLE_PHASE_IDS);

export const PHASE_APPLICABILITY_CONTRACT = {
  dimensions: COGNITIVE_DIMENSIONS,
  requestedPhaseIds: KNOWN_REQUESTABLE_PHASE_IDS,
  limits: {
    phaseOutputChars: 120_000,
    rationaleChars: 2_000,
    evidenceChars: 1_000,
    evidenceItems: 8,
    dimensions: COGNITIVE_DIMENSIONS.length,
    requestedPhases: 6,
  },
} as const;

const MAX_PHASE_OUTPUT_CHARS = PHASE_APPLICABILITY_CONTRACT.limits.phaseOutputChars;
const MAX_RATIONALE_CHARS = PHASE_APPLICABILITY_CONTRACT.limits.rationaleChars;
const MAX_EVIDENCE_CHARS = PHASE_APPLICABILITY_CONTRACT.limits.evidenceChars;
const MAX_DIMENSIONS = PHASE_APPLICABILITY_CONTRACT.limits.dimensions;
const MAX_REQUESTED_PHASES = PHASE_APPLICABILITY_CONTRACT.limits.requestedPhases;

const availableAssessmentSchema = z.object({
  status: z.literal("available"),
  dimensions: z.array(z.object({
    dimension: z.enum(COGNITIVE_DIMENSIONS),
    applicability: z.enum(COGNITIVE_APPLICABILITIES),
    materiality: z.enum(COGNITIVE_MATERIALITIES),
    rationale: z.string().trim().min(1).max(MAX_RATIONALE_CHARS),
    evidence: z.array(z.string().trim().min(1).max(MAX_EVIDENCE_CHARS))
      .max(PHASE_APPLICABILITY_CONTRACT.limits.evidenceItems),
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
        message: "DUPLICATE_DIMENSION: Each cognitive dimension may appear only once",
      });
    }
    dimensions.add(finding.dimension);

    const requestedPhaseIds = new Set<string>();
    finding.requestedPhaseIds.forEach((phaseId, phaseIndex) => {
      if (requestedPhaseIds.has(phaseId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cognitiveAssessment", "dimensions", index, "requestedPhaseIds", phaseIndex],
          message: "DUPLICATE_PHASE_ID: Requested phase IDs must be unique",
        });
      }
      requestedPhaseIds.add(phaseId);

      if (!KNOWN_REQUESTABLE_PHASE_ID_SET.has(phaseId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cognitiveAssessment", "dimensions", index, "requestedPhaseIds", phaseIndex],
          message: "UNKNOWN_PHASE_ID: Requested phase ID is not in the runtime allowlist",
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
        message: "PHASE_REQUEST_REQUIRES_MATERIAL_APPLICABILITY: Downstream phase requests require applicable medium/high materiality",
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

export type CognitiveContractFailureCategory =
  | "malformed_json"
  | "missing_envelope"
  | "shape"
  | "vocabulary"
  | "duplicate"
  | "cross_field";

export interface CognitiveContractIssue {
  category: CognitiveContractFailureCategory;
  code: string;
  path: string;
  message: string;
  actual?: string | number | boolean | null;
}

export type PhaseApplicabilityParseResult =
  | { ok: true; envelope: PhaseApplicabilityEnvelope }
  | {
      ok: false;
      code: "MALFORMED_ENVELOPE" | "MISSING_ENVELOPE" | "INVALID_ENVELOPE";
      message: string;
      issues: CognitiveContractIssue[];
      candidate?: {
        phaseOutput?: string;
        cognitiveAssessment?: unknown;
      };
    };

const MAX_CONTRACT_ISSUES = 12;

function safeIssueValue(value: unknown): CognitiveContractIssue["actual"] | undefined {
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") {
    return `<redacted-string:${Math.min(value.length, 9_999)}-chars>`;
  }
  return undefined;
}

function issuePath(path: PropertyKey[]): string {
  if (path.length === 0) return "$";
  return path.reduce<string>((result, segment) => (
    typeof segment === "number"
      ? `${result}[${segment}]`
      : `${result}.${String(segment)}`
  ), "$");
}

function readPath(value: unknown, path: PropertyKey[]): unknown {
  let cursor = value;
  for (const segment of path) {
    if (cursor === null || typeof cursor !== "object") return undefined;
    cursor = (cursor as Record<PropertyKey, unknown>)[segment];
  }
  return cursor;
}

function contractIssue(
  category: CognitiveContractFailureCategory,
  code: string,
  path: string,
  message: string,
  actual?: unknown,
): CognitiveContractIssue {
  const safeActual = safeIssueValue(actual);
  return {
    category,
    code,
    path,
    message: message.slice(0, 180),
    ...(safeActual !== undefined ? { actual: safeActual } : {}),
  };
}

function classifyZodIssue(zodIssue: z.ZodIssue): CognitiveContractFailureCategory {
  if (zodIssue.code === "invalid_enum_value" || zodIssue.code === "invalid_literal") {
    return "vocabulary";
  }
  if (zodIssue.code === "custom" && /only once|unique/i.test(zodIssue.message)) return "duplicate";
  if (zodIssue.code === "custom") return "cross_field";
  return "shape";
}

function structuredZodIssues(error: z.ZodError, parsed: unknown): CognitiveContractIssue[] {
  return error.issues.slice(0, MAX_CONTRACT_ISSUES).map((zodIssue) => {
    const messageParts = zodIssue.message.match(/^([A-Z][A-Z0-9_]+):\s*(.+)$/);
    return contractIssue(
      classifyZodIssue(zodIssue),
      messageParts?.[1] ?? `ZOD_${zodIssue.code.toUpperCase()}`,
      issuePath(zodIssue.path),
      messageParts?.[2] ?? zodIssue.message,
      readPath(parsed, zodIssue.path),
    );
  });
}

export function parsePhaseApplicabilityEnvelope(value: unknown): PhaseApplicabilityParseResult {
  if (typeof value !== "string" || value.trim().length === 0) {
    return {
      ok: false,
      code: "MISSING_ENVELOPE",
      message: "Phase response envelope is empty",
      issues: [contractIssue(
        "missing_envelope",
        "ENVELOPE_MISSING",
        "$",
        "Return the required phaseOutput and cognitiveAssessment envelope",
      )],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return {
      ok: false,
      code: "MALFORMED_ENVELOPE",
      message: "Phase response envelope is not valid JSON",
      issues: [contractIssue(
        "malformed_json",
        "JSON_PARSE_ERROR",
        "$",
        "Return one syntactically valid JSON object",
      )],
    };
  }

  const result = phaseApplicabilityEnvelopeSchema.safeParse(parsed);
  if (!result.success) {
    const parsedRecord = parsed !== null && typeof parsed === "object"
      ? parsed as Record<string, unknown>
      : null;
    return {
      ok: false,
      code: "INVALID_ENVELOPE",
      message: "Phase response envelope failed the cognitive assessment contract",
      issues: structuredZodIssues(result.error, parsed),
      ...(parsedRecord ? {
        candidate: {
          ...(typeof parsedRecord.phaseOutput === "string"
            ? { phaseOutput: parsedRecord.phaseOutput }
            : {}),
          ...("cognitiveAssessment" in parsedRecord
            ? { cognitiveAssessment: parsedRecord.cognitiveAssessment }
            : {}),
        },
      } : {}),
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
                    applicability: { type: "string", enum: [...COGNITIVE_APPLICABILITIES] },
                    materiality: { type: "string", enum: [...COGNITIVE_MATERIALITIES] },
                    rationale: { type: "string", minLength: 1, maxLength: MAX_RATIONALE_CHARS },
                    evidence: {
                      type: "array",
                      maxItems: PHASE_APPLICABILITY_CONTRACT.limits.evidenceItems,
                      items: { type: "string", minLength: 1, maxLength: MAX_EVIDENCE_CHARS },
                    },
                    requestedPhaseIds: {
                      type: "array",
                      maxItems: MAX_REQUESTED_PHASES,
                      items: {
                        type: "string",
                        enum: [...KNOWN_REQUESTABLE_PHASE_IDS],
                      },
                    },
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
