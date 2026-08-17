/**
 * Task #2439 — Phase A + D: Benchmark answer selection and resolveCleanPublicAnswer tests.
 *
 * Covers:
 *   - selectBestAnswer: first usable candidate wins
 *   - selectBestAnswer: null/empty/whitespace-only candidates rejected
 *   - selectBestAnswer: correct hash, source, rejected list
 *   - selectBestAnswer: empty candidates returns null result
 *   - resolveCleanPublicAnswer: step-1 (resolutionApplied) wins
 *   - resolveCleanPublicAnswer: falls back through answer -> synthesizedOutput
 *   - resolveCleanPublicAnswer: scaffold leak triggers rejection and next candidate
 *   - resolveCleanPublicAnswer: all rejected returns null
 *   - generateRunId: format and uniqueness
 *   - sha256Hex: deterministic and consistent with provenance.ts sha256
 *
 * Imports from server/lib/ (accessible to vitest) rather than scripts/ (not
 * in tsconfig include and not resolvable by the vitest/esbuild worker).
 */

import { describe, it, expect } from "vitest";
import {
  selectBestAnswer,
  generateRunId,
  sha256Hex,
  atomicWriteJson,
} from "../../server/lib/benchmark-utils";
import { resolveCleanPublicAnswer } from "../../server/lib/runtime/final-answer-resolver";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";

// --- selectBestAnswer --------------------------------------------------------

describe("selectBestAnswer", () => {
  it("selects the first non-empty candidate", () => {
    const result = selectBestAnswer([
      { text: "First answer", source: "delivered" },
      { text: "Second answer", source: "output" },
    ]);
    expect(result.text).toBe("First answer");
    expect(result.source).toBe("delivered");
    expect(result.isCleanPublic).toBe(true);
    expect(result.isScoreable).toBe(true);
    expect(result.rejected).toHaveLength(0);
  });

  it("skips null candidates and selects the next usable one", () => {
    const result = selectBestAnswer([
      { text: null, source: "delivered" },
      { text: "Fallback", source: "output" },
    ]);
    expect(result.text).toBe("Fallback");
    expect(result.source).toBe("output");
    expect(result.rejected).toContain("delivered");
  });

  it("skips empty-string candidates", () => {
    const result = selectBestAnswer([
      { text: "", source: "empty" },
      { text: "   ", source: "whitespace" },
      { text: "Real answer", source: "real" },
    ]);
    expect(result.text).toBe("Real answer");
    expect(result.source).toBe("real");
    expect(result.rejected).toEqual(["empty", "whitespace"]);
  });

  it("returns null result when all candidates are unusable", () => {
    const result = selectBestAnswer([
      { text: null, source: "a" },
      { text: undefined, source: "b" },
      { text: "   ", source: "c" },
    ]);
    expect(result.text).toBeNull();
    expect(result.source).toBe("");
    expect(result.hash).toBeNull();
    expect(result.isCleanPublic).toBe(false);
    expect(result.isScoreable).toBe(false);
    expect(result.rejected).toEqual(["a", "b", "c"]);
  });

  it("returns null result when candidate list is empty", () => {
    const result = selectBestAnswer([]);
    expect(result.text).toBeNull();
    expect(result.isCleanPublic).toBe(false);
  });

  it("computes a non-null hash for the selected text", () => {
    const result = selectBestAnswer([{ text: "Hello world", source: "test" }]);
    expect(result.hash).toBeTruthy();
    expect(typeof result.hash).toBe("string");
    expect(result.hash!.length).toBe(64);
  });

  it("hash is deterministic for the same text", () => {
    const r1 = selectBestAnswer([{ text: "Same text", source: "a" }]);
    const r2 = selectBestAnswer([{ text: "Same text", source: "b" }]);
    expect(r1.hash).toBe(r2.hash);
  });

  it("hash differs for different texts", () => {
    const r1 = selectBestAnswer([{ text: "Text A", source: "a" }]);
    const r2 = selectBestAnswer([{ text: "Text B", source: "b" }]);
    expect(r1.hash).not.toBe(r2.hash);
  });
});

// --- sha256Hex ---------------------------------------------------------------

