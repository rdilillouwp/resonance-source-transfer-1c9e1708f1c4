/**
 * Task #2474 — Production feature-state validator unit tests.
 *
 * Coverage:
 *   - All required-ON flags active → pass: true, no failures
 *   - One required-ON flag disabled → pass: false, failure entry with reason
 *   - Benchmark-disable flag active → pass: false, failure entry with reason
 *   - FORCE_V1 uses canonical resolver (alias precedence; not raw env reads)
 *   - Optional flag state does not affect pass/fail
 *   - Manifest includes all flag categories and provider health with probeInitiated
 *   - Classification strings are correct for each scenario
 */

import { describe, it, expect, afterEach, vi } from "vitest";

// Reset module cache after each test so env-var mutations are visible.
afterEach(() => {
  vi.resetModules();
  // Restore any process.env keys mutated during the test.
  for (const key of Object.keys(process.env)) {
    if (_savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = _savedEnv[key];
    }
  }
});

// Snapshot of the env before any test mutates it.
const _savedEnv: Record<string, string | undefined> = { ...process.env };

// Minimal stub for getProviderHealth so tests don't make real HTTP calls.
vi.mock("../../server/lib/provider-health", () => ({
  getProviderHealth: () => ({
    openai:    { status: "ok",           reachable: true,  checkedAt: "2026-07-25T00:00:00.000Z" },
    anthropic: { status: "unconfigured", reachable: false, checkedAt: null },
    gemini:    { status: "ok",           reachable: true,  checkedAt: "2026-07-25T00:00:00.000Z" },
  }),
  scheduleStartupProviderHealthCheck: vi.fn(),
}));

