import { describe, expect, it } from "vitest";
import {
  PHASE_APPLICABILITY_STRUCTURED_OUTPUT_SCHEMA,
  parsePhaseApplicabilityEnvelope,
  unavailableCognitiveAssessment,
} from "../../../server/lib/runtime/phase-applicability-contract";
import { assertValidProviderJsonSchema } from "../../../server/lib/runtime/provider-request-contract";

const validEnvelope = JSON.stringify({
  phaseOutput: "The original objective is addressed directly.",
  cognitiveAssessment: {
    status: "available",
    dimensions: [{
      dimension: "evidence",
      applicability: "applicable",
      materiality: "medium",
      rationale: "The answer depends on support for factual claims.",
      evidence: ["phase observation"],
      requestedPhaseIds: ["phase_9b"],
    }],
  },
});

function collectSchemaKeywords(value: unknown, keywords = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    value.forEach((entry) => collectSchemaKeywords(entry, keywords));
    return keywords;
  }
  if (!value || typeof value !== "object") return keywords;
  for (const [key, child] of Object.entries(value)) {
    keywords.add(key);
    collectSchemaKeywords(child, keywords);
  }
  return keywords;
}

function collectInvalidConstNodes(value: unknown, path = "schema", invalid: string[] = []): string[] {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => collectInvalidConstNodes(entry, `${path}[${index}]`, invalid));
    return invalid;
  }
  if (!value || typeof value !== "object") return invalid;
  const record = value as Record<string, unknown>;
  if ("const" in record && record.type !== "string") invalid.push(path);
  for (const [key, child] of Object.entries(record)) {
    collectInvalidConstNodes(child, `${path}.${key}`, invalid);
  }
  return invalid;
}

describe("phase applicability contract", () => {
  it("returns the unchanged normal phase text and a validated assessment", () => {
    const parsed = parsePhaseApplicabilityEnvelope(validEnvelope);
    expect(parsed).toEqual(expect.objectContaining({ ok: true }));
    if (parsed.ok) {
      expect(parsed.envelope.phaseOutput).toBe("The original objective is addressed directly.");
      expect(parsed.envelope.cognitiveAssessment.status).toBe("available");
    }
  });

  it("is provider-neutral strict JSON schema for OpenAI, Anthropic, and Gemini bridges", () => {
    expect(PHASE_APPLICABILITY_STRUCTURED_OUTPUT_SCHEMA.schema.additionalProperties).toBe(false);
    expect(PHASE_APPLICABILITY_STRUCTURED_OUTPUT_SCHEMA.name).toBe("phase_applicability_envelope");
    expect(PHASE_APPLICABILITY_STRUCTURED_OUTPUT_SCHEMA.schema.required).toEqual([
      "phaseOutput",
      "cognitiveAssessment",
    ]);
    const schemaKeywords = collectSchemaKeywords(
      PHASE_APPLICABILITY_STRUCTURED_OUTPUT_SCHEMA.schema,
    );
    expect(schemaKeywords).not.toContain("oneOf");
    expect(schemaKeywords).toContain("anyOf");
    expect(collectInvalidConstNodes(PHASE_APPLICABILITY_STRUCTURED_OUTPUT_SCHEMA.schema)).toEqual([]);
    expect(() => assertValidProviderJsonSchema(
      PHASE_APPLICABILITY_STRUCTURED_OUTPUT_SCHEMA.schema,
    )).not.toThrow();
  });

  it("rejects malformed envelopes, unknown dimensions, and illegal phase requests", () => {
    expect(parsePhaseApplicabilityEnvelope("{")).toMatchObject({
      ok: false,
      code: "MALFORMED_ENVELOPE",
    });
    expect(parsePhaseApplicabilityEnvelope(JSON.stringify({
      phaseOutput: "text",
      cognitiveAssessment: {
        status: "available",
        dimensions: [{
          dimension: "unknown",
          applicability: "applicable",
          materiality: "high",
          rationale: "x",
          evidence: ["x"],
          requestedPhaseIds: ["phase_999"],
        }],
      },
    }))).toMatchObject({ ok: false, code: "INVALID_ENVELOPE" });
  });

  it("treats unavailable as explicit non-conclusion", () => {
    expect(unavailableCognitiveAssessment("PHASE_TIMEOUT")).toEqual({
      status: "unavailable",
      reasonCode: "PHASE_TIMEOUT",
      dimensions: [],
    });
  });
});