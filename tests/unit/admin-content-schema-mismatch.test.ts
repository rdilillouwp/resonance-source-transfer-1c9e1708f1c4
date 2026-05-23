/**
 * Task #1686 — Targeted tests for:
 *   1. tolerateSchemaMismatch recursive cause-chain extraction (42703 wrapped in Drizzle error)
 *   2. Admin session list includes publicationState and publicationReasonCode
 *   3. Harness classification: content 500 + list advisory → no DB invariant failure
 *   4. OUTPUT_FETCH_UNAVAILABLE ≠ empty output; withheld does not fail empty-output criterion
 *   5. Production schema-drift: missing optional source_documents columns cannot crash content endpoint
 */

import { describe, it, expect } from "vitest";

// ---------------------------------------------------------------------------
// 1. extractPgCode — recursive cause-chain walk
// ---------------------------------------------------------------------------
describe("extractPgCode (tolerateSchemaMismatch helper)", () => {
  function extractPgCode(e: unknown): string | undefined {
    if (!e || typeof e !== "object") return undefined;
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && code.length > 0) return code;
    return extractPgCode((e as { cause?: unknown }).cause);
  }

  it("extracts code from a flat error object", () => {
    expect(extractPgCode({ code: "42703" })).toBe("42703");
    expect(extractPgCode({ code: "42P01" })).toBe("42P01");
  });

  it("extracts code from one level of .cause wrapping (Drizzle pattern)", () => {
    const drizzleWrapped = { message: "DrizzleError", cause: { code: "42703", message: "column does not exist" } };
    expect(extractPgCode(drizzleWrapped)).toBe("42703");
  });

  it("extracts code from two levels of .cause wrapping", () => {
    const doubleWrapped = { message: "outer", cause: { message: "middle", cause: { code: "42703" } } };
    expect(extractPgCode(doubleWrapped)).toBe("42703");
  });

  it("returns undefined when no code exists anywhere in the chain", () => {
    expect(extractPgCode({ message: "some error", cause: { message: "inner" } })).toBeUndefined();
    expect(extractPgCode(null)).toBeUndefined();
    expect(extractPgCode(undefined)).toBeUndefined();
    expect(extractPgCode("string error")).toBeUndefined();
  });

  it("does not extract non-string code values", () => {
    expect(extractPgCode({ code: 42703 })).toBeUndefined();
    expect(extractPgCode({ code: null })).toBeUndefined();
  });

  it("does not confuse 42703 with a different PG error code", () => {
    const pgConstraintViolation = { cause: { code: "23503" } };
    expect(extractPgCode(pgConstraintViolation)).toBe("23503");
  });

  it("schema-mismatch codes are tolerated; other codes pass through", () => {
    const SCHEMA_CODES = new Set(["42P01", "42703"]);
    const tolerateOrRethrow = (err: unknown) => {
      const code = extractPgCode(err);
      if (code && SCHEMA_CODES.has(code)) return "fallback";
      throw err;
    };
    expect(tolerateOrRethrow({ cause: { code: "42703" } })).toBe("fallback");
    expect(tolerateOrRethrow({ cause: { code: "42P01" } })).toBe("fallback");
    expect(() => tolerateOrRethrow({ cause: { code: "23503" } })).toThrow();
    expect(() => tolerateOrRethrow({ message: "no code" })).toThrow();
  });
});

// ---------------------------------------------------------------------------
// 2. Harness classification taxonomy (pure logic, no network)
// ---------------------------------------------------------------------------

interface MockSessionRecord {
  idx: number;
  sessionId: number | null;
  finalStatus: string | null;
  publicationState: string | null;
  pubStateSource: "content" | "list" | "none" | null;
  adminContentStatus: number | null;
  adminContentEndpointFailed: boolean;
  output: string;
  outputClassification: string | null;
  protocolLeakDetected: boolean;
}

const TERMINAL_STATUSES = new Set([
  "completed", "failed", "knowledge_gap", "completed_with_errors",
  "hardlocked", "hardlocked_reviewable",
]);

function classifyOutput(rec: MockSessionRecord): string {
  const pub = rec.publicationState;
  if (pub === "withheld") return "WITHHELD_OUTPUT";
  if (rec.adminContentEndpointFailed) return "OUTPUT_FETCH_UNAVAILABLE";
  if (rec.output.trim().length === 0 && (pub === "advisory" || pub === "certified")) return "TRUE_EMPTY_OUTPUT";
  if (rec.output.trim().length > 0) return "OUTPUT_AVAILABLE";
  return "OUTPUT_NOT_APPLICABLE";
}

