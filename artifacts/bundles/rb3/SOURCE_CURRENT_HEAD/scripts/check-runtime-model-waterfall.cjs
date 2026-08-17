#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function loadTypeScript() {
  try {
    return require("typescript");
  } catch (_) {
    // Artifact-container fallback. Replit/npm-ci uses the project dependency.
    return require("/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript");
  }
}

const ts = loadTypeScript();
const ROOT = path.resolve(process.cwd());
const SERVER_ROOT = path.join(ROOT, "server");
const RUNTIME_ROOT = path.join(SERVER_ROOT, "lib", "runtime");
const PROVIDER_ROOT = path.join(RUNTIME_ROOT, "providers");
const BENCHMARK_ROOT = path.join(SERVER_ROOT, "lib", "benchmark");

function walkTs(root) {
  const out = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (["node_modules", ".git", "dist", "build"].includes(entry.name)) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) out.push(...walkTs(full));
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

function rel(file) {
  return path.relative(ROOT, file).split(path.sep).join("/");
}

function propertyName(property, source) {
  if (!property.name) return null;
  return property.name.getText(source).replace(/^['"]|['"]$/g, "");
}

function unwrapExpression(node) {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function collectObjectDeclarations(source) {
  const objects = new Map();
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const initializer = unwrapExpression(node.initializer);
      if (ts.isObjectLiteralExpression(initializer)) objects.set(node.name.text, initializer);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return objects;
}

function resolveObjectExpression(expression, objects) {
  const unwrapped = unwrapExpression(expression);
  if (ts.isObjectLiteralExpression(unwrapped)) return unwrapped;
  if (ts.isIdentifier(unwrapped)) return objects.get(unwrapped.text) ?? null;
  return null;
}

function inspectObject(object, source) {
  const properties = new Set();
  const initializers = new Map();
  for (const property of object.properties) {
    if (ts.isPropertyAssignment(property)) {
      const name = propertyName(property, source);
      if (!name) continue;
      properties.add(name);
      initializers.set(name, unwrapExpression(property.initializer).getText(source));
    } else if (ts.isShorthandPropertyAssignment(property)) {
      const name = property.name.text;
      properties.add(name);
      initializers.set(name, name);
    } else if (ts.isSpreadAssignment(property)) {
      properties.add("<spread>");
    }
  }
  return { properties, initializers };
}

function literalValue(raw) {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  const match = value.match(/^['"]([^'"]+)['"]$/);
  return match ? match[1] : null;
}

function isAllowedExactRole(role) {
  if (!role) return false;
  return role.startsWith("benchmark_") ||
    role.startsWith("evaluation_") ||
    role.startsWith("baseline_") ||
    role.startsWith("admin_ab_") ||
    role === "objective_scoring_judge" ||
    role === "session_comparative_analysis_judge";
}

function audit() {
  const violations = [];
  const callSites = [];
  const files = walkTs(SERVER_ROOT);

  for (const file of files) {
    const sourceText = fs.readFileSync(file, "utf8");
    const source = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true);
    const objects = collectObjectDeclarations(source);

    function visit(node) {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "callModel"
      ) {
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        const location = `${rel(file)}:${line}`;
        const first = node.arguments[0];
        const object = first ? resolveObjectExpression(first, objects) : null;
        if (!object) {
          violations.push(`${location} callModel options are not statically resolvable to an object literal`);
          ts.forEachChild(node, visit);
          return;
        }
        const inspected = inspectObject(object, source);
        const role = literalValue(inspected.initializers.get("role"));
        const mode = literalValue(inspected.initializers.get("modelSelectionMode"));
        const providerFallback = inspected.initializers.get("providerFallback")?.trim();
        const exact = mode === "exact";
        callSites.push({ file, location, role, exact, properties: inspected.properties });

        if (!inspected.properties.has("role")) {
          violations.push(`${location} callModel call has no semantic role`);
        }
        if (exact) {
          if (!inspected.properties.has("model")) {
            violations.push(`${location} exact-model call has no model`);
          }
          if (providerFallback !== "false") {
            violations.push(`${location} exact-model call must set providerFallback=false`);
          }
          if (!isAllowedExactRole(role)) {
            violations.push(`${location} exact-model mode is not allowed for runtime role ${role ?? "<dynamic>"}`);
          }
        } else if (providerFallback === "false") {
          violations.push(`${location} production runtime call disables the canonical cross-provider waterfall`);
        }

        const inRuntime = file.startsWith(RUNTIME_ROOT + path.sep);
        const providerFile = file.startsWith(PROVIDER_ROOT + path.sep);
        const baselineFile = file === path.join(RUNTIME_ROOT, "baseline-runner.ts");
        if (inRuntime && exact && !providerFile && !baselineFile) {
          violations.push(`${location} production runtime cognition may not opt into exact-model mode`);
        }
        if (
          inRuntime &&
          inspected.properties.has("model") &&
          !providerFile &&
          !baselineFile
        ) {
          violations.push(`${location} production role owns a local model pin`);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }

  for (const site of callSites) {
    if (site.file.startsWith(BENCHMARK_ROOT + path.sep) && !site.exact) {
      violations.push(`${site.location} benchmark control/judge call must use exact-model mode`);
    }
  }

  for (const file of files) {
    if (file.startsWith(PROVIDER_ROOT + path.sep)) continue;
    const source = fs.readFileSync(file, "utf8");
    if (/\b(callOpenAI|callAnthropic|callGemini)\s*\(/.test(source)) {
      violations.push(`${rel(file)} bypasses the canonical provider layer with a direct provider call`);
    }
  }

  const lowerTierConstants = /\b(?:OPENAI_MINI_MODEL|OPENAI_FLAGSHIP_FALLBACK_MODEL|OPENAI_4O_MODEL|OPENAI_4O_MINI_MODEL|ANTHROPIC_STANDARD_FALLBACK_MODEL|ANTHROPIC_FALLBACK_MODEL|ANTHROPIC_BUDGET_FAILOVER_MODEL|GEMINI_STANDARD_FALLBACK_MODEL|GEMINI_FLASH_LITE_MODEL|GEMINI_2_FLASH_MODEL|GEMINI_15_FLASH_MODEL)\b/;
  for (const file of walkTs(RUNTIME_ROOT)) {
    if (file.startsWith(PROVIDER_ROOT + path.sep)) continue;
    if (lowerTierConstants.test(fs.readFileSync(file, "utf8"))) {
      violations.push(`${rel(file)} imports/uses a lower-tier model constant outside the provider layer`);
    }
  }

  const classifier = fs.readFileSync(path.join(RUNTIME_ROOT, "llm-route-classifier.ts"), "utf8");
  if (!classifier.includes('role: "route_classifier"')) {
    violations.push("route classifier is not wired to canonical role=route_classifier");
  }
  if (/OPENAI_(?:MINI|4O)/.test(classifier) || /CLASSIFIER_MODEL_CANDIDATES/.test(classifier)) {
    violations.push("route classifier still owns a model pin/list");
  }

  const synthesis = fs.readFileSync(path.join(RUNTIME_ROOT, "final-answer-synthesizer.ts"), "utf8");
  if (!/\bcallModel\s*\(/.test(synthesis)) {
    violations.push("final synthesis does not call the canonical model resolver");
  }
  if (/\b(callOpenAI|callAnthropic|callGemini)\s*\(/.test(synthesis)) {
    violations.push("final synthesis owns a separate provider/model fallback path");
  }

  const webGrounding = fs.readFileSync(path.join(RUNTIME_ROOT, "web-grounding.ts"), "utf8");
  if (!webGrounding.includes("executeRuntimeModelWaterfall")) {
    violations.push("web grounding owns a separate production model waterfall");
  }
  if (!webGrounding.includes("getRuntimeProviderPriority")) {
    violations.push("web grounding owns a separate provider priority instead of filtering the canonical order");
  }
  if (/for\s*\(const\s+model\s+of\s+getProviderModelPriority/.test(webGrounding)) {
    violations.push("web grounding iterates provider model priority locally");
  }
  if (/\b(?:OPENAI_MINI_MODEL|OPENAI_4O_MODEL|OPENAI_4O_MINI_MODEL|ANTHROPIC_FALLBACK_MODEL|ANTHROPIC_BUDGET_FAILOVER_MODEL)\b/.test(webGrounding)) {
    violations.push("web grounding owns lower-tier model constants");
  }

  const cascade = fs.readFileSync(path.join(PROVIDER_ROOT, "runtime-model-cascade.ts"), "utf8");
  const providerIndex = fs.readFileSync(path.join(PROVIDER_ROOT, "index.ts"), "utf8");
  if (!cascade.includes("healthScope") || !providerIndex.includes("runtimeAttemptHealthScope")) {
    violations.push("runtime waterfall does not isolate request-scoped/BYOK health from shared operator health");
  }

  const retryManager = fs.readFileSync(path.join(RUNTIME_ROOT, "retry-manager.ts"), "utf8");
  if (/\bgetFailoverProviders\b/.test(retryManager)) {
    violations.push("retry-manager owns a second provider failover loop");
  }
  if (/providerFallback\s*:\s*false/.test(retryManager)) {
    violations.push("retry-manager disables the canonical provider waterfall");
  }
  if (/\b(?:OPENAI|ANTHROPIC|GEMINI)_[A-Z0-9_]*MODEL\b/.test(retryManager)) {
    violations.push("retry-manager owns provider model constants");
  }
  if (!retryManager.includes("signal => callModel({")) {
    violations.push("retry-manager does not pass an aborting phase signal into the canonical callModel waterfall");
  }

  const demoChatImporters = files
    .filter(file => !file.includes(`${path.sep}replit_integrations${path.sep}chat${path.sep}`))
    .filter(file => /\bregisterChatRoutes\b/.test(fs.readFileSync(file, "utf8")))
    .map(rel);
  for (const file of demoChatImporters) {
    violations.push(`${file} registers/imports the hardcoded Replit demo chat route`);
  }

  const benchmarkRunner = fs.readFileSync(path.join(BENCHMARK_ROOT, "runner.ts"), "utf8");
  const start = benchmarkRunner.indexOf("export async function runPipelineForBenchmark");
  const end = benchmarkRunner.indexOf("export async function runBenchmark", start);
  const candidate = benchmarkRunner.slice(start, end < 0 ? undefined : end);
  if (/advanceSession\([^;]*,\s*model\s*\)/s.test(candidate) || candidate.includes("modelSelectionMode")) {
    violations.push("benchmark candidate injects a benchmark-only model override into RESONANCE runtime");
  }

  return { violations, callSiteCount: callSites.length };
}

const result = audit();
if (result.violations.length > 0) {
  console.error(`[MODEL-WATERFALL-CONTRACT] FAIL (${result.violations.length} violation(s))`);
  for (const violation of result.violations) console.error(` - ${violation}`);
  process.exit(1);
}
console.log(`[MODEL-WATERFALL-CONTRACT] PASS (${result.callSiteCount} callModel call site(s) audited)`);