// Feature-flags module caches some values; we use a fresh import each test via
// vi.resetModules() so env changes are reflected.
async function freshValidate(opts?: { initiateHealthProbe?: boolean }) {
  const mod = await import("../../server/lib/runtime/production-readiness");
  return mod.validateProductionReadiness(opts);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function setEnv(overrides: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
}

// The full list of required-ON flags that default to ON (unset = active).
const REQUIRED_ON_FLAGS = [
  "PUBLIC_RESPONSE_V2",
  "ADAPTIVE_ROUTING_V2",
  "TERMINAL_OUTCOME_V2",
  "SYNTHESIS_NORMALIZATION_V1",
  "DELIVERY_TIERS_V1",
  "FAILED_CHECKS_CONSEQUENCES_V1",
  "REAL_WORK_REEARN_V1",
  "MASTER_COHERENCE_V1",
  "PIPELINE_PRESERVE_V1",
  "AUTHORITATIVE_SYNTHESIS_STATE_V1",
  "REALTIME_RETRIEVAL_V1",
  "CLAIM_VERIFICATION_V1",
  "AUTHORITY_CLAIM_VERIFICATION_V2",
  "PRE_PUBLICATION_EVIDENCE_ALIGNMENT_V1",
  "SEMANTIC_VERIFIER_USES_BYOK",
  "R6_TIMING_FIX_ENABLED",
  "ADVERSARIAL_FIREWALL_ENABLED",
  "ADDITIVE_CAPABILITY_COMPOSITION_V1",
  "PAR_QUALITY_GATE_ENFORCEMENT_V2",
  "PHASE_GATE_REACHABLE_DENOMINATOR_V1",
  "EXECUTION_PLAN_BUDGET_FEASIBILITY_V1",
  "CANONICAL_PUBLICATION_AUTHORITY_V1",
] as const;

// FORCE_V1_READ_FALLBACK and FORCE_V1_FALLBACK share a single canonical resolver
// (isForceV1FallbackEnabled) and appear as one combined entry in the manifest.
const REQUIRED_OFF_ENV_VARS = [
  "PHASE_REUSE_DISABLED",
  "BENCH_DISABLE_PHASE_REUSE",
  "BENCH_DISABLE_CACHING",
  "BENCH_DISABLE_PARALLEL",
  "BENCH_DISABLE_COALESCING",
  "BENCH_DISABLE_FAST_PATHS",
  "BENCH_DISABLE_PACKING",
  "BENCH_DISABLE_DYNAMIC_TOKENS",
  "BENCH_DISABLE_PER_PHASE_COGNITIVE",
  "BENCH_DISABLE_RETRY_BACKOFF",
  "VALIDATOR_FASTPATHS_DISABLED",
] as const;

const OPTIONAL_FLAGS = [
  "RUNTIME_ATTRIBUTION_ENABLED",
  "DECISION_COMPRESSION_V1",
  "REASONING_ESCALATION_ENABLED",
  "SYNTHESIS_RECOVERY_PROACTIVE",
] as const;

// Helper: ensure all required-OFF env vars are explicitly disabled.
const allRequiredOffDisabled = () =>
  Object.fromEntries([
    "FORCE_V1_READ_FALLBACK",
    "FORCE_V1_FALLBACK",
    ...REQUIRED_OFF_ENV_VARS,
  ].map(f => [f, "0"]));

// ─── Pass case ───────────────────────────────────────────────────────────────

describe("validateProductionReadiness — pass case", () => {
  it("returns pass:true when all flags are in their correct default state", async () => {
    setEnv(allRequiredOffDisabled());

    const manifest = await freshValidate();

    expect(manifest.pass).toBe(true);
    expect(manifest.failures).toHaveLength(0);
    expect(manifest.failureCount).toBe(0);
  });

  it("manifest includes entries for all 22 required-ON flags", async () => {
    setEnv(allRequiredOffDisabled());

    const manifest = await freshValidate();

    const onEntries = manifest.entries.filter(e => e.requiredState === "on");
    expect(onEntries).toHaveLength(22);
    for (const flagName of REQUIRED_ON_FLAGS) {
      const entry = onEntries.find(e => e.flag === flagName);
      expect(entry, `entry for ${flagName}`).toBeDefined();
      expect(entry!.classification).toBe("required_on_active");
      expect(entry!.pass).toBe(true);
    }
  });

  it("manifest includes 12 required-OFF entries (FORCE_V1 pair collapsed to one canonical entry)", async () => {
    setEnv(allRequiredOffDisabled());

    const manifest = await freshValidate();

    const offEntries = manifest.entries.filter(e => e.requiredState === "off");
    expect(offEntries).toHaveLength(12);

    // The canonical combined entry for the FORCE_V1 alias pair.
    const forceV1Entry = offEntries.find(e => e.flag.includes("FORCE_V1"));
    expect(forceV1Entry, "FORCE_V1 canonical entry").toBeDefined();
    expect(forceV1Entry!.classification).toBe("required_off_inactive");
    expect(forceV1Entry!.pass).toBe(true);
  });

  it("manifest includes entries for all 4 optional flags", async () => {
    setEnv(allRequiredOffDisabled());

    const manifest = await freshValidate();

    const optionalEntries = manifest.entries.filter(e => e.requiredState === "optional");
    expect(optionalEntries).toHaveLength(4);
    for (const flagName of OPTIONAL_FLAGS) {
      const entry = optionalEntries.find(e => e.flag === flagName);
      expect(entry, `entry for ${flagName}`).toBeDefined();
      expect(entry!.pass).toBe(true);
    }
  });

  it("manifest generatedAt is a valid ISO timestamp", async () => {
    const manifest = await freshValidate();
    const ts = Date.parse(manifest.generatedAt);
    expect(Number.isNaN(ts)).toBe(false);
  });

  it("manifest providerHealth includes at least one reachable provider", async () => {
    const manifest = await freshValidate();
    expect(manifest.providerHealth.atLeastOneReachable).toBe(true);
    expect(manifest.providerHealth.providers).toHaveProperty("openai");
    expect(manifest.providerHealth.providers).toHaveProperty("anthropic");
    expect(manifest.providerHealth.providers).toHaveProperty("gemini");
  });

  it("providerHealth.probeInitiated is false when initiateHealthProbe is not set", async () => {
    const manifest = await freshValidate();
    expect(manifest.providerHealth.probeInitiated).toBe(false);
  });

  it("providerHealth.probeInitiated is true when { initiateHealthProbe: true } is passed", async () => {
    setEnv(allRequiredOffDisabled());
    const manifest = await freshValidate({ initiateHealthProbe: true });
    expect(manifest.providerHealth.probeInitiated).toBe(true);
  });
});

// ─── Required-ON flag disabled → fail ────────────────────────────────────────

describe("validateProductionReadiness — required-ON flag disabled", () => {
  it("returns pass:false when PUBLIC_RESPONSE_V2 is explicitly disabled", async () => {
    setEnv({ PUBLIC_RESPONSE_V2: "0", ...allRequiredOffDisabled() });

    const manifest = await freshValidate();

    expect(manifest.pass).toBe(false);
    const failure = manifest.failures.find(f => f.flag === "PUBLIC_RESPONSE_V2");
    expect(failure).toBeDefined();
    expect(failure!.category).toBe("required_on");
    expect(failure!.expectedState).toBe(true);
    expect(failure!.actualState).toBe(false);
    expect(failure!.reason).toContain("PUBLIC_RESPONSE_V2");
    expect(failure!.reason).toContain("DISABLED");
  });

  it("manifest entry has classification required_on_DISABLED when flag is off", async () => {
    setEnv({ ADVERSARIAL_FIREWALL_ENABLED: "0", ...allRequiredOffDisabled() });

    const manifest = await freshValidate();

    const entry = manifest.entries.find(e => e.flag === "ADVERSARIAL_FIREWALL_ENABLED");
    expect(entry).toBeDefined();
    expect(entry!.classification).toBe("required_on_DISABLED");
    expect(entry!.pass).toBe(false);
    expect(entry!.actualState).toBe(false);
  });

  it("treats a retired TERMINAL_OUTCOME_V2 disable request as canonical-on", async () => {
    setEnv({ TERMINAL_OUTCOME_V2: "0", ...allRequiredOffDisabled() });

    const manifest = await freshValidate();

    expect(manifest.pass).toBe(true);
    const failure = manifest.failures.find(f => f.flag === "TERMINAL_OUTCOME_V2");
    expect(failure).toBeUndefined();
    const entry = manifest.entries.find(e => e.flag === "TERMINAL_OUTCOME_V2");
    expect(entry?.actualState).toBe(true);
  });

  it("treats a retired CANONICAL_PUBLICATION_AUTHORITY_V1 disable request as canonical-on", async () => {
    setEnv({
      CANONICAL_PUBLICATION_AUTHORITY_V1: "false",
      ...allRequiredOffDisabled(),
    });

    const manifest = await freshValidate();

    expect(manifest.pass).toBe(true);
    const failure = manifest.failures.find(f => f.flag === "CANONICAL_PUBLICATION_AUTHORITY_V1");
    expect(failure).toBeUndefined();
    const entry = manifest.entries.find(e => e.flag === "CANONICAL_PUBLICATION_AUTHORITY_V1");
    expect(entry?.actualState).toBe(true);
  });

  it("accumulates multiple failures when several required-ON flags are disabled", async () => {
    setEnv({
      PUBLIC_RESPONSE_V2: "0",
      DELIVERY_TIERS_V1: "0",
      MASTER_COHERENCE_V1: "0",
      ...allRequiredOffDisabled(),
    });

    const manifest = await freshValidate();

    expect(manifest.pass).toBe(false);
    expect(manifest.failures.length).toBeGreaterThanOrEqual(3);
    expect(manifest.failureCount).toBe(manifest.failures.length);
    const flagsInFailures = manifest.failures.map(f => f.flag);
    expect(flagsInFailures).toContain("PUBLIC_RESPONSE_V2");
    expect(flagsInFailures).toContain("DELIVERY_TIERS_V1");
    expect(flagsInFailures).toContain("MASTER_COHERENCE_V1");
  });
});

// ─── FORCE_V1 canonical alias resolver ───────────────────────────────────────

describe("validateProductionReadiness — FORCE_V1 canonical alias precedence", () => {
  it("reports ACTIVE when FORCE_V1_READ_FALLBACK=1 (spec-name truthy)", async () => {
    setEnv({ FORCE_V1_READ_FALLBACK: "1" });

    const manifest = await freshValidate();

    expect(manifest.pass).toBe(false);
    const forceEntry = manifest.entries.find(e => e.flag.includes("FORCE_V1"));
    expect(forceEntry!.actualState).toBe(true);
    expect(forceEntry!.classification).toBe("required_off_ACTIVE");
  });

  it("reports ACTIVE when FORCE_V1_FALLBACK=1 (short-alias truthy, spec-name unset)", async () => {
    setEnv({ FORCE_V1_FALLBACK: "1" });

    const manifest = await freshValidate();

    expect(manifest.pass).toBe(false);
    const forceEntry = manifest.entries.find(e => e.flag.includes("FORCE_V1"));
    expect(forceEntry!.actualState).toBe(true);
  });

  it("reports INACTIVE when spec-name FORCE_V1_READ_FALLBACK=0 even if short-alias FORCE_V1_FALLBACK=1", async () => {
    // Spec-name takes precedence over short alias: effective state is OFF.
    setEnv({ FORCE_V1_READ_FALLBACK: "0", FORCE_V1_FALLBACK: "1" });

    const manifest = await freshValidate();

    const forceEntry = manifest.entries.find(e => e.flag.includes("FORCE_V1"));
    expect(forceEntry!.actualState).toBe(false);
    expect(forceEntry!.classification).toBe("required_off_inactive");
    // The overall pass may still be false if other flags are misconfigured,
    // but the FORCE_V1 entry itself must be passing.
    expect(forceEntry!.pass).toBe(true);
  });

  it("there is exactly one entry for the FORCE_V1 alias pair", async () => {
    const manifest = await freshValidate();
    const forceEntries = manifest.entries.filter(e => e.flag.includes("FORCE_V1"));
    expect(forceEntries).toHaveLength(1);
  });
});

// ─── Benchmark-disable flag active → fail ────────────────────────────────────

describe("validateProductionReadiness — required-OFF (benchmark-disable) flag active", () => {
  it("returns pass:false when BENCH_DISABLE_CACHING is active", async () => {
    setEnv({ BENCH_DISABLE_CACHING: "1" });

    const manifest = await freshValidate();

    expect(manifest.pass).toBe(false);
    const failure = manifest.failures.find(f => f.flag === "BENCH_DISABLE_CACHING");
    expect(failure).toBeDefined();
    expect(failure!.category).toBe("required_off");
    expect(failure!.expectedState).toBe(false);
    expect(failure!.actualState).toBe(true);
    expect(failure!.reason).toContain("BENCH_DISABLE_CACHING");
    expect(failure!.reason).toContain("rollback/benchmark-disable");
  });

  it("manifest entry has classification required_off_ACTIVE when flag is on", async () => {
    setEnv({ BENCH_DISABLE_PARALLEL: "1" });

    const manifest = await freshValidate();

    const entry = manifest.entries.find(e => e.flag === "BENCH_DISABLE_PARALLEL");
    expect(entry).toBeDefined();
    expect(entry!.classification).toBe("required_off_ACTIVE");
    expect(entry!.pass).toBe(false);
    expect(entry!.actualState).toBe(true);
  });

  it("returns pass:false when VALIDATOR_FASTPATHS_DISABLED is active", async () => {
    setEnv({ VALIDATOR_FASTPATHS_DISABLED: "1" });

    const manifest = await freshValidate();

    expect(manifest.pass).toBe(false);
    const failure = manifest.failures.find(f => f.flag === "VALIDATOR_FASTPATHS_DISABLED");
    expect(failure).toBeDefined();
  });
});

// ─── Optional flags do not affect pass ───────────────────────────────────────

describe("validateProductionReadiness — optional flags", () => {
  it("RUNTIME_ATTRIBUTION_ENABLED=1 does not cause a failure", async () => {
    setEnv({
      RUNTIME_ATTRIBUTION_ENABLED: "1",
      ...allRequiredOffDisabled(),
    });

    const manifest = await freshValidate();

    expect(manifest.pass).toBe(true);
    expect(manifest.failures.find(f => f.flag === "RUNTIME_ATTRIBUTION_ENABLED")).toBeUndefined();
    const entry = manifest.entries.find(e => e.flag === "RUNTIME_ATTRIBUTION_ENABLED");
    expect(entry!.classification).toBe("optional_active");
    expect(entry!.pass).toBe(true);
  });

  it("DECISION_COMPRESSION_V1=1 does not cause a failure", async () => {
    setEnv({
      DECISION_COMPRESSION_V1: "1",
      ...allRequiredOffDisabled(),
    });

    const manifest = await freshValidate();

    expect(manifest.pass).toBe(true);
    expect(manifest.failures.find(f => f.flag === "DECISION_COMPRESSION_V1")).toBeUndefined();
  });

  it("all optional flags OFF do not cause failures", async () => {
    setEnv({
      RUNTIME_ATTRIBUTION_ENABLED: "0",
      DECISION_COMPRESSION_V1: "0",
      REASONING_ESCALATION_ENABLED: "0",
      SYNTHESIS_RECOVERY_PROACTIVE: "0",
      ...allRequiredOffDisabled(),
    });

    const manifest = await freshValidate();

    expect(manifest.pass).toBe(true);
    for (const flagName of OPTIONAL_FLAGS) {
      const entry = manifest.entries.find(e => e.flag === flagName);
      expect(entry!.classification).toBe("optional_inactive");
      expect(entry!.pass).toBe(true);
    }
  });
});

// ─── Manifest structure ───────────────────────────────────────────────────────

describe("validateProductionReadiness — manifest structure", () => {
  it("manifest.entries has exactly 38 entries (22 + 12 + 4)", async () => {
    setEnv(allRequiredOffDisabled());

    const manifest = await freshValidate();

    expect(manifest.entries).toHaveLength(22 + 12 + 4);
  });

  it("every entry has flag, requiredState, actualState, classification, pass fields", async () => {
    setEnv(allRequiredOffDisabled());

    const manifest = await freshValidate();

    for (const entry of manifest.entries) {
      expect(typeof entry.flag).toBe("string");
      expect(["on", "off", "optional"]).toContain(entry.requiredState);
      expect(typeof entry.actualState).toBe("boolean");
      expect(typeof entry.classification).toBe("string");
      expect(typeof entry.pass).toBe("boolean");
    }
  });

  it("failure entry reason strings mention the flag name", async () => {
    setEnv({ PUBLIC_RESPONSE_V2: "0", ...allRequiredOffDisabled() });

    const manifest = await freshValidate();

    for (const failure of manifest.failures) {
      expect(failure.reason).toContain(failure.flag);
    }
  });

  it("failureCount matches failures array length", async () => {
    setEnv({
      PUBLIC_RESPONSE_V2: "0",
      DELIVERY_TIERS_V1: "0",
      ...allRequiredOffDisabled(),
    });

    const manifest = await freshValidate();

    expect(manifest.failureCount).toBe(manifest.failures.length);
  });
});