describe("sha256Hex", () => {
  it("returns a 64-character hex string", () => {
    const hash = sha256Hex("hello");
    expect(hash).toHaveLength(64);
    expect(/^[0-9a-f]{64}$/.test(hash)).toBe(true);
  });

  it("is deterministic", () => {
    expect(sha256Hex("same input")).toBe(sha256Hex("same input"));
  });

  it("differs for different inputs", () => {
    expect(sha256Hex("input A")).not.toBe(sha256Hex("input B"));
  });

  it("matches known SHA-256 of empty string", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
});

// --- generateRunId -----------------------------------------------------------

describe("generateRunId", () => {
  it("returns a string matching the expected format", () => {
    const id = generateRunId();
    // Format: "run-YYYYMMDDTHHMMSS-rrrrrrr" where timestamp is 8+T+6 = 15 chars total
    expect(id).toMatch(/^run-\d{8}T\d{6}-[0-9a-f]{6}$/);
  });

  it("generates unique IDs on repeated calls", () => {
    const ids = new Set(Array.from({ length: 20 }, () => generateRunId()));
    expect(ids.size).toBeGreaterThan(15);
  });
});

// --- atomicWriteJson ---------------------------------------------------------

describe("atomicWriteJson", () => {
  it("writes JSON that can be read back", () => {
    const tmpDir = os.tmpdir();
    const filePath = path.join(tmpDir, `atomic-test-${Date.now()}.json`);
    const data = { hello: "world", n: 42 };
    atomicWriteJson(filePath, data);
    const readBack = JSON.parse(fs.readFileSync(filePath, "utf8"));
    expect(readBack).toEqual(data);
    fs.unlinkSync(filePath);
  });

  it("creates parent directories if missing", () => {
    const tmpDir = path.join(os.tmpdir(), `atomic-test-dir-${Date.now()}`, "nested");
    const filePath = path.join(tmpDir, "out.json");
    atomicWriteJson(filePath, { ok: true });
    expect(fs.existsSync(filePath)).toBe(true);
    fs.rmSync(path.dirname(tmpDir), { recursive: true });
  });
});

// --- resolveCleanPublicAnswer ------------------------------------------------

describe("resolveCleanPublicAnswer", () => {
  it("returns null for null publicResponse", () => {
    const result = resolveCleanPublicAnswer(null);
    expect(result.text).toBeNull();
    expect(result.source).toBe("no_public_response");
    expect(result.scaffoldLeakFound).toBe(false);
  });

  it("step 1: prefers presentation.resolvedPublicAnswer when resolutionApplied", () => {
    const result = resolveCleanPublicAnswer({
      answer: "fallback answer",
      presentation: {
        resolutionApplied: true,
        resolvedPublicAnswer: "resolved answer",
      },
    });
    expect(result.text).toBe("resolved answer");
    expect(result.source).toBe("presentation.resolvedPublicAnswer");
    expect(result.scaffoldLeakFound).toBe(false);
  });

  it("step 1 skipped when resolutionApplied is false", () => {
    const result = resolveCleanPublicAnswer({
      answer: "top-level answer",
      presentation: {
        resolutionApplied: false,
        resolvedPublicAnswer: "should not be selected",
      },
    });
    expect(result.text).toBe("top-level answer");
    expect(result.source).toBe("answer");
  });

  it("step 2: falls back to answer when resolvedPublicAnswer is absent", () => {
    const result = resolveCleanPublicAnswer({
      answer: "direct answer",
      synthesizedOutput: "synthesized",
    });
    expect(result.text).toBe("direct answer");
    expect(result.source).toBe("answer");
  });

  it("step 3: falls back to synthesizedOutput when answer is absent", () => {
    const result = resolveCleanPublicAnswer({
      synthesizedOutput: "synthesized output text",
    });
    expect(result.text).toBe("synthesized output text");
    expect(result.source).toBe("synthesizedOutput");
  });

  it("step 4: rejects null/empty candidates and returns all_candidates_rejected", () => {
    const result = resolveCleanPublicAnswer({
      answer: null,
      synthesizedOutput: "   ",
    });
    expect(result.text).toBeNull();
    expect(result.source).toBe("all_candidates_rejected");
  });

  it("step 5: rejects candidates containing scaffold leak and tries next", () => {
    // "All Blocks Executed" is confirmed in SCAFFOLD_LEAK_STRINGS in final-answer-resolver.ts
    const result = resolveCleanPublicAnswer({
      answer: "All Blocks Executed - analysis complete.",
      synthesizedOutput: "Clean synthesized output without scaffold.",
    });
    expect(result.scaffoldLeakFound).toBe(true);
    expect(result.text).toBe("Clean synthesized output without scaffold.");
    expect(result.source).toBe("synthesizedOutput");
  });

  it("returns all_candidates_rejected when all have scaffold leak", () => {
    // "Blocks Executed" and "Completion Percentage" are both in SCAFFOLD_LEAK_STRINGS
    const result = resolveCleanPublicAnswer({
      answer: "Blocks Executed - all analytical blocks complete",
      synthesizedOutput: "Completion Percentage: 100%",
    });
    expect(result.text).toBeNull();
    expect(result.scaffoldLeakFound).toBe(true);
    expect(result.source).toBe("all_candidates_rejected");
  });
});
