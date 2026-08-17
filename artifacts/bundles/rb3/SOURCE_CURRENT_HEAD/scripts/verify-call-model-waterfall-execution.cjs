#!/usr/bin/env node
"use strict";

/**
 * Executes providers/index.ts with deterministic provider adapters. This proves
 * that the public callModel() entrypoint (not only the pure plan builder) uses
 * the canonical strongest-first model/provider waterfall without paid calls.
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
const SOURCE_ROOT = path.join(ROOT, "server/lib/runtime");
const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "resonance-call-model-"));
const ORIGINAL_ENV = { ...process.env };

Object.assign(process.env, {
  OPENAI_DEFAULT_MODEL: "openai-strongest",
  OPENAI_FLAGSHIP_FALLBACK_MODEL: "openai-strongest",
  OPENAI_MINI_MODEL: "openai-mini",
  OPENAI_4O_MODEL: "openai-legacy",
  OPENAI_4O_MINI_MODEL: "openai-legacy-mini",
  ANTHROPIC_DEFAULT_MODEL: "anthropic-strongest",
  ANTHROPIC_STANDARD_FALLBACK_MODEL: "anthropic-strongest",
  ANTHROPIC_FALLBACK_MODEL: "anthropic-lower",
  GEMINI_DEFAULT_MODEL: "gemini-strongest",
  GEMINI_STANDARD_FALLBACK_MODEL: "gemini-strongest",
  GEMINI_FLASH_LITE_MODEL: "gemini-lite",
  GEMINI_2_FLASH_MODEL: "gemini-second",
  GEMINI_15_FLASH_MODEL: "gemini-legacy",
  FAILOVER_PROVIDER_PRIORITY: "openai,gemini,anthropic",
  AI_INTEGRATIONS_OPENAI_API_KEY: "operator-openai",
  AI_INTEGRATIONS_OPENAI_BASE_URL: "https://managed.invalid/v1",
  GEMINI_API_KEY: "operator-gemini",
  ANTHROPIC_API_KEY: "operator-anthropic",
  RUNTIME_HELPER_MODEL_ATTEMPT_TIMEOUT_MS: "1000",
  RUNTIME_MODEL_ATTEMPT_TIMEOUT_MS: "1000",
  RUNTIME_GENERATION_MODEL_ATTEMPT_TIMEOUT_MS: "1000",
});

const state = {
  calls: [],
  openai: async (_messages, model) => success("openai", model, "openai ok"),
  gemini: async (_messages, _apiKey, model) => success("gemini", model, "gemini ok"),
  anthropic: async (_messages, _apiKey, model) => success("anthropic", model, "anthropic ok"),
};
global.__RESONANCE_MODEL_WATERFALL_STUBS__ = state;

function ensureDir(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
}

function transpile(sourceRel, outputRel = sourceRel.replace(/\.ts$/, ".js")) {
  const sourcePath = path.join(SOURCE_ROOT, sourceRel);
  const outputPath = path.join(TEMP_ROOT, outputRel);
  ensureDir(outputPath);
  const result = ts.transpileModule(fs.readFileSync(sourcePath, "utf8"), {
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

function write(rel, content) {
  const file = path.join(TEMP_ROOT, rel);
  ensureDir(file);
  fs.writeFileSync(file, content);
}

function success(provider, model, output) {
  state.calls.push(`${provider}/${model}`);
  return {
    output,
    promptTokens: 1,
    completionTokens: 1,
    model,
    finishReason: "stop",
    providerRequestId: `${provider}:req:${model}`,
  };
}

function providerError(message, status) {
  return Object.assign(new Error(message), { status });
}

function resetAdapters() {
  state.calls.length = 0;
  state.openai = async (_messages, model) => success("openai", model, "openai ok");
  state.gemini = async (_messages, _apiKey, model) => success("gemini", model, "gemini ok");
  state.anthropic = async (_messages, _apiKey, model) => success("anthropic", model, "anthropic ok");
}

function installStubs() {
  write("providers/openai.js", `
const state = global.__RESONANCE_MODEL_WATERFALL_STUBS__;
exports.callOpenAI = (...args) => state.openai(...args);
`);
  write("providers/anthropic.js", `
const state = global.__RESONANCE_MODEL_WATERFALL_STUBS__;
exports.callAnthropic = (...args) => state.anthropic(...args);
`);
  write("providers/gemini.js", `
const state = global.__RESONANCE_MODEL_WATERFALL_STUBS__;
exports.callGemini = (...args) => state.gemini(...args);
`);
  write("feature-flags.js", `exports.featureFlags = { reasoningEscalationEnabled: false };\n`);
  write("prompt-inspector.js", `exports.inspectOutgoingPrompt = () => {};\n`);
  write("concurrency-throttle.js", `
class QueueAbortError extends Error {}
class ProviderCapTimeoutError extends Error {}
exports.QueueAbortError = QueueAbortError;
exports.ProviderCapTimeoutError = ProviderCapTimeoutError;
exports.WorkloadClass = { PHASE: "phase", SYNTHESIS: "synthesis", REPAIR: "repair", BACKGROUND: "background" };
exports.withConcurrencyThrottle = async fn => fn();
exports.tryAcquireBatchToken = () => null;
exports.acquireProviderSlot = async () => () => {};
`);
  write("providers/request-fingerprint.js", `
const crypto = require("node:crypto");
exports.computeRequestFingerprint = input => "fp:" + crypto.createHash("sha256").update(JSON.stringify(input)).digest("hex");
exports.deriveCredentialScope = (provider, key) => key
  ? "byok:" + provider + ":" + crypto.createHash("sha256").update(String(key)).digest("hex")
  : "operator";
`);
  write("providers/coalescer.js", `
exports.coalesceInFlight = async (_fingerprint, execute) => ({ result: await execute(), coalesced: false });
exports.getCoalescerMetrics = () => ({});
exports.resetCoalescerMetrics = () => {};
exports.getInFlightCount = () => 0;
`);
  write("providers/keepalive-transport.js", `
exports.isKeepAliveEnabled = () => false;
exports.getKeepAlivePoolConfig = () => ({});
exports.getKeepAlivePoolMetrics = () => ({});
exports.resolveProviderCallTimeoutMs = () => 1000;
`);
}

async function run() {
  installStubs();
  transpile("providers/model-defaults.ts");
  transpile("providers/runtime-model-cascade.ts");
  transpile("providers/index.ts");

  const providers = require(path.join(TEMP_ROOT, "providers/index.js"));
  const health = require(path.join(TEMP_ROOT, "providers/runtime-model-cascade.js"));
  const baseOptions = {
    provider: "openai",
    role: "route_classifier",
    messages: [{ role: "user", content: "classify" }],
    noCoalesce: true,
    skipInspection: true,
  };

  // Public callModel starts with the strongest approved OpenAI model.
  health.clearRuntimeModelHealth();
  resetAdapters();
  const strongest = await providers.callModel(baseOptions);
  assert.equal(strongest.provider, "openai");
  assert.equal(strongest.model, "openai-strongest");
  assert.deepEqual(state.calls, ["openai/openai-strongest"]);

  // Empty visible output demotes to the next OpenAI model, not a benchmark-only
  // shortcut and not a permanent deletion from the cascade.
  health.clearRuntimeModelHealth();
  resetAdapters();
  state.openai = async (_messages, model) => {
    if (model === "openai-strongest") return success("openai", model, "");
    return success("openai", model, "usable");
  };
  const afterEmpty = await providers.callModel(baseOptions);
  assert.equal(afterEmpty.provider, "openai");
  assert.equal(afterEmpty.model, "openai-mini");
  assert.deepEqual(state.calls, [
    "openai/openai-strongest",
    "openai/openai-mini",
  ]);
  assert.equal(afterEmpty.modelCascade.attempts[0].failureKind, "empty_output");

  // Model-level entitlement errors continue within the same provider.
  health.clearRuntimeModelHealth();
  resetAdapters();
  state.openai = async (_messages, model) => {
    state.calls.push(`openai/${model}`);
    if (model === "openai-strongest") {
      throw providerError("model_not_found: openai-strongest", 404);
    }
    return {
      output: "usable",
      promptTokens: 1,
      completionTokens: 1,
      model,
      finishReason: "stop",
    };
  };
  const afterModelUnavailable = await providers.callModel(baseOptions);
  assert.equal(afterModelUnavailable.provider, "openai");
  assert.equal(afterModelUnavailable.model, "openai-mini");
  assert.deepEqual(state.calls, [
    "openai/openai-strongest",
    "openai/openai-mini",
  ]);

  // Provider-wide auth failure skips the provider's weaker models and restarts
  // at the next configured provider's strongest approved model.
  health.clearRuntimeModelHealth();
  resetAdapters();
  state.openai = async (_messages, model) => {
    state.calls.push(`openai/${model}`);
    throw providerError("invalid operator credential", 401);
  };
  const afterAuth = await providers.callModel({ ...baseOptions, role: "final_synthesis" });
  assert.equal(afterAuth.provider, "gemini");
  assert.equal(afterAuth.model, "gemini-strongest");
  assert.deepEqual(state.calls, [
    "openai/openai-strongest",
    "gemini/gemini-strongest",
  ]);

  // Exact-mode benchmark/control calls stay exact and never enter the runtime
  // cascade. This is the only intentional separation from production routing.
  health.clearRuntimeModelHealth();
  resetAdapters();
  const exact = await providers.callModel({
    ...baseOptions,
    role: "benchmark_control",
    modelSelectionMode: "exact",
    providerFallback: false,
    model: "openai-legacy",
  });
  assert.equal(exact.model, "openai-legacy");
  assert.equal(exact.modelCascade, undefined);
  assert.deepEqual(state.calls, ["openai/openai-legacy"]);

  // Exact mode fails closed unless both the exact model and no-provider-fallback
  // contract are explicit.
  await assert.rejects(
    providers.callModel({
      ...baseOptions,
      role: "benchmark_control",
      modelSelectionMode: "exact",
      model: "openai-legacy",
    }),
    /providerFallback=false/,
  );
  await assert.rejects(
    providers.callModel({
      ...baseOptions,
      role: "benchmark_control",
      modelSelectionMode: "exact",
      providerFallback: false,
    }),
    /name the exact model/,
  );

  // Production runtime callers cannot disable the cross-provider waterfall.
  state.calls.length = 0;
  await assert.rejects(
    providers.callModel({
      ...baseOptions,
      providerFallback: false,
    }),
    /may not disable provider fallback/,
  );
  assert.deepEqual(state.calls, []);

  // Missing semantic roles are rejected before any paid provider call.
  state.calls.length = 0;
  await assert.rejects(
    providers.callModel({
      provider: "openai",
      messages: [{ role: "user", content: "bad caller" }],
      noCoalesce: true,
      skipInspection: true,
    }),
    /stable semantic role/,
  );
  assert.deepEqual(state.calls, []);

  console.log("[CALL-MODEL-WATERFALL-EXECUTION] PASS (8 public callModel scenarios)");
}

run()
  .catch(error => {
    console.error("[CALL-MODEL-WATERFALL-EXECUTION] FAIL");
    console.error(error?.stack || error);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
    delete global.__RESONANCE_MODEL_WATERFALL_STUBS__;
    for (const key of Object.keys(process.env)) {
      if (!(key in ORIGINAL_ENV)) delete process.env[key];
    }
    for (const [key, value] of Object.entries(ORIGINAL_ENV)) process.env[key] = value;
  });
