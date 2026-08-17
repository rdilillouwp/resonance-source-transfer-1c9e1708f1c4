// Task #950 — explicit, tunable provider keep-alive pool tests.
//
// Validates the contract surfaced from
// `server/lib/runtime/providers/keepalive-transport.ts`:
//   * defaults are stable and the metrics surface is well-typed;
//   * the kill switch (`PROVIDER_KEEPALIVE_DISABLED`) removes the
//     `keepalive: true` flag from raw provider fetches and zeroes the
//     metrics surface;
//   * `PROVIDER_KEEPALIVE_*` env vars override defaults exactly once
//     at init.

import { afterEach, describe, expect, it } from "vitest";
import {
  __resetKeepAliveTransportForTests,
  getKeepAlivePoolConfig,
  getKeepAlivePoolMetrics,
  initKeepAliveTransport,
  isKeepAliveEnabled,
  resolveProviderCallTimeoutMs,
  sharedFetchInit,
} from "../../server/lib/runtime/providers/keepalive-transport";

const TUNABLE_ENV_KEYS = [
  "PROVIDER_KEEPALIVE_DISABLED",
  "PROVIDER_KEEPALIVE_CONNECTIONS",
  "PROVIDER_KEEPALIVE_TIMEOUT_MS",
  "PROVIDER_KEEPALIVE_MAX_TIMEOUT_MS",
  "PROVIDER_KEEPALIVE_HEADERS_TIMEOUT_MS",
  "PROVIDER_KEEPALIVE_BODY_TIMEOUT_MS",
  "PROVIDER_KEEPALIVE_PIPELINING",
  "PROVIDER_CALL_TIMEOUT_MS",
] as const;

function clearEnv() {
  for (const k of TUNABLE_ENV_KEYS) delete process.env[k];
}

