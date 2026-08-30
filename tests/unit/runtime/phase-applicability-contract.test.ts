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
    const invalid = parsePhaseApplicabilityEnvelope(JSON.stringify({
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
    }));
    expect(invalid).toMatchObject({ ok: false, code: "INVALID_ENVELOPE" });
    if (!invalid.ok) {
      expect(invalid.candidate?.phaseOutput).toBe("text");
      expect(invalid.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({
          category: "vocabulary",
          path: "$.cognitiveAssessment.dimensions[0].dimension",
          actual: "<redacted-string:7-chars>",
        }),
      ]));
    }
  });

  it("returns bounded field-specific issues for duplicate and cross-field rules", () => {
    const parsed = parsePhaseApplicabilityEnvelope(JSON.stringify({
      phaseOutput: "Keep this valid phase output unchanged.",
      cognitiveAssessment: {
        status: "available",
        dimensions: [
          {
            dimension: "evidence",
            applicability: "applicable",
            materiality: "low",
            rationale: "Evidence matters.",
            evidence: ["claim"],
            requestedPhaseIds: ["phase_9b", "phase_9b"],
          },
          {
            dimension: "evidence",
            applicability: "inapplicable",
            materiality: "none",
            rationale: "Duplicate finding.",
            evidence: [],
            requestedPhaseIds: ["phase_1"],
          },
        ],
      },
    }));

    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.issues.length).toBeLessThanOrEqual(12);
      expect(parsed.candidate?.phaseOutput).toBe("Keep this valid phase output unchanged.");
      expect(parsed.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({ category: "duplicate", code: "DUPLICATE_PHASE_ID" }),
        expect.objectContaining({ category: "duplicate", code: "DUPLICATE_DIMENSION" }),
        expect.objectContaining({
          category: "cross_field",
          code: "PHASE_REQUEST_REQUIRES_MATERIAL_APPLICABILITY",
        }),
      ]));
    }
  });

  it("rejects an applicability-only violation without inventing a materiality error", () => {
    const parsed = parsePhaseApplicabilityEnvelope(JSON.stringify({
      phaseOutput: "The phase text remains valid.",
      cognitiveAssessment: {
        status: "available",
        dimensions: [{
          dimension: "evidence",
          applicability: "inapplicable",
          materiality: "high",
          rationale: "Evidence is not applicable to this prompt.",
          evidence: [],
          requestedPhaseIds: ["phase_9b"],
        }],
      },
    }));

    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.issues).toEqual([
        expect.objectContaining({
          category: "cross_field",
          code: "PHASE_REQUEST_REQUIRES_MATERIAL_APPLICABILITY",
          path: "$.cognitiveAssessment.dimensions[0].requestedPhaseIds",
        }),
      ]);
      expect(parsed.candidate?.phaseOutput).toBe("The phase text remains valid.");
    }
  });

  it("rejects a materiality-only violation without inventing an applicability error", () => {
    const parsed = parsePhaseApplicabilityEnvelope(JSON.stringify({
      phaseOutput: "The phase text remains valid.",
      cognitiveAssessment: {
        status: "available",
        dimensions: [{
          dimension: "evidence",
          applicability: "applicable",
          materiality: "low",
          rationale: "Evidence is relevant but not materially route-changing.",
          evidence: ["One bounded observation"],
          requestedPhaseIds: ["phase_9b"],
        }],
      },
    }));

    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.issues).toEqual([
        expect.objectContaining({
          category: "cross_field",
          code: "PHASE_REQUEST_REQUIRES_MATERIAL_APPLICABILITY",
          path: "$.cognitiveAssessment.dimensions[0].requestedPhaseIds",
        }),
      ]);
      expect(parsed.candidate?.phaseOutput).toBe("The phase text remains valid.");
    }
  });

  it("derives provider vocabulary and limits from the canonical contract", () => {
    const available = PHASE_APPLICABILITY_STRUCTURED_OUTPUT_SCHEMA.schema
      .properties.cognitiveAssessment.anyOf[0];
    const dimensionItem = available.properties.dimensions.items;
    expect(dimensionItem.properties.dimension.enum).toEqual([
      "psychological", "legal", "safety", "evidence",
      "decision", "confidence", "contextual", "deliverable",
    ]);
    expect(dimensionItem.properties.applicability.enum).toEqual([
      "applicable", "inapplicable", "uncertain",
    ]);
    expect(dimensionItem.properties.materiality.enum).toEqual([
      "none", "low", "medium", "high",
    ]);
    expect(dimensionItem.properties.evidence.maxItems).toBe(8);
    expect(dimensionItem.properties.requestedPhaseIds.items.enum).toContain("phase_9b");
    expect(dimensionItem.properties.requestedPhaseIds.items.enum).toContain("psych_10");
    expect(dimensionItem.properties.requestedPhaseIds.maxItems).toBe(6);
  });

  it("treats unavailable as explicit non-conclusion", () => {
    expect(unavailableCognitiveAssessment("PHASE_TIMEOUT")).toEqual({
      status: "unavailable",
      reasonCode: "PHASE_TIMEOUT",
      dimensions: [],
    });
  });
});