import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

describe("assertSessionInputByteLimit", () => {
  beforeEach(() => {
    vi.resetModules();
    delete process.env.SESSION_INPUT_BYTE_LIMIT;
  });

  afterEach(() => {
    vi.resetModules();
    delete process.env.SESSION_INPUT_BYTE_LIMIT;
  });

  async function loadGuard() {
    const mod = await import("../../server/lib/runtime/input-guard");
    return mod;
  }

  it("passes for ASCII input exactly at the 65536-byte limit", async () => {
    const { assertSessionInputByteLimit } = await loadGuard();
    const input = "a".repeat(65_536);
    expect(() => assertSessionInputByteLimit(input, "web")).not.toThrow();
  });

  it("throws InputTooLargeError for ASCII input one byte over the limit", async () => {
    const { assertSessionInputByteLimit, InputTooLargeError, INPUT_BYTE_LIMIT } = await loadGuard();
    const input = "a".repeat(65_537);
    expect(() => assertSessionInputByteLimit(input, "web")).toThrow(InputTooLargeError);
    try {
      assertSessionInputByteLimit(input, "web");
    } catch (err: any) {
      expect(err.status).toBe(413);
      expect(err.channel).toBe("web");
      expect(err.byteLength).toBe(65_537);
      expect(err.limit).toBe(INPUT_BYTE_LIMIT);
    }
  });

  it("throws InputTooLargeError for a 22K-character CJK string (~66K bytes)", async () => {
    const { assertSessionInputByteLimit, InputTooLargeError } = await loadGuard();
    const cjkChar = "\u4e2d";
    expect(Buffer.byteLength(cjkChar, "utf8")).toBe(3);
    const input = cjkChar.repeat(22_000);
    const byteLen = Buffer.byteLength(input, "utf8");
    expect(byteLen).toBe(66_000);
    expect(() => assertSessionInputByteLimit(input, "v1_api")).toThrow(InputTooLargeError);
  });

  it("passes for a 21844-character CJK string (65532 bytes — just under limit)", async () => {
    const { assertSessionInputByteLimit } = await loadGuard();
    const cjkChar = "\u4e2d";
    const input = cjkChar.repeat(21_844);
    const byteLen = Buffer.byteLength(input, "utf8");
    expect(byteLen).toBe(65_532);
    expect(() => assertSessionInputByteLimit(input, "web")).not.toThrow();
  });

  it("includes the correct channel label in the thrown error", async () => {
    const { assertSessionInputByteLimit, InputTooLargeError } = await loadGuard();
    const input = "x".repeat(65_537);
    try {
      assertSessionInputByteLimit(input, "admin_dialog");
      expect.fail("Expected InputTooLargeError to be thrown");
    } catch (err: any) {
      expect(err).toBeInstanceOf(InputTooLargeError);
      expect(err.channel).toBe("admin_dialog");
    }
  });

  it("respects SESSION_INPUT_BYTE_LIMIT env var when set", async () => {
    process.env.SESSION_INPUT_BYTE_LIMIT = "100";
    const { assertSessionInputByteLimit, InputTooLargeError, INPUT_BYTE_LIMIT } = await loadGuard();
    expect(INPUT_BYTE_LIMIT).toBe(100);
    const passingInput = "a".repeat(100);
    expect(() => assertSessionInputByteLimit(passingInput, "web")).not.toThrow();
    const failingInput = "a".repeat(101);
    expect(() => assertSessionInputByteLimit(failingInput, "web")).toThrow(InputTooLargeError);
  });

  it("InputTooLargeError has status 413 and name InputTooLargeError", async () => {
    const { InputTooLargeError } = await loadGuard();
    const err = new InputTooLargeError("test_channel", 70_000, 65_536);
    expect(err.status).toBe(413);
    expect(err.name).toBe("InputTooLargeError");
    expect(err.channel).toBe("test_channel");
    expect(err.byteLength).toBe(70_000);
    expect(err.limit).toBe(65_536);
    expect(err).toBeInstanceOf(Error);
  });
});