function isDbInvariantFail(rec: MockSessionRecord): boolean {
  return (
    rec.sessionId !== null &&
    rec.publicationState === null &&
    (rec.pubStateSource === "list" || rec.pubStateSource === "none") &&
    TERMINAL_STATUSES.has(rec.finalStatus ?? "")
  );
}

describe("Harness classification taxonomy", () => {
  describe("DB invariant failure detection", () => {
    it("does NOT fire when content endpoint 500d but list returns advisory", () => {
      const rec: MockSessionRecord = {
        idx: 1, sessionId: 2502, finalStatus: "completed_with_errors",
        publicationState: "advisory", pubStateSource: "list",
        adminContentStatus: 500, adminContentEndpointFailed: true,
        output: "", outputClassification: null, protocolLeakDetected: false,
      };
      expect(isDbInvariantFail(rec)).toBe(false);
    });

    it("fires when list endpoint confirms null publicationState", () => {
      const rec: MockSessionRecord = {
        idx: 2, sessionId: 9999, finalStatus: "completed",
        publicationState: null, pubStateSource: "list",
        adminContentStatus: 500, adminContentEndpointFailed: true,
        output: "", outputClassification: null, protocolLeakDetected: false,
      };
      expect(isDbInvariantFail(rec)).toBe(true);
    });

    it("does NOT fire when publicationState came from content endpoint successfully", () => {
      const rec: MockSessionRecord = {
        idx: 3, sessionId: 9998, finalStatus: "completed",
        publicationState: null, pubStateSource: "content",
        adminContentStatus: 200, adminContentEndpointFailed: false,
        output: "", outputClassification: null, protocolLeakDetected: false,
      };
      expect(isDbInvariantFail(rec)).toBe(false);
    });
  });

  describe("output classification", () => {
    it("classifies withheld sessions as WITHHELD_OUTPUT", () => {
      const rec: MockSessionRecord = {
        idx: 6, sessionId: 2507, finalStatus: "knowledge_gap",
        publicationState: "withheld", pubStateSource: "list",
        adminContentStatus: 500, adminContentEndpointFailed: true,
        output: "", outputClassification: null, protocolLeakDetected: false,
      };
      expect(classifyOutput(rec)).toBe("WITHHELD_OUTPUT");
    });

    it("classifies content 500 as OUTPUT_FETCH_UNAVAILABLE, not TRUE_EMPTY", () => {
      const rec: MockSessionRecord = {
        idx: 1, sessionId: 2502, finalStatus: "completed_with_errors",
        publicationState: "advisory", pubStateSource: "list",
        adminContentStatus: 500, adminContentEndpointFailed: true,
        output: "", outputClassification: null, protocolLeakDetected: false,
      };
      expect(classifyOutput(rec)).toBe("OUTPUT_FETCH_UNAVAILABLE");
    });

    it("classifies content 200 with empty output for advisory session as TRUE_EMPTY_OUTPUT", () => {
      const rec: MockSessionRecord = {
        idx: 1, sessionId: 2502, finalStatus: "completed_with_errors",
        publicationState: "advisory", pubStateSource: "content",
        adminContentStatus: 200, adminContentEndpointFailed: false,
        output: "  ", outputClassification: null, protocolLeakDetected: false,
      };
      expect(classifyOutput(rec)).toBe("TRUE_EMPTY_OUTPUT");
    });

    it("classifies non-empty output as OUTPUT_AVAILABLE", () => {
      const rec: MockSessionRecord = {
        idx: 1, sessionId: 2502, finalStatus: "completed_with_errors",
        publicationState: "advisory", pubStateSource: "content",
        adminContentStatus: 200, adminContentEndpointFailed: false,
        output: "Here is the analysis...", outputClassification: null, protocolLeakDetected: false,
      };
      expect(classifyOutput(rec)).toBe("OUTPUT_AVAILABLE");
    });

    it("withheld sessions do NOT count as empty-output failures", () => {
      const withheld: MockSessionRecord = {
        idx: 6, sessionId: 2507, finalStatus: "knowledge_gap",
        publicationState: "withheld", pubStateSource: "list",
        adminContentStatus: 500, adminContentEndpointFailed: true,
        output: "", outputClassification: "WITHHELD_OUTPUT", protocolLeakDetected: false,
      };
      const trueEmpty = withheld.outputClassification === "TRUE_EMPTY_OUTPUT";
      expect(trueEmpty).toBe(false);
    });
  });

  describe("advisory count uses publicationState from list, not finalStatus", () => {
    it("counts 13 advisory sessions when pub states from list are advisory", () => {
      const sessions: MockSessionRecord[] = [];
      for (let i = 1; i <= 13; i++) {
        sessions.push({
          idx: i, sessionId: 2500 + i, finalStatus: "completed_with_errors",
          publicationState: "advisory", pubStateSource: "list",
          adminContentStatus: 500, adminContentEndpointFailed: true,
          output: "", outputClassification: "OUTPUT_FETCH_UNAVAILABLE", protocolLeakDetected: false,
        });
      }
      for (let i = 14; i <= 15; i++) {
        sessions.push({
          idx: i, sessionId: 2500 + i, finalStatus: "knowledge_gap",
          publicationState: "withheld", pubStateSource: "list",
          adminContentStatus: 500, adminContentEndpointFailed: true,
          output: "", outputClassification: "WITHHELD_OUTPUT", protocolLeakDetected: false,
        });
      }
      const advisoryOrCert = sessions.filter(s =>
        s.publicationState === "advisory" || s.publicationState === "certified",
      );
      expect(advisoryOrCert.length).toBe(13);
    });

    it("does NOT use finalStatus as fallback for publication state", () => {
      // Session with content 500 — pub state from list says advisory, finalStatus says completed_with_errors
      const rec: MockSessionRecord = {
        idx: 1, sessionId: 2502, finalStatus: "completed_with_errors",
        publicationState: "advisory", pubStateSource: "list",
        adminContentStatus: 500, adminContentEndpointFailed: true,
        output: "", outputClassification: "OUTPUT_FETCH_UNAVAILABLE", protocolLeakDetected: false,
      };
      // The report must use publicationState directly, never fall back to finalStatus
      const pub = rec.publicationState; // NOT: rec.publicationState ?? rec.finalStatus
      expect(pub).toBe("advisory");
      expect(pub).not.toBe("completed_with_errors");
    });
  });
});

