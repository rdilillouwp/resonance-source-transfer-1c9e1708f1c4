import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORIGINAL_ENV = { ...process.env };

function restoreEnv(): void {
  for (const key of [
    "OPENAI_DEFAULT_MODEL",
    "OPENAI_FLAGSHIP_FALLBACK_MODEL",
    "OPENAI_MINI_MODEL",
    "OPENAI_4O_MODEL",
    "OPENAI_4O_MINI_MODEL",
    "OPENAI_REASONING_ESCALATION_MODEL",
    "OPENAI_MODEL_PRIORITY",
    "ANTHROPIC_DEFAULT_MODEL",
    "ANTHROPIC_STANDARD_FALLBACK_MODEL",
    "ANTHROPIC_FALLBACK_MODEL",
    "ANTHROPIC_BUDGET_FAILOVER_MODEL",
    "ANTHROPIC_MODEL_PRIORITY",
    "GEMINI_DEFAULT_MODEL",
    "GEMINI_STANDARD_FALLBACK_MODEL",
    "GEMINI_FLASH_LITE_MODEL",
    "GEMINI_2_FLASH_MODEL",
    "GEMINI_15_FLASH_MODEL",
    "GEMINI_MODEL_PRIORITY",
    "RUNTIME_ALLOW_UNLISTED_MODEL_HINTS",
    "MODEL_HEALTH_MODEL_UNAVAILABLE_MS",
    "MODEL_HEALTH_CAPABILITY_UNSUPPORTED_MS",
    "MODEL_HEALTH_AUTH_FAILURE_MS",
    "MODEL_HEALTH_CREDITS_EXHAUSTED_MS",
    "MODEL_HEALTH_EMPTY_OUTPUT_MS",
    "MODEL_HEALTH_RATE_LIMITED_MS",
    "MODEL_HEALTH_TRANSIENT_MS",
    "MODEL_HEALTH_SYSTEMIC_EMPTY_WINDOW_MS",
    "MODEL_HEALTH_SYSTEMIC_EMPTY_THRESHOLD",
  ]) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
}

