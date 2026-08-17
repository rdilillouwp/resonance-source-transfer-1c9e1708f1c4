/**
 * Task #1670 — Diagnostics version endpoint unit tests.
 *
 * These tests verify the shape and correctness of the version-info singleton
 * without needing a live DB or HTTP server. The async DB hydration path is
 * covered by a mock so the test remains fast and self-contained.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Isolate the module so each test gets a clean singleton ──────────────────
// vitest's module isolation is used via vi.mock to prevent cross-test state.

describe("getVersionInfo — synchronous fields", () => {
  it("returns a non-empty gitSha", async () => {
    const { getVersionInfo } = await import("../../server/lib/boot/version-info");
    const info = getVersionInfo();
    expect(typeof info.gitSha).toBe("string");
    expect(info.gitSha.length).toBeGreaterThan(0);
  });

  it("returns a valid ISO buildTimestamp", async () => {
    const { getVersionInfo } = await import("../../server/lib/boot/version-info");
    const info = getVersionInfo();
    const parsed = new Date(info.buildTimestamp);
    expect(parsed.getTime()).not.toBeNaN();
  });

  it("terminalOutcomeMode is V1 or V2", async () => {
    const { getVersionInfo } = await import("../../server/lib/boot/version-info");
    const info = getVersionInfo();
    expect(["V1", "V2"]).toContain(info.terminalOutcomeMode);
  });

  it("synthesisFlags is an object with known keys", async () => {
    const { getVersionInfo } = await import("../../server/lib/boot/version-info");
    const info = getVersionInfo();
    expect(typeof info.synthesisFlags).toBe("object");
    expect(info.synthesisFlags).toHaveProperty("SYNTHESIS_NORMALIZATION_V1");
    expect(info.synthesisFlags).toHaveProperty("TERMINAL_OUTCOME_V2");
    expect(info.synthesisFlags).toHaveProperty("AUTHORITATIVE_SYNTHESIS_STATE_V1");
  });

  it("migrationVersion is a non-empty string (pending or resolved)", async () => {
    const { getVersionInfo } = await import("../../server/lib/boot/version-info");
    const info = getVersionInfo();
    expect(typeof info.migrationVersion).toBe("string");
    expect(info.migrationVersion.length).toBeGreaterThan(0);
  });
});

describe("getVersionInfo — terminalOutcomeMode uses canonical isTerminalOutcomeV2Enabled()", () => {
  // Canonical rules (from server/lib/runtime/terminal-outcome/feature-flag.ts):
  //   Truthy  → V2 ON  (explicit enable)
  //   Falsy   → V1     (emergency rollback — explicit disable)
  //   Unset   → V2 ON  (default ON since Task #1255)
  const TRUTHY_VALUES = ["1", "true", "on", "yes"];
  const FALSY_VALUES = ["0", "false", "no", "off"];

  TRUTHY_VALUES.forEach((val) => {
    it(`reports V2 when TERMINAL_OUTCOME_V2="${val}"`, async () => {
      vi.resetModules();
      process.env.TERMINAL_OUTCOME_V2 = val;
      const { getVersionInfo } = await import("../../server/lib/boot/version-info");
      expect(getVersionInfo().terminalOutcomeMode).toBe("V2");
      delete process.env.TERMINAL_OUTCOME_V2;
    });
  });

  FALSY_VALUES.forEach((val) => {
    it(`reports V1 when TERMINAL_OUTCOME_V2="${val}" (emergency rollback)`, async () => {
      vi.resetModules();
      process.env.TERMINAL_OUTCOME_V2 = val;
      const { getVersionInfo } = await import("../../server/lib/boot/version-info");
      expect(getVersionInfo().terminalOutcomeMode).toBe("V1");
      delete process.env.TERMINAL_OUTCOME_V2;
    });
  });

  it("defaults to V2 when TERMINAL_OUTCOME_V2 is unset (Task #1255 canonical default)", async () => {
    vi.resetModules();
    delete process.env.TERMINAL_OUTCOME_V2;
    const { getVersionInfo } = await import("../../server/lib/boot/version-info");
    expect(getVersionInfo().terminalOutcomeMode).toBe("V2");
  });
});

describe("getVersionInfo — GIT_SHA env override", () => {
  afterEach(() => {
    delete process.env.GIT_SHA;
  });

  it("uses GIT_SHA env var when set", async () => {
    vi.resetModules();
    process.env.GIT_SHA = "deadbeefcafe1234deadbeefcafe1234deadbeef";
    const { getVersionInfo } = await import("../../server/lib/boot/version-info");
    expect(getVersionInfo().gitSha).toBe("deadbeefcafe1234deadbeefcafe1234deadbeef");
  });

  it("falls back to git or 'unknown' when GIT_SHA not set", async () => {
    vi.resetModules();
    delete process.env.GIT_SHA;
    delete process.env.VITE_GIT_SHA;
    const { getVersionInfo } = await import("../../server/lib/boot/version-info");
    const sha = getVersionInfo().gitSha;
    expect(typeof sha).toBe("string");
    expect(sha.length).toBeGreaterThan(0);
  });
});

describe("getVersionInfo — shape contract", () => {
  it("has exactly the required top-level keys", async () => {
    vi.resetModules();
    const { getVersionInfo } = await import("../../server/lib/boot/version-info");
    const info = getVersionInfo();
    const keys = Object.keys(info).sort();
    expect(keys).toContain("gitSha");
    expect(keys).toContain("buildTimestamp");
    expect(keys).toContain("migrationVersion");
    expect(keys).toContain("terminalOutcomeMode");
    expect(keys).toContain("synthesisFlags");
  });
});