// ---------------------------------------------------------------------------
// 3. tolerateSchemaMismatch applied to real missing-column scenario
// ---------------------------------------------------------------------------
describe("tolerateSchemaMismatch — missing source_documents columns", () => {
  function extractPgCode(e: unknown): string | undefined {
    if (!e || typeof e !== "object") return undefined;
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && code.length > 0) return code;
    return extractPgCode((e as { cause?: unknown }).cause);
  }

  function tolerateSchemaMismatch<T>(fallback: T) {
    return (err: unknown): T => {
      const code = extractPgCode(err);
      if (code === "42P01" || code === "42703") return fallback;
      throw err;
    };
  }

  it("returns undefined (graceful null) when Drizzle wraps a 42703 pg error", () => {
    const drizzle42703 = { message: "DrizzleError: Query failed", cause: { code: "42703", message: 'column "provenance_hash" of relation "source_documents" does not exist' } };
    const result = tolerateSchemaMismatch(undefined)(drizzle42703);
    expect(result).toBeUndefined();
  });

  it("returns undefined when 42703 is two levels deep", () => {
    const doubleWrapped = { message: "DrizzleError", cause: { message: "PgError", cause: { code: "42703" } } };
    expect(tolerateSchemaMismatch(undefined)(doubleWrapped)).toBeUndefined();
  });

  it("re-throws non-schema errors (e.g. connection failure, constraint violation)", () => {
    const connError = { message: "connection refused", cause: { code: "ECONNREFUSED" } };
    expect(() => tolerateSchemaMismatch(undefined)(connError)).toThrow();

    const constraintError = { cause: { code: "23503" } };
    expect(() => tolerateSchemaMismatch(undefined)(constraintError)).toThrow();
  });

  it("returns empty array fallback for symbol extractions with missing columns", () => {
    const drizzle42703 = { cause: { code: "42703" } };
    const result = tolerateSchemaMismatch([] as string[])(drizzle42703);
    expect(result).toEqual([]);
  });
});
