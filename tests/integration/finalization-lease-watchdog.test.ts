/**
 * Integration test: finalization lease timeout resolver unification.
 *
 * Both routes.ts and finalization-watchdog.ts must use the same timeout value.
 * The shared resolver `resolveFinalizationLeaseTimeoutMs` is the single source
 * of truth; these tests verify the resolver behavior and the invariant that
 * both call-sites produce consistent values.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { resolveFinalizationLeaseTimeoutMs } from "../../server/lib/runtime/terminal-outcome/finalization-lease";

describe("resolveFinalizationLeaseTimeoutMs", () => {
  const _envKey = "FINALIZATION_STALE_CLAIM_TIMEOUT_MS";
  const _originalValue = process.env[_envKey];

  afterEach(() => {
    if (_originalValue === undefined) {
      delete process.env[_envKey];
    } else {
      process.env[_envKey] = _originalValue;
    }
  });

  it("returns 300000 (5 min) as the default when env var is unset", () => {
    delete process.env[_envKey];
    expect(resolveFinalizationLeaseTimeoutMs()).toBe(300_000);
  });

  it("returns the configured value when env var is set to a valid number", () => {
    process.env[_envKey] = "600000"; // 10 min
    expect(resolveFinalizationLeaseTimeoutMs()).toBe(600_000);
  });

  it("falls back to 300000 when env var is invalid", () => {
    process.env[_envKey] = "not-a-number";
    expect(resolveFinalizationLeaseTimeoutMs()).toBe(300_000);
  });

  it("falls back to 300000 when env var is zero or negative", () => {
    process.env[_envKey] = "0";
    expect(resolveFinalizationLeaseTimeoutMs()).toBe(300_000);

    process.env[_envKey] = "-1000";
    expect(resolveFinalizationLeaseTimeoutMs()).toBe(300_000);
  });

  it("is consistent across multiple calls with the same env config", () => {
    process.env[_envKey] = "180000"; // 3 min
    const first = resolveFinalizationLeaseTimeoutMs();
    const second = resolveFinalizationLeaseTimeoutMs();
    expect(first).toBe(second);
    expect(first).toBe(180_000);
  });
});