describe("canonical runtime model cascade", () => {
  beforeEach(() => {
    restoreEnv();
    vi.resetModules();
  });

  afterEach(() => {
    restoreEnv();
    vi.resetModules();
  });

  it("keeps each provider's configured strongest/default model first", async () => {
    process.env.OPENAI_DEFAULT_MODEL = "openai-strongest";
    process.env.OPENAI_FLAGSHIP_FALLBACK_MODEL = "openai-strongest";
    process.env.OPENAI_MINI_MODEL = "openai-mini";
    process.env.OPENAI_4O_MODEL = "openai-legacy";
    process.env.OPENAI_4O_MINI_MODEL = "openai-legacy-mini";
    process.env.OPENAI_MODEL_PRIORITY = "operator-extra,openai-mini";
    process.env.ANTHROPIC_DEFAULT_MODEL = "anthropic-strongest";
    process.env.ANTHROPIC_STANDARD_FALLBACK_MODEL = "anthropic-strongest";
    process.env.ANTHROPIC_BUDGET_FAILOVER_MODEL = "anthropic-lower";
    process.env.GEMINI_DEFAULT_MODEL = "gemini-strongest";
    process.env.GEMINI_STANDARD_FALLBACK_MODEL = "gemini-strongest";
    process.env.GEMINI_MODEL_PRIORITY = "gemini-second";

    const { getProviderModelPriority } = await import(
      "../../server/lib/runtime/providers/runtime-model-cascade"
    );

    expect(getProviderModelPriority("openai")).toEqual([
      "openai-strongest",
      "openai-mini",
      "openai-legacy",
      "openai-legacy-mini",
      "operator-extra",
    ]);
    expect(getProviderModelPriority("anthropic")[0]).toBe("anthropic-strongest");
    expect(getProviderModelPriority("gemini")).toEqual([
      "gemini-strongest",
      "gemini-2.5-flash-lite",
      "gemini-2.0-flash",
      "gemini-1.5-flash",
      "gemini-second",
    ]);
  });

  it("treats a weaker call-site model as a fallback hint, never as the runtime primary", async () => {
    process.env.OPENAI_DEFAULT_MODEL = "openai-strongest";
    process.env.OPENAI_FLAGSHIP_FALLBACK_MODEL = "openai-strongest";
    process.env.OPENAI_MINI_MODEL = "openai-mini";
    process.env.OPENAI_4O_MODEL = "openai-legacy";
    process.env.OPENAI_4O_MINI_MODEL = "openai-legacy-mini";

    const { buildProviderAttemptModels } = await import(
      "../../server/lib/runtime/providers/runtime-model-cascade"
    );

    expect(buildProviderAttemptModels("openai", "openai-mini")).toEqual([
      "openai-strongest",
      "openai-mini",
      "openai-legacy",
      "openai-legacy-mini",
    ]);
  });


  it("ignores an unapproved call-site model hint by default", async () => {
    process.env.OPENAI_DEFAULT_MODEL = "openai-strongest";
    process.env.OPENAI_FLAGSHIP_FALLBACK_MODEL = "openai-strongest";
    process.env.OPENAI_MINI_MODEL = "openai-mini";
    process.env.OPENAI_4O_MODEL = "openai-legacy";
    process.env.OPENAI_4O_MINI_MODEL = "openai-legacy-mini";
    delete process.env.RUNTIME_ALLOW_UNLISTED_MODEL_HINTS;

    const { buildProviderAttemptModels } = await import(
      "../../server/lib/runtime/providers/runtime-model-cascade"
    );

    expect(buildProviderAttemptModels("openai", "unapproved-one-off")).toEqual([
      "openai-strongest",
      "openai-mini",
      "openai-legacy",
      "openai-legacy-mini",
    ]);
  });

  it("appends an unlisted model only when the operator explicitly opts in", async () => {
    process.env.OPENAI_DEFAULT_MODEL = "openai-strongest";
    process.env.OPENAI_FLAGSHIP_FALLBACK_MODEL = "openai-strongest";
    process.env.OPENAI_MINI_MODEL = "openai-mini";
    process.env.OPENAI_4O_MODEL = "openai-legacy";
    process.env.OPENAI_4O_MINI_MODEL = "openai-legacy-mini";
    process.env.RUNTIME_ALLOW_UNLISTED_MODEL_HINTS = "1";

    const { buildProviderAttemptModels } = await import(
      "../../server/lib/runtime/providers/runtime-model-cascade"
    );

    expect(buildProviderAttemptModels("openai", "operator-one-off")).toEqual([
      "openai-strongest",
      "openai-mini",
      "openai-legacy",
      "openai-legacy-mini",
      "operator-one-off",
    ]);
  });

  it("allows paid/high-complexity reasoning escalation without replacing the fallback waterfall", async () => {
    process.env.OPENAI_DEFAULT_MODEL = "openai-strongest";
    process.env.OPENAI_FLAGSHIP_FALLBACK_MODEL = "openai-strongest";
    process.env.OPENAI_MINI_MODEL = "openai-mini";
    const { buildProviderAttemptModels } = await import(
      "../../server/lib/runtime/providers/runtime-model-cascade"
    );

    const plan = buildProviderAttemptModels("openai", undefined, { reasoningEscalation: true });
    expect(plan[0]).toBe("o3");
    expect(plan[1]).toBe("openai-strongest");
    expect(plan).toContain("openai-mini");
  });

  it("quarantines a role-scoped empty-output model temporarily, while leaving other roles eligible", async () => {
    const {
      clearRuntimeModelHealth,
      getRuntimeModelSkipReason,
      markRuntimeModelFailure,
      markRuntimeModelSuccess,
    } = await import("../../server/lib/runtime/providers/runtime-model-cascade");

    clearRuntimeModelHealth();
    markRuntimeModelFailure("openai", "gpt-test", "route_classifier", "empty_output", "empty");

    expect(getRuntimeModelSkipReason("openai", "gpt-test", "route_classifier")?.kind).toBe("empty_output");
    expect(getRuntimeModelSkipReason("openai", "gpt-test", "final_synthesis")).toBeNull();

    markRuntimeModelSuccess("openai", "gpt-test", "route_classifier");
    expect(getRuntimeModelSkipReason("openai", "gpt-test", "route_classifier")).toBeNull();
  });

  it("applies a failed boot probe globally and clears it when a later probe succeeds", async () => {
    const {
      applyProbeModelResult,
      clearRuntimeModelHealth,
      getRuntimeModelSkipReason,
    } = await import("../../server/lib/runtime/providers/runtime-model-cascade");

    clearRuntimeModelHealth();
    applyProbeModelResult("openai", "gpt-test", false, "empty_output", "empty probe");
    expect(getRuntimeModelSkipReason("openai", "gpt-test", "route_classifier")?.kind).toBe("empty_output");
    expect(getRuntimeModelSkipReason("openai", "gpt-test", "final_synthesis")?.kind).toBe("empty_output");

    applyProbeModelResult("openai", "gpt-test", true);
    expect(getRuntimeModelSkipReason("openai", "gpt-test", "route_classifier")).toBeNull();
  });

  it("keeps capability/tool failures role-scoped instead of globally disabling a generally healthy model", async () => {
    const {
      clearRuntimeModelHealth,
      getRuntimeModelSkipReason,
      markRuntimeModelFailure,
    } = await import("../../server/lib/runtime/providers/runtime-model-cascade");

    clearRuntimeModelHealth();
    markRuntimeModelFailure("openai", "gpt-test", "web_grounding_openai", "capability_unsupported", "tool unsupported");
    expect(getRuntimeModelSkipReason("openai", "gpt-test", "web_grounding_openai")?.kind).toBe("capability_unsupported");
    expect(getRuntimeModelSkipReason("openai", "gpt-test", "route_classifier")).toBeNull();
  });

  it("quarantines authentication, billing, and provider-transport failures across the whole provider", async () => {
    process.env.MODEL_HEALTH_AUTH_FAILURE_MS = "60000";
    process.env.MODEL_HEALTH_CREDITS_EXHAUSTED_MS = "60000";
    process.env.MODEL_HEALTH_TRANSIENT_MS = "60000";
    const {
      clearRuntimeModelHealth,
      getRuntimeModelSkipReason,
      getRuntimeProviderSkipReason,
      markRuntimeModelFailure,
      markRuntimeModelSuccess,
    } = await import("../../server/lib/runtime/providers/runtime-model-cascade");

    for (const kind of ["auth_failure", "credits_exhausted", "provider_transient"] as const) {
      clearRuntimeModelHealth();
      markRuntimeModelFailure("openai", "gpt-test", "route_classifier", kind, kind);
      expect(getRuntimeProviderSkipReason("openai")?.kind).toBe(kind);
      expect(getRuntimeModelSkipReason("openai", "other-model", "final_synthesis")?.kind).toBe(kind);
      markRuntimeModelSuccess("openai", "gpt-test", "route_classifier");
      expect(getRuntimeProviderSkipReason("openai")).toBeNull();
    }
  });

  it("clears a provider-wide quarantine when a later boot probe succeeds", async () => {
    const {
      applyProbeModelResult,
      clearRuntimeModelHealth,
      getRuntimeProviderSkipReason,
      markRuntimeModelFailure,
    } = await import("../../server/lib/runtime/providers/runtime-model-cascade");

    clearRuntimeModelHealth();
    markRuntimeModelFailure("openai", "gpt-test", "runtime", "auth_failure", "bad credential");
    expect(getRuntimeProviderSkipReason("openai")?.kind).toBe("auth_failure");

    applyProbeModelResult("openai", "gpt-test", true);
    expect(getRuntimeProviderSkipReason("openai")).toBeNull();
  });


  it("promotes repeated empty output to a temporary cross-role model quarantine", async () => {
    process.env.MODEL_HEALTH_SYSTEMIC_EMPTY_THRESHOLD = "3";
    process.env.MODEL_HEALTH_SYSTEMIC_EMPTY_WINDOW_MS = "60000";
    const {
      clearRuntimeModelHealth,
      getRuntimeModelSkipReason,
      markRuntimeModelFailure,
    } = await import("../../server/lib/runtime/providers/runtime-model-cascade");

    clearRuntimeModelHealth();
    markRuntimeModelFailure("openai", "gpt-test", "route_classifier", "empty_output", "empty 1");
    markRuntimeModelFailure("openai", "gpt-test", "route_classifier", "empty_output", "empty 2");
    expect(getRuntimeModelSkipReason("openai", "gpt-test", "final_synthesis")).toBeNull();

    markRuntimeModelFailure("openai", "gpt-test", "route_classifier", "empty_output", "empty 3");
    expect(getRuntimeModelSkipReason("openai", "gpt-test", "final_synthesis")?.kind).toBe("empty_output");
  });


  it("isolates request-scoped credential attempts from shared health quarantine and recovery", async () => {
    process.env.OPENAI_DEFAULT_MODEL = "openai-strongest";
    process.env.OPENAI_FLAGSHIP_FALLBACK_MODEL = "openai-strongest";
    process.env.OPENAI_MINI_MODEL = "openai-mini";
    process.env.OPENAI_4O_MODEL = "openai-legacy";
    process.env.OPENAI_4O_MINI_MODEL = "openai-legacy-mini";
    const {
      clearRuntimeModelHealth,
      executeRuntimeModelWaterfall,
      getRuntimeProviderSkipReason,
      markRuntimeModelFailure,
    } = await import("../../server/lib/runtime/providers/runtime-model-cascade");

    clearRuntimeModelHealth();
    markRuntimeModelFailure("openai", "openai-strongest", "runtime", "auth_failure", "operator key invalid");
    expect(getRuntimeProviderSkipReason("openai")?.kind).toBe("auth_failure");

    const execution = await executeRuntimeModelWaterfall({
      primaryProvider: "openai",
      providers: ["openai"],
      role: "route_classifier",
      healthScope: "byok:openai:test-scope",
      execute: async ({ model }) => ({ model, output: "byok success" }),
      classifyError: () => "unknown",
    });

    expect(execution.model).toBe("openai-strongest");
    expect(execution.attempts[0]).toMatchObject({
      outcome: "success",
      healthScope: "byok:openai:test-scope",
    });
    // A BYOK success must not clear an operator-credential quarantine.
    expect(getRuntimeProviderSkipReason("openai")?.kind).toBe("auth_failure");

    clearRuntimeModelHealth();
    await expect(executeRuntimeModelWaterfall({
      primaryProvider: "openai",
      providers: ["openai"],
      role: "route_classifier",
      healthScope: "byok:openai:test-scope",
      execute: async () => {
        throw Object.assign(new Error("BYOK invalid"), { status: 401 });
      },
      classifyError: () => "auth_failure",
    })).rejects.toThrow(/Exhausted runtime cascade/);
    // A BYOK failure is remembered only for that credential scope and must
    // not poison the shared operator provider.
    expect(getRuntimeProviderSkipReason("openai")).toBeNull();
    expect(getRuntimeProviderSkipReason("openai", "byok:openai:test-scope")?.kind).toBe("auth_failure");
  });

  it("clears systemic empty-output history after a successful shared call", async () => {
    process.env.MODEL_HEALTH_SYSTEMIC_EMPTY_THRESHOLD = "3";
    process.env.MODEL_HEALTH_SYSTEMIC_EMPTY_WINDOW_MS = "60000";
    const {
      clearRuntimeModelHealth,
      getRuntimeModelSkipReason,
      markRuntimeModelFailure,
      markRuntimeModelSuccess,
    } = await import("../../server/lib/runtime/providers/runtime-model-cascade");

    clearRuntimeModelHealth();
    markRuntimeModelFailure("openai", "gpt-test", "route_classifier", "empty_output", "empty 1");
    markRuntimeModelFailure("openai", "gpt-test", "route_classifier", "empty_output", "empty 2");
    markRuntimeModelSuccess("openai", "gpt-test", "route_classifier");
    markRuntimeModelFailure("openai", "gpt-test", "route_classifier", "empty_output", "empty after success");

    expect(getRuntimeModelSkipReason("openai", "gpt-test", "final_synthesis")).toBeNull();
    clearRuntimeModelHealth();
  });

});
