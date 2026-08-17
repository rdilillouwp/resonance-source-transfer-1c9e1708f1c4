import { validatePublicSerializerBoundaryDeep, validateNoAdminLeak, validateSynthesisInputGuard, PublicSerializerBoundaryViolation, AdminDataLeakDetected, SynthesisAdminLeak } from "../validators";

describe("validatePublicSerializerBoundaryDeep", () => {
  test("passes for clean objects", () => {
    const result = validatePublicSerializerBoundaryDeep({ decision: "yes", confidence: "High" });
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test("catches top-level forbidden fields", () => {
    const result = validatePublicSerializerBoundaryDeep({ decision: "yes", validatorResults: {} });
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes("validatorResults"))).toBe(true);
  });

  test("catches nested forbidden fields", () => {
    const result = validatePublicSerializerBoundaryDeep({ meta: { selectionTrace: [] } });
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes("meta.selectionTrace"))).toBe(true);
  });

  test("catches deeply nested forbidden fields in arrays", () => {
    const result = validatePublicSerializerBoundaryDeep({ items: [{ debug: { validatorResults: {} } }] });
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.includes("validatorResults"))).toBe(true);
  });

  test("fails on null input at root", () => {
    const result = validatePublicSerializerBoundaryDeep(null);
    expect(result.valid).toBe(false);
  });
});

describe("validateNoAdminLeak", () => {
  test("passes for clean JSON", () => {
    expect(() => validateNoAdminLeak('{"decision":"yes","confidence":"High"}')).not.toThrow();
  });

  test("detects admin field names in serialized JSON", () => {
    expect(() => validateNoAdminLeak('{"selectionTrace":[1,2,3]}')).toThrow(AdminDataLeakDetected);
  });

  test("detects internal patterns", () => {
    expect(() => validateNoAdminLeak('{"output":"phase_12 triggered repair"}')).toThrow(AdminDataLeakDetected);
  });

  test("detects GPT FAILURE string", () => {
    expect(() => validateNoAdminLeak('{"error":"GPT FAILURE occurred"}')).toThrow(AdminDataLeakDetected);
  });
});

describe("validateSynthesisInputGuard", () => {
  test("passes for clean synthesis input", () => {
    expect(() => validateSynthesisInputGuard({
      originalUserInput: "test",
      phaseOutputs: [{ phaseId: "p1", output: "result" }],
      standardOutput: "standard",
    })).not.toThrow();
  });

  test("rejects objects with admin branch", () => {
    expect(() => validateSynthesisInputGuard({
      admin: { secret: true },
      input: "test",
    })).toThrow(SynthesisAdminLeak);
  });

  test("rejects validator result arrays", () => {
    expect(() => validateSynthesisInputGuard({
      data: [{ valid: true, errors: [], ruleId: "r1", ruleName: "rule" }],
    })).toThrow(SynthesisAdminLeak);
  });

  test("rejects audit log arrays", () => {
    expect(() => validateSynthesisInputGuard({
      logs: [{ action: "test", sessionId: 1, details: {} }],
    })).toThrow(SynthesisAdminLeak);
  });

  test("rejects selection trace objects", () => {
    expect(() => validateSynthesisInputGuard({
      trace: { candidates: [], selectionReason: "test", crossValidationPassed: true, dominant: "x" },
    })).toThrow(SynthesisAdminLeak);
  });

  test("rejects runtime trace collections", () => {
    expect(() => validateSynthesisInputGuard({
      data: { phaseOutputs: [], rawPhaseOutput: "test" },
    })).toThrow(SynthesisAdminLeak);
  });
});

