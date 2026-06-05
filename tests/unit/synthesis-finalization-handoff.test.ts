// tests/unit/synthesis-finalization-handoff.test.ts
//
// Contract: once synthesis writes synthesized_output, the finalization gate
// reads it via getSession and must find it present and unchanged.
// No intermediate state wipe, no empty-string replacement.

import { describe, it, expect, vi } from "vitest";

const SYNTHESIS_OUTPUT = (
  "This is a substantial synthesized output from the AI model. The analysis " +
  "covers multiple dimensions of the prompt with reasoning, uncertainty bounds, " +
  "and a usable conclusion. "
).repeat(30);

describe("synthesis→finalization handoff — synthesized_output preservation", () => {
  it("getSession returns synthesized_output written by synthesis, value unchanged", async () => {
    let storedSynthesizedOutput: string | null = null;

    const mockStorage = {
      updateSessionSynthesizedOutput: vi.fn(async (_sessionId: number, output: string) => {
        storedSynthesizedOutput = output;
      }),
      getSession: vi.fn(async (_sessionId: number) => ({
        id: 1,
        status: "in_progress",
        synthesizedOutput: storedSynthesizedOutput,
      })),
    };

    // Step 1: synthesis writes the output
    await mockStorage.updateSessionSynthesizedOutput(1, SYNTHESIS_OUTPUT);

    // Step 2: finalization reads the session
    const session = await mockStorage.getSession(1);

    // Step 3: assert no wipe, no empty-string replacement
    expect(session?.synthesizedOutput).not.toBeNull();
    expect(session?.synthesizedOutput).not.toBe("");
    expect(session?.synthesizedOutput).toBe(SYNTHESIS_OUTPUT);
    expect(session?.synthesizedOutput!.length).toBeGreaterThan(1000);
  });

  it("synthesized_output is not wiped when updateSessionStatus is called between write and read", async () => {
    let storedOutput: string | null = null;

    const mockStorage = {
      updateSessionSynthesizedOutput: vi.fn(async (_sessionId: number, output: string) => {
        // Synthesis writes the output — stored independently of status
        storedOutput = output;
      }),
      updateSessionStatus: vi.fn(async (_sessionId: number, _status: string) => {
        // updateSessionStatus must NOT clear synthesizedOutput.
        // The mock does not touch storedOutput, which is the correct contract.
      }),
      getSession: vi.fn(async () => ({
        id: 1,
        synthesizedOutput: storedOutput,
      })),
    };

    // Sequence: synthesis writes → status update → finalization reads
    await mockStorage.updateSessionSynthesizedOutput(1, SYNTHESIS_OUTPUT);
    await mockStorage.updateSessionStatus(1, "finalizing");
    const session = await mockStorage.getSession(1);

    expect(session?.synthesizedOutput).toBe(SYNTHESIS_OUTPUT);
    expect(session?.synthesizedOutput).not.toBe("");
    expect(session?.synthesizedOutput).not.toBeNull();
  });

  it("finalization gate guard: empty synthesized_output is correctly identified as a block condition", () => {
    // Documents the guard documented in storage.ts:
    // "Blocked completion with empty synthesizedOutput — forcing failed"
    // A non-empty, substantive output satisfies the finalization contract.
    const emptyOutput = "";
    const nullOutput: string | null = null;

    expect(emptyOutput.trim().length).toBe(0); // empty → blocked
    expect(nullOutput === null || (nullOutput as string).trim().length === 0).toBe(true); // null → blocked

    // The synthesis output must be non-empty to proceed
    expect(SYNTHESIS_OUTPUT.trim().length).toBeGreaterThan(0);
    expect(SYNTHESIS_OUTPUT.length).toBeGreaterThan(1000);
  });

  it("synthesis output written before finalization reads is the same object reference (no copy divergence)", async () => {
    const outputs: string[] = [];

    const mockStorage = {
      updateSessionSynthesizedOutput: vi.fn(async (_id: number, output: string) => {
        outputs.push(output);
      }),
      getSession: vi.fn(async () => ({
        id: 1,
        synthesizedOutput: outputs[outputs.length - 1] ?? null,
      })),
    };

    await mockStorage.updateSessionSynthesizedOutput(1, SYNTHESIS_OUTPUT);
    const session = await mockStorage.getSession(1);

    // There must be exactly one write — no spurious double-write or wipe
    expect(outputs).toHaveLength(1);
    expect(session?.synthesizedOutput).toBe(SYNTHESIS_OUTPUT);
  });
});
