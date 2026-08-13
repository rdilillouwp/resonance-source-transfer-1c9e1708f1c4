#!/usr/bin/env node
"use strict";

/**
 * Dependency-light executable proof for the canonical runtime waterfall.
 *
 * This script compiles only the model-defaults and cascade modules into a
 * temporary CommonJS directory, then exercises the production implementation
 * directly. It intentionally does not call a paid provider.
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function loadTypeScript() {
  try {
    return require("typescript");
  } catch (_) {
    // Artifact-container fallback. Replit/npm install uses the project dependency.
    return require("/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript");
  }
}

const ts = loadTypeScript();

const ROOT = path.resolve(__dirname, "..");
const PROVIDER_ROOT = path.join(ROOT, "server/lib/runtime/providers");
const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "resonance-model-waterfall-"));
const ORIGINAL_ENV = { ...process.env };

const TEST_ENV = {
  OPENAI_DEFAULT_MODEL: "openai-strongest",
  OPENAI_FLAGSHIP_FALLBACK_MODEL: "openai-strongest",
  OPENAI_MINI_MODEL: "openai-mini",
  OPENAI_4O_MODEL: "openai-legacy",
  OPENAI_4O_MINI_MODEL: "openai-legacy-mini",
  ANTHROPIC_DEFAULT_MODEL: "anthropic-strongest",
  ANTHROPIC_STANDARD_FALLBACK_MODEL: "anthropic-strongest",
  ANTHROPIC_FALLBACK_MODEL: "anthropic-lower",
  ANTHROPIC_BUDGET_FAILOVER_MODEL: "anthropic-lower",
  GEMINI_DEFAULT_MODEL: "gemini-strongest",
  GEMINI_STANDARD_FALLBACK_MODEL: "gemini-strongest",
  GEMINI_FLASH_LITE_MODEL: "gemini-lite",
  GEMINI_2_FLASH_MODEL: "gemini-second",
  GEMINI_15_FLASH_MODEL: "gemini-legacy",
  FAILOVER_PROVIDER_PRIORITY: "openai,gemini,anthropic",
  MODEL_HEALTH_SYSTEMIC_EMPTY_THRESHOLD: "3",
  MODEL_HEALTH_SYSTEMIC_EMPTY_WINDOW_MS: "60000",
  MODEL_HEALTH_EMPTY_OUTPUT_MS: "60000",
  MODEL_HEALTH_MODEL_UNAVAILABLE_MS: "60000",
  MODEL_HEALTH_AUTH_FAILURE_MS: "60000",
};

function compile(sourceName) {
  const sourcePath = path.join(PROVIDER_ROOT, sourceName);
  const outputPath = path.join(TEMP_ROOT, sourceName.replace(/\.ts$/, ".js"));
  const source = fs.readFileSync(sourcePath, "utf8");
  const result = ts.transpileModule(source, {
    fileName: sourcePath,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      moduleResolution: ts.ModuleResolutionKind.Node10,
      esModuleInterop: true,
      strict: true,
    },
  });
  const errors = (result.diagnostics || []).filter(
    diagnostic => diagnostic.category === ts.DiagnosticCategory.Error,
  );
  if (errors.length > 0) {
    throw new Error(errors.map(diagnostic =>
      ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
    ).join("\n"));
  }
  fs.writeFileSync(outputPath, result.outputText);
}

async function expectExhausted(promise, cascade) {
  try {
    await promise;
    assert.fail("Expected runtime cascade exhaustion");
  } catch (error) {
    assert.equal(cascade.isRuntimeModelCascadeExhaustedError(error), true);
    return error;
  }
}

async function run() {
  Object.assign(process.env, TEST_ENV);
  compile("model-defaults.ts");
  compile("runtime-model-cascade.ts");
  const cascade = require(path.join(TEMP_ROOT, "runtime-model-cascade.js"));

  assert.deepEqual(cascade.getProviderModelPriority("openai"), [
    "openai-strongest",
    "openai-mini",
    "openai-legacy",
    "openai-legacy-mini",
  ]);
  assert.deepEqual(cascade.getProviderModelPriority("gemini"), [
    "gemini-strongest",
    "gemini-lite",
    "gemini-second",
    "gemini-legacy",
  ]);
  assert.deepEqual(cascade.getProviderModelPriority("anthropic"), [
    "anthropic-strongest",
    "anthropic-lower",
  ]);
  assert.deepEqual(cascade.getRuntimeProviderPriority("openai"), [
    "openai",
    "gemini",
    "anthropic",
  ]);

  // Strongest model succeeds: no lower model/provider is touched.
  cascade.clearRuntimeModelHealth();
  const strongestCalls = [];
  const strongest = await cascade.executeRuntimeModelWaterfall({
    primaryProvider: "openai",
    role: "route_classifier",
    execute: async candidate => {
      strongestCalls.push(`${candidate.provider}/${candidate.model}`);
      return { output: "ok" };
    },
    classifyError: () => "unknown",
    validateResult: value => value.output ? { ok: true } : { ok: false, failureKind: "empty_output" },
  });
  assert.equal(strongest.provider, "openai");
  assert.equal(strongest.model, "openai-strongest");
  assert.deepEqual(strongestCalls, ["openai/openai-strongest"]);

  // Empty output demotes within the same provider before crossing providers.
  cascade.clearRuntimeModelHealth();
  const emptyCalls = [];
  const afterEmpty = await cascade.executeRuntimeModelWaterfall({
    primaryProvider: "openai",
    role: "route_classifier",
    execute: async candidate => {
      emptyCalls.push(`${candidate.provider}/${candidate.model}`);
      return { output: candidate.model === "openai-strongest" ? "" : "usable" };
    },
    classifyError: () => "unknown",
    validateResult: value => value.output.trim()
      ? { ok: true }
      : { ok: false, failureKind: "empty_output", error: new Error("empty") },
  });
  assert.equal(afterEmpty.provider, "openai");
  assert.equal(afterEmpty.model, "openai-mini");
  assert.deepEqual(emptyCalls, [
    "openai/openai-strongest",
    "openai/openai-mini",
  ]);

  // Model entitlement failure demotes within OpenAI; it does not disable OpenAI.
  cascade.clearRuntimeModelHealth();
  const entitlementCalls = [];
  const afterEntitlement = await cascade.executeRuntimeModelWaterfall({
    primaryProvider: "openai",
    role: "final_synthesis",
    execute: async candidate => {
      entitlementCalls.push(`${candidate.provider}/${candidate.model}`);
      if (candidate.model === "openai-strongest") {
        throw new Error("model unavailable");
      }
      return "usable";
    },
    classifyError: error => String(error).includes("unavailable")
      ? "model_unavailable"
      : "unknown",
  });
  assert.equal(afterEntitlement.provider, "openai");
  assert.equal(afterEntitlement.model, "openai-mini");
  assert.deepEqual(entitlementCalls, [
    "openai/openai-strongest",
    "openai/openai-mini",
  ]);

  // Provider credential failure jumps to the next provider's strongest model.
  cascade.clearRuntimeModelHealth();
  const authCalls = [];
  const afterAuth = await cascade.executeRuntimeModelWaterfall({
    primaryProvider: "openai",
    role: "final_synthesis",
    execute: async candidate => {
      authCalls.push(`${candidate.provider}/${candidate.model}`);
      if (candidate.provider === "openai") throw new Error("invalid credential");
      return "usable";
    },
    classifyError: error => String(error).includes("credential")
      ? "auth_failure"
      : "unknown",
  });
  assert.equal(afterAuth.provider, "gemini");
  assert.equal(afterAuth.model, "gemini-strongest");
  assert.deepEqual(authCalls, [
    "openai/openai-strongest",
    "gemini/gemini-strongest",
  ]);

  // Exhausting all models of one provider restarts at the next provider's strongest.
  cascade.clearRuntimeModelHealth();
  const crossProviderCalls = [];
  const crossProvider = await cascade.executeRuntimeModelWaterfall({
    primaryProvider: "openai",
    role: "phase:analysis",
    execute: async candidate => {
      crossProviderCalls.push(`${candidate.provider}/${candidate.model}`);
      if (candidate.provider === "openai") throw new Error("model unavailable");
      return "usable";
    },
    classifyError: () => "model_unavailable",
  });
  assert.equal(crossProvider.provider, "gemini");
  assert.equal(crossProvider.model, "gemini-strongest");
  assert.deepEqual(crossProviderCalls, [
    "openai/openai-strongest",
    "openai/openai-mini",
    "openai/openai-legacy",
    "openai/openai-legacy-mini",
    "gemini/gemini-strongest",
  ]);

  // BYOK failure remains isolated from the operator credential health scope.
  cascade.clearRuntimeModelHealth();
  cascade.markRuntimeProviderFailure(
    "openai",
    "auth_failure",
    "bad BYOK",
    "byok:openai:test-user",
  );
  assert.equal(
    cascade.getRuntimeProviderSkipReason("openai", "byok:openai:test-user").kind,
    "auth_failure",
  );
  assert.equal(cascade.getRuntimeProviderSkipReason("openai", "operator"), null);

  // Three empty responses promote one model to a cross-role quarantine in the
  // same credential scope. A later success clears the systemic quarantine while
  // preserving any still-active role-specific evidence for the prompts that
  // actually failed.
  cascade.clearRuntimeModelHealth();
  cascade.markRuntimeModelFailure("openai", "openai-mini", "role-a", "empty_output", "empty 1");
  cascade.markRuntimeModelFailure("openai", "openai-mini", "role-b", "empty_output", "empty 2");
  cascade.markRuntimeModelFailure("openai", "openai-mini", "role-c", "empty_output", "empty 3");
  assert.equal(
    cascade.getRuntimeModelSkipReason("openai", "openai-mini", "unrelated-role").kind,
    "empty_output",
  );
  cascade.markRuntimeModelSuccess("openai", "openai-mini", "unrelated-role");
  assert.equal(
    cascade.getRuntimeModelSkipReason("openai", "openai-mini", "unrelated-role"),
    null,
  );
  assert.equal(
    cascade.getRuntimeModelSkipReason("openai", "openai-mini", "role-a").kind,
    "empty_output",
  );

  // Invalid caller requests fail immediately; the cascade must not spend money
  // replaying a programming error across every model/provider.
  cascade.clearRuntimeModelHealth();
  const invalidCalls = [];
  await assert.rejects(
    cascade.executeRuntimeModelWaterfall({
      primaryProvider: "openai",
      role: "quality_gate",
      execute: async candidate => {
        invalidCalls.push(`${candidate.provider}/${candidate.model}`);
        throw new Error("invalid schema");
      },
      classifyError: () => "request_invalid",
    }),
    /invalid schema/,
  );
  assert.deepEqual(invalidCalls, ["openai/openai-strongest"]);

  // Exhausted errors retain the exact attempted path for attribution/debugging.
  cascade.clearRuntimeModelHealth();
  const exhausted = await expectExhausted(
    cascade.executeRuntimeModelWaterfall({
      primaryProvider: "anthropic",
      providers: ["anthropic"],
      role: "semantic_verifier",
      execute: async () => { throw new Error("missing"); },
      classifyError: () => "model_unavailable",
    }),
    cascade,
  );
  assert.deepEqual(exhausted.attempts.map(attempt => attempt.model), [
    "anthropic-strongest",
    "anthropic-lower",
  ]);

  console.log("[MODEL-WATERFALL-EXECUTION] PASS (9 production cascade scenarios)");
}

run()
  .catch(error => {
    console.error("[MODEL-WATERFALL-EXECUTION] FAIL");
    console.error(error?.stack || error);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
    for (const key of Object.keys(TEST_ENV)) {
      if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
      else process.env[key] = ORIGINAL_ENV[key];
    }
  });
