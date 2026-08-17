import { z } from "zod";

export const PhaseOutputSchema = z.object({
  blockExecutiveBrief: z.string().min(1, "blockExecutiveBrief must be non-empty"),
  blockCoreRead: z.string().min(1, "blockCoreRead must be non-empty"),
  blockFullAnalysis: z.string().min(1, "blockFullAnalysis must be non-empty"),
  blockConfidence: z.string().min(1, "blockConfidence must be non-empty"),
  blockDeepView: z.string().min(1, "blockDeepView must be non-empty"),
});

export type PhaseOutput = z.infer<typeof PhaseOutputSchema>;

// OpenAI strict-mode JSON Schema — additionalProperties: false, all fields required.
export const PHASE_OUTPUT_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    blockExecutiveBrief: {
      type: "string",
      description: "2-3 plain-English executive summary sentences: verdict, main driver, confidence posture",
    },
    blockCoreRead: {
      type: "string",
      description: "Core conclusions with labeled analytical fields (as specified in the prompt)",
    },
    blockFullAnalysis: {
      type: "string",
      description: "Full analytical content — substantive reasoning, non-redundant with Core Read",
    },
    blockConfidence: {
      type: "string",
      description: "Plain-language confidence and fragility statement, 2-4 sentences",
    },
    blockDeepView: {
      type: "string",
      description: "Extended depth: supporting evidence, additional context, edge cases",
    },
  },
  required: ["blockExecutiveBrief", "blockCoreRead", "blockFullAnalysis", "blockConfidence", "blockDeepView"],
  additionalProperties: false,
};

// Gemini responseSchema — same structure, no additionalProperties (not supported by Gemini).
export const PHASE_OUTPUT_GEMINI_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    blockExecutiveBrief: { type: "string" },
    blockCoreRead: { type: "string" },
    blockFullAnalysis: { type: "string" },
    blockConfidence: { type: "string" },
    blockDeepView: { type: "string" },
  },
  required: ["blockExecutiveBrief", "blockCoreRead", "blockFullAnalysis", "blockConfidence", "blockDeepView"],
};

// Anthropic tool definition for forced tool use.
export const PHASE_OUTPUT_ANTHROPIC_TOOL: Record<string, unknown> = {
  name: "emit_synthesis_output",
  description: "Emit the structured synthesis output with all five required sections. Call this tool with the analysis content for each section.",
  input_schema: {
    type: "object",
    properties: {
      blockExecutiveBrief: {
        type: "string",
        description: "2-3 plain-English executive summary sentences: verdict, main driver, confidence posture",
      },
      blockCoreRead: {
        type: "string",
        description: "Core conclusions with labeled analytical fields (as specified in the prompt)",
      },
      blockFullAnalysis: {
        type: "string",
        description: "Full analytical content — substantive reasoning, non-redundant with Core Read",
      },
      blockConfidence: {
        type: "string",
        description: "Plain-language confidence and fragility statement, 2-4 sentences",
      },
      blockDeepView: {
        type: "string",
        description: "Extended depth: supporting evidence, additional context, edge cases",
      },
    },
    required: ["blockExecutiveBrief", "blockCoreRead", "blockFullAnalysis", "blockConfidence", "blockDeepView"],
  },
};

// Reconstructs the canonical HTML comment block format from JSON fields.
// This is the serialization step that converts structured API output back to
// the format expected by all downstream consumers (resolver, artifact builder, etc.)
export function serializePhaseOutputToHtml(output: PhaseOutput): string {
  return [
    "<!-- BLOCK_EXECUTIVE_BRIEF -->",
    output.blockExecutiveBrief,
    "<!-- /BLOCK_EXECUTIVE_BRIEF -->",
    "<!-- BLOCK_CORE_READ -->",
    output.blockCoreRead,
    "<!-- /BLOCK_CORE_READ -->",
    "<!-- BLOCK_FULL_ANALYSIS -->",
    output.blockFullAnalysis,
    "<!-- /BLOCK_FULL_ANALYSIS -->",
    "<!-- BLOCK_CONFIDENCE -->",
    output.blockConfidence,
    "<!-- /BLOCK_CONFIDENCE -->",
    "<!-- BLOCK_DEEP_VIEW -->",
    output.blockDeepView,
    "<!-- /BLOCK_DEEP_VIEW -->",
  ].join("\n");
}

// Parses a JSON string from structured output mode and validates with Zod.
// This is the primary validation path that replaces regex-based parseCanonicalShell
// for synthesis calls that use JSON schema mode.
//
// Returns { valid: true, output, htmlOutput } on success, or { valid: false, reason } on failure.
// The htmlOutput field contains the canonical HTML block format reconstructed from JSON fields.
export function parsePhaseOutputJson(
  raw: string,
): { valid: true; output: PhaseOutput; htmlOutput: string } | { valid: false; reason: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { valid: false, reason: `JSON parse failed: ${e instanceof Error ? e.message : String(e)}` };
  }
  const result = PhaseOutputSchema.safeParse(parsed);
  if (!result.success) {
    const issues = result.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join("; ");
    return { valid: false, reason: `Zod validation failed: ${issues}` };
  }
  return {
    valid: true,
    output: result.data,
    htmlOutput: serializePhaseOutputToHtml(result.data),
  };
}
