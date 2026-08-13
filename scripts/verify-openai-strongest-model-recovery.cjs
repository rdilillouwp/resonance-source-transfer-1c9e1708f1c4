#!/usr/bin/env node
"use strict";

/**
 * Dependency-light executable proof for the OpenAI adapter's strongest-model
 * preservation behavior. No paid provider is called.
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function loadTypeScript() {
  try {
    return require("typescript");
  } catch (_) {
    return require("/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript");
  }
}

const ts = loadTypeScript();
const ROOT = path.resolve(__dirname, "..");
const SOURCE_ROOT = path.join(ROOT, "server/lib/runtime/providers");
const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "resonance-openai-recovery-"));
const ORIGINAL_ENV = { ...process.env };

Object.assign(process.env, {
  AI_INTEGRATIONS_OPENAI_API_KEY: "managed-key",
  AI_INTEGRATIONS_OPENAI_BASE_URL: "https://managed.example/v1",
  OPENAI_API_KEY: "direct-key",
  PROVIDER_CALL_TIMEOUT_MS: "5000",
  OPENAI_REASONING_MIN_COMPLETION_TOKENS: "512",
});

const state = {
  managed: async () => { throw new Error("managed handler not configured"); },
  direct: async () => { throw new Error("direct handler not configured"); },
  calls: [],
};
global.__RESONANCE_OPENAI_RECOVERY_STUB__ = state;

function ensureDir(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
}

function transpile(sourceName) {
  const sourcePath = path.join(SOURCE_ROOT, sourceName);
  const outputPath = path.join(TEMP_ROOT, sourceName.replace(/\.ts$/, ".js"));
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

function providerError(message, status) {
  return Object.assign(new Error(message), { status });
}

function success(model, output = "same strongest model succeeded") {
  return {
    data: {
      id: `response-${model}`,
      model,
      choices: [{
        message: { content: output, refusal: null },
        finish_reason: "stop",
      }],
      usage: { prompt_tokens: 3, completion_tokens: output ? 4 : 0 },
    },
    response: {
      headers: { get: name => name === "x-request-id" ? `req-${model}` : null },
    },
  };
}

function reset() {
  state.calls.length = 0;
  state.managed = async () => { throw new Error("managed handler not configured"); };
  state.direct = async () => { throw new Error("direct handler not configured"); };
}

function installStubs() {
  write("node_modules/openai/index.js", `
const state = global.__RESONANCE_OPENAI_RECOVERY_STUB__;
class MockOpenAI {
  constructor(options = {}) {
    const lane = options.baseURL ? "managed" : "direct";
    this.chat = { completions: { create: (body, requestOptions) => ({
      withResponse: async () => {
        state.calls.push({ lane, body: { ...body }, signal: requestOptions && requestOptions.signal });
        return state[lane](body, requestOptions);
      }
    }) } };
  }
}
module.exports = MockOpenAI;
module.exports.default = MockOpenAI;
`);
  write("keepalive-transport.js", `exports.resolveProviderCallTimeoutMs = () => 5000;\n`);
}

async function run() {
  installStubs();
  transpile("model-defaults.ts");
  transpile("param-normalizer.ts");
  transpile("openai.ts");
  const { callOpenAI } = require(path.join(TEMP_ROOT, "openai.js"));

  // Managed gateway lacks the strongest model; direct credential gets the same
  // model before the outer runtime waterfall is allowed to demote it.
  reset();
  state.managed = async () => { throw providerError("no access to model gpt-5", 403); };
  state.direct = async body => success(body.model);
  const recovered = await callOpenAI([{ role: "user", content: "test" }], "gpt-5", 128);
  assert.equal(recovered.model, "gpt-5");
  assert.deepEqual(state.calls.map(call => `${call.lane}/${call.body.model}`), [
    "managed/gpt-5",
    "direct/gpt-5",
  ]);

  // A stale direct key must not convert a managed model-scoped failure into a
  // provider-wide auth failure that skips all lower OpenAI models.
  reset();
  const managedModelError = providerError("model_not_found: gpt-5", 404);
  state.managed = async () => { throw managedModelError; };
  state.direct = async () => { throw providerError("invalid direct credential", 401); };
  await assert.rejects(
    callOpenAI([{ role: "user", content: "test" }], "gpt-5", 128),
    error => error === managedModelError,
  );

  // Empty managed output plus a broken optional direct key stays an
  // empty-output result so the outer cascade can try the next OpenAI model.
  reset();
  state.managed = async body => success(body.model, "");
  state.direct = async () => { throw providerError("invalid direct credential", 401); };
  const empty = await callOpenAI([{ role: "user", content: "test" }], "gpt-5", 128);
  assert.equal(empty.output, "");
  assert.equal(empty.model, "gpt-5");

  // Optional request-feature incompatibility retries the SAME strongest model.
  // GPT-5 receives the deterministic temperature first; only that field is
  // removed after an explicit 400 rather than demoting to a weaker model.
  reset();
  let featureAttempt = 0;
  state.managed = async body => {
    featureAttempt += 1;
    if (featureAttempt === 1) {
      assert.equal(body.model, "gpt-5");
      assert.equal(body.temperature, 0);
      throw providerError("temperature is unsupported for this endpoint", 400);
    }
    assert.equal(body.model, "gpt-5");
    assert.equal("temperature" in body, false);
    return success(body.model);
  };
  state.direct = async () => { throw new Error("direct lane must not be needed"); };
  const featureRecovered = await callOpenAI(
    [{ role: "user", content: "test" }],
    "gpt-5",
    128,
    undefined,
    undefined,
    undefined,
    0,
  );
  assert.equal(featureRecovered.model, "gpt-5");
  assert.deepEqual(state.calls.map(call => `${call.lane}/${call.body.model}`), [
    "managed/gpt-5",
    "managed/gpt-5",
  ]);

  // Tiny GPT-5 helper calls receive enough completion budget for visible text
  // and minimal reasoning, preventing false HTTP-200 empty-output demotions.
  reset();
  state.managed = async body => {
    assert.equal(body.model, "gpt-5");
    assert.ok(body.max_completion_tokens >= 512);
    assert.equal(body.reasoning_effort, "minimal");
    return success(body.model, "route");
  };
  state.direct = async () => { throw new Error("direct lane must not be needed"); };
  const helper = await callOpenAI([{ role: "user", content: "classify" }], "gpt-5", 30);
  assert.equal(helper.output, "route");

  console.log("[OPENAI-STRONGEST-MODEL-RECOVERY] PASS (5 adapter scenarios)");
}

run()
  .catch(error => {
    console.error("[OPENAI-STRONGEST-MODEL-RECOVERY] FAIL");
    console.error(error?.stack || error);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
    delete global.__RESONANCE_OPENAI_RECOVERY_STUB__;
    for (const key of Object.keys(process.env)) {
      if (!(key in ORIGINAL_ENV)) delete process.env[key];
    }
    for (const [key, value] of Object.entries(ORIGINAL_ENV)) process.env[key] = value;
  });
