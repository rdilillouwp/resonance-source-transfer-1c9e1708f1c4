import { ADMIN_ONLY_FIELDS, ADMIN_LEAK_PATTERNS, PUBLIC_DECISION_DTO_FIELDS } from "./public-dto";

export class PublicSerializerBoundaryViolation extends Error {
  public readonly errorState = "PUBLIC_SERIALIZER_BOUNDARY_VIOLATION";
  constructor(message: string) {
    super(message);
    this.name = "PublicSerializerBoundaryViolation";
  }
}

export class AdminDataLeakDetected extends Error {
  public readonly errorState = "ADMIN_DATA_LEAK_DETECTED";
  constructor(message: string) {
    super(message);
    this.name = "AdminDataLeakDetected";
  }
}

export class SynthesisAdminLeak extends Error {
  public readonly errorState = "SYNTHESIS_ADMIN_LEAK";
  constructor(message: string) {
    super(message);
    this.name = "SynthesisAdminLeak";
  }
}

export function validatePublicSerializerBoundaryDeep(
  input: unknown,
  path: string = ""
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (input === null || input === undefined) {
    if (path === "") {
      errors.push("Public serializer received null/undefined input");
    }
    return { valid: errors.length === 0, errors };
  }

  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i++) {
      const result = validatePublicSerializerBoundaryDeep(input[i], `${path}[${i}]`);
      errors.push(...result.errors);
    }
    return { valid: errors.length === 0, errors };
  }

  if (typeof input === "object") {
    const obj = input as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      const fullPath = path ? `${path}.${key}` : key;
      if (ADMIN_ONLY_FIELDS.includes(key)) {
        errors.push(`Forbidden admin field found at ${fullPath}`);
      }
      const result = validatePublicSerializerBoundaryDeep(obj[key], fullPath);
      errors.push(...result.errors);
    }
  }

  return { valid: errors.length === 0, errors };
}

export function validatePublicSerializerBoundaryStrict(
  input: unknown
): void {
  const result = validatePublicSerializerBoundaryDeep(input);
  if (!result.valid) {
    const msg = `PUBLIC_SERIALIZER_BOUNDARY_VIOLATION: ${result.errors.join("; ")}`;
    console.error(`[BOUNDARY-VALIDATOR] ${msg}`);
    throw new PublicSerializerBoundaryViolation(msg);
  }
}

export function validatePublicDecisionAllowlist(
  input: unknown
): void {
  if (input === null || input === undefined) return;
  if (typeof input !== "object" || Array.isArray(input)) return;

  const obj = input as Record<string, unknown>;
  const errors: string[] = [];

  for (const key of Object.keys(obj)) {
    if (!PUBLIC_DECISION_DTO_FIELDS.includes(key)) {
      errors.push(`Unknown field "${key}" in public decision output (not in allowlist)`);
    }
  }

  if (errors.length > 0) {
    const msg = `PUBLIC_SERIALIZER_BOUNDARY_VIOLATION: ${errors.join("; ")}`;
    console.error(`[ALLOWLIST-VALIDATOR] ${msg}`);
    throw new PublicSerializerBoundaryViolation(msg);
  }
}

export function validateNoAdminLeak(serializedJson: string): void {
  for (const pattern of ADMIN_LEAK_PATTERNS) {
    pattern.lastIndex = 0;
    const match = pattern.exec(serializedJson);
    if (match) {
      const msg = `ADMIN_DATA_LEAK_DETECTED: Pattern "${pattern.source}" matched "${match[0]}" in serialized output`;
      console.error(`[LEAK-KILLSWITCH] ${msg}`);
      throw new AdminDataLeakDetected(msg);
    }
  }
}

export function validateSynthesisInputGuard(input: unknown, path: string = ""): void {
  if (input === null || input === undefined) return;

  if (Array.isArray(input)) {
    if (isValidatorResultsArray(input)) {
      throw new SynthesisAdminLeak(`SYNTHESIS_ADMIN_LEAK: Validator results array detected at ${path || "root"}`);
    }
    if (isAuditLogArray(input)) {
      throw new SynthesisAdminLeak(`SYNTHESIS_ADMIN_LEAK: Audit log array detected at ${path || "root"}`);
    }
    for (let i = 0; i < input.length; i++) {
      validateSynthesisInputGuard(input[i], `${path}[${i}]`);
    }
    return;
  }

  if (typeof input === "object") {
    const obj = input as Record<string, unknown>;

    if ("admin" in obj) {
      throw new SynthesisAdminLeak(`SYNTHESIS_ADMIN_LEAK: Object branch named "admin" found at ${path || "root"}`);
    }

    if (isSelectionTraceObject(obj)) {
      throw new SynthesisAdminLeak(`SYNTHESIS_ADMIN_LEAK: Selection trace object detected at ${path || "root"}`);
    }

    if (isRuntimeTraceCollection(obj)) {
      throw new SynthesisAdminLeak(`SYNTHESIS_ADMIN_LEAK: Runtime trace collection detected at ${path || "root"}`);
    }

    if (isValidatorResultObject(obj)) {
      throw new SynthesisAdminLeak(`SYNTHESIS_ADMIN_LEAK: Validator result object detected at ${path || "root"}`);
    }

    if (isAuditLogObject(obj)) {
      throw new SynthesisAdminLeak(`SYNTHESIS_ADMIN_LEAK: Audit log object detected at ${path || "root"}`);
    }

    for (const key of Object.keys(obj)) {
      const fullPath = path ? `${path}.${key}` : key;
      if (key === "admin") {
        throw new SynthesisAdminLeak(`SYNTHESIS_ADMIN_LEAK: Branch "admin" found at ${fullPath}`);
      }
      validateSynthesisInputGuard(obj[key], fullPath);
    }
  }
}

function isValidatorResultsArray(arr: unknown[]): boolean {
  if (arr.length === 0) return false;
  const sample = arr[0];
  if (typeof sample !== "object" || sample === null) return false;
  const obj = sample as Record<string, unknown>;
  return ("valid" in obj && "errors" in obj) || ("ruleId" in obj && "ruleName" in obj);
}

function isAuditLogArray(arr: unknown[]): boolean {
  if (arr.length === 0) return false;
  const sample = arr[0];
  if (typeof sample !== "object" || sample === null) return false;
  const obj = sample as Record<string, unknown>;
  return ("action" in obj && "sessionId" in obj && ("details" in obj || "prompt" in obj));
}

function isSelectionTraceObject(obj: Record<string, unknown>): boolean {
  const traceKeys = ["candidates", "selectionReason", "crossValidationPassed", "dominant"];
  const matchCount = traceKeys.filter(k => k in obj).length;
  return matchCount >= 3;
}

function isRuntimeTraceCollection(obj: Record<string, unknown>): boolean {
  const traceKeys = ["phaseOutputs", "rawPhaseOutput", "repairLog", "overrideAuditTrail", "decisionState"];
  const matchCount = traceKeys.filter(k => k in obj).length;
  return matchCount >= 2;
}

function isValidatorResultObject(obj: Record<string, unknown>): boolean {
  return ("valid" in obj && "errors" in obj && typeof obj.valid === "boolean" && Array.isArray(obj.errors))
    || ("ruleId" in obj && "ruleName" in obj && "severity" in obj);
}

function isAuditLogObject(obj: Record<string, unknown>): boolean {
  return ("action" in obj && "sessionId" in obj && ("details" in obj || "prompt" in obj || "output" in obj));
}