describe("keepalive-transport (default state)", () => {
  it("is enabled by default", () => {
    expect(isKeepAliveEnabled()).toBe(true);
  });

  it("sharedFetchInit advertises keep-alive when enabled", () => {
    expect(sharedFetchInit()).toEqual({ keepalive: true });
  });

  it("exposes documented default pool config", () => {
    const cfg = getKeepAlivePoolConfig();
    expect(cfg.connections).toBeGreaterThan(0);
    expect(cfg.keepAliveTimeoutMs).toBeGreaterThan(0);
    expect(cfg.keepAliveMaxTimeoutMs).toBeGreaterThanOrEqual(cfg.keepAliveTimeoutMs);
    expect(cfg.headersTimeoutMs).toBeGreaterThan(0);
    expect(cfg.bodyTimeoutMs).toBeGreaterThan(0);
    expect(cfg.pipelining).toBeGreaterThanOrEqual(1);
  });

  it("metrics surface returns numeric fields with no in-flight traffic", () => {
    const m = getKeepAlivePoolMetrics();
    for (const k of ["origins", "connected", "free", "pending", "queued", "running", "size"] as const) {
      expect(typeof m[k]).toBe("number");
      expect(m[k]).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("resolveProviderCallTimeoutMs", () => {
  afterEach(() => {
    delete process.env.PROVIDER_CALL_TIMEOUT_MS;
  });

  it("returns 180_000 when PROVIDER_CALL_TIMEOUT_MS is not set", () => {
    delete process.env.PROVIDER_CALL_TIMEOUT_MS;
    expect(resolveProviderCallTimeoutMs()).toBe(180_000);
  });

  it("returns the env value when PROVIDER_CALL_TIMEOUT_MS is a valid positive integer", () => {
    process.env.PROVIDER_CALL_TIMEOUT_MS = "120000";
    expect(resolveProviderCallTimeoutMs()).toBe(120_000);
  });

  it("returns default when PROVIDER_CALL_TIMEOUT_MS is non-numeric", () => {
    process.env.PROVIDER_CALL_TIMEOUT_MS = "not-a-number";
    expect(resolveProviderCallTimeoutMs()).toBe(180_000);
  });

  it("returns default when PROVIDER_CALL_TIMEOUT_MS is zero or negative", () => {
    process.env.PROVIDER_CALL_TIMEOUT_MS = "0";
    expect(resolveProviderCallTimeoutMs()).toBe(180_000);
    process.env.PROVIDER_CALL_TIMEOUT_MS = "-5000";
    expect(resolveProviderCallTimeoutMs()).toBe(180_000);
  });

  it("returns custom value when PROVIDER_CALL_TIMEOUT_MS is set to 300_000 (old default)", () => {
    process.env.PROVIDER_CALL_TIMEOUT_MS = "300000";
    expect(resolveProviderCallTimeoutMs()).toBe(300_000);
  });
});

describe("keepalive-transport (kill switch)", () => {
  afterEach(() => {
    clearEnv();
    __resetKeepAliveTransportForTests();
    initKeepAliveTransport();
  });

  it("PROVIDER_KEEPALIVE_DISABLED=1 disables the pool entirely", () => {
    __resetKeepAliveTransportForTests();
    process.env.PROVIDER_KEEPALIVE_DISABLED = "1";
    initKeepAliveTransport();

    expect(isKeepAliveEnabled()).toBe(false);
    expect(sharedFetchInit()).toEqual({});

    const m = getKeepAlivePoolMetrics();
    expect(m.origins).toBe(0);
    expect(m.connected).toBe(0);
    expect(m.free).toBe(0);
    expect(m.pending).toBe(0);
    expect(m.queued).toBe(0);
    expect(m.running).toBe(0);
    expect(m.size).toBe(0);
  });

  it("kill switch accepts canonical truthy spellings", () => {
    for (const v of ["true", "on", "yes", "1"]) {
      __resetKeepAliveTransportForTests();
      process.env.PROVIDER_KEEPALIVE_DISABLED = v;
      initKeepAliveTransport();
      expect(isKeepAliveEnabled()).toBe(false);
    }
  });
});

describe("keepalive-transport (env overrides)", () => {
  afterEach(() => {
    clearEnv();
    __resetKeepAliveTransportForTests();
    initKeepAliveTransport();
  });

  it("each PROVIDER_KEEPALIVE_* env var overrides its default", () => {
    __resetKeepAliveTransportForTests();
    process.env.PROVIDER_KEEPALIVE_CONNECTIONS = "8";
    process.env.PROVIDER_KEEPALIVE_TIMEOUT_MS = "12345";
    process.env.PROVIDER_KEEPALIVE_MAX_TIMEOUT_MS = "98765";
    process.env.PROVIDER_KEEPALIVE_HEADERS_TIMEOUT_MS = "1111";
    process.env.PROVIDER_KEEPALIVE_BODY_TIMEOUT_MS = "2222";
    process.env.PROVIDER_KEEPALIVE_PIPELINING = "3";
    initKeepAliveTransport();

    const cfg = getKeepAlivePoolConfig();
    expect(cfg.connections).toBe(8);
    expect(cfg.keepAliveTimeoutMs).toBe(12345);
    expect(cfg.keepAliveMaxTimeoutMs).toBe(98765);
    expect(cfg.headersTimeoutMs).toBe(1111);
    expect(cfg.bodyTimeoutMs).toBe(2222);
    expect(cfg.pipelining).toBe(3);
  });

  it("invalid (non-numeric or non-positive) env values fall back to defaults", () => {
    __resetKeepAliveTransportForTests();
    process.env.PROVIDER_KEEPALIVE_CONNECTIONS = "not-a-number";
    process.env.PROVIDER_KEEPALIVE_BODY_TIMEOUT_MS = "0";
    initKeepAliveTransport();

    const cfg = getKeepAlivePoolConfig();
    expect(cfg.connections).toBeGreaterThan(0);
    expect(cfg.bodyTimeoutMs).toBeGreaterThan(0);
  });
});
