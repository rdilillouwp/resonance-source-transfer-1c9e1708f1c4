/**
 * Provider-facing request-contract guard.
 *
 * Invalid JSON Schema and other deterministic request-shape failures are
 * programming defects. They must be rejected before coalescing/provider
 * admission and must never be retried across models or providers.
 */
const JSON_SCHEMA_TYPES = new Set([
  "null", "boolean", "object", "array", "number", "string", "integer",
]);

export class InvalidProviderRequestContractError extends Error {
  readonly code = "INVALID_PROVIDER_REQUEST_CONTRACT";
  constructor(readonly schemaPath: string, detail: string) {
    super(`Invalid provider request contract at ${schemaPath}: ${detail}`);
    this.name = "InvalidProviderRequestContractError";
  }
}

export function assertValidProviderJsonSchema(schema: unknown, path = "$" ): void {
  if (typeof schema === "boolean") return;
  if (schema === null || typeof schema !== "object" || Array.isArray(schema)) {
    throw new InvalidProviderRequestContractError(path, "schema must be an object or boolean");
  }
  const node = schema as Record<string, unknown>;
  const type = node.type;
  if (typeof type === "string" && !JSON_SCHEMA_TYPES.has(type)) {
    throw new InvalidProviderRequestContractError(`${path}.type`, `unsupported JSON Schema type ${JSON.stringify(type)}`);
  }
  if (Array.isArray(type)) {
    type.forEach((entry, index) => {
      if (typeof entry !== "string" || !JSON_SCHEMA_TYPES.has(entry)) {
        throw new InvalidProviderRequestContractError(`${path}.type[${index}]`, `unsupported JSON Schema type ${JSON.stringify(entry)}`);
      }
    });
  } else if (type !== undefined && typeof type !== "string") {
    throw new InvalidProviderRequestContractError(`${path}.type`, "type must be a string or array of strings");
  }
  if ("const" in node && type === undefined) {
    throw new InvalidProviderRequestContractError(
      `${path}.type`,
      "schemas using const must declare an explicit type for provider strict mode",
    );
  }

  for (const keyword of ["properties", "$defs", "definitions", "patternProperties"] as const) {
    const children = node[keyword];
    if (children === undefined) continue;
    if (children === null || typeof children !== "object" || Array.isArray(children)) {
      throw new InvalidProviderRequestContractError(`${path}.${keyword}`, "must be an object");
    }
    for (const [key, child] of Object.entries(children as Record<string, unknown>)) {
      assertValidProviderJsonSchema(child, `${path}.${keyword}.${key}`);
    }
  }
  for (const keyword of ["items", "additionalProperties", "contains", "not", "if", "then", "else"] as const) {
    if (node[keyword] !== undefined) assertValidProviderJsonSchema(node[keyword], `${path}.${keyword}`);
  }
  for (const keyword of ["allOf", "anyOf", "oneOf", "prefixItems"] as const) {
    const children = node[keyword];
    if (children === undefined) continue;
    if (!Array.isArray(children)) {
      throw new InvalidProviderRequestContractError(`${path}.${keyword}`, "must be an array");
    }
    children.forEach((child, index) => assertValidProviderJsonSchema(child, `${path}.${keyword}[${index}]`));
  }
}

export function isDeterministicProviderRequestContractError(error: unknown): boolean {
  if (error instanceof InvalidProviderRequestContractError) return true;
  const candidate = error as { code?: unknown; type?: unknown; status?: unknown; message?: unknown } | null;
  const code = String(candidate?.code ?? candidate?.type ?? "").toLowerCase();
  const status = Number(candidate?.status ?? 0);
  const message = String(candidate?.message ?? (error instanceof Error ? error.message : error ?? "")).toLowerCase();
  if (["invalid_request_error", "invalid_json_schema", "response_format_invalid", "schema_validation_error"].includes(code)) {
    return true;
  }
  return (status === 400 || status === 422) && /(invalid|malformed|unsupported).{0,80}(json[ -]?schema|response_format|structured output)|(?:json[ -]?schema|response_format|structured output).{0,80}(invalid|malformed)/i.test(message);
}
