import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import * as ts from "typescript";

const ROOT = resolve(process.cwd());
const SERVER_ROOT = join(ROOT, "server");
const RUNTIME_ROOT = join(SERVER_ROOT, "lib/runtime");
const BENCHMARK_ROOT = join(SERVER_ROOT, "lib/benchmark");

function tsFiles(root: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(root)) {
    const full = join(root, name);
    const stat = statSync(full);
    if (stat.isDirectory()) out.push(...tsFiles(full));
    else if (name.endsWith(".ts")) out.push(full);
  }
  return out;
}

function text(file: string): string {
  return readFileSync(file, "utf8");
}

interface CallModelSite {
  file: string;
  line: number;
  properties: Set<string>;
  exact: boolean;
  providerFallbackFalse: boolean;
}

function unwrapExpression(node: ts.Expression): ts.Expression {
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

function callModelSites(root: string): CallModelSite[] {
  const sites: CallModelSite[] = [];
  for (const file of tsFiles(root)) {
    const sourceText = text(file);
    const source = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true);
    const objectVariables = new Map<string, ts.ObjectLiteralExpression>();

    const collectVariables = (node: ts.Node): void => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer
      ) {
        const initializer = unwrapExpression(node.initializer);
        if (ts.isObjectLiteralExpression(initializer)) {
          objectVariables.set(node.name.text, initializer);
        }
      }
      ts.forEachChild(node, collectVariables);
    };
    collectVariables(source);

    const resolveObjectLiteral = (expression: ts.Expression): ts.ObjectLiteralExpression | null => {
      const unwrapped = unwrapExpression(expression);
      if (ts.isObjectLiteralExpression(unwrapped)) return unwrapped;
      if (ts.isIdentifier(unwrapped)) return objectVariables.get(unwrapped.text) ?? null;
      return null;
    };

    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "callModel"
      ) {
        const first = node.arguments[0];
        const object = first ? resolveObjectLiteral(first) : null;
        const properties = new Set<string>();
        let exact = false;
        let providerFallbackFalse = false;
        if (object) {
          for (const property of object.properties) {
            if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) continue;
            const name = property.name.getText(source).replace(/^['"]|['"]$/g, "");
            properties.add(name);
            if (ts.isPropertyAssignment(property)) {
              const initializer = unwrapExpression(property.initializer).getText(source).replace(/["']/g, "");
              if (name === "modelSelectionMode" && initializer === "exact") exact = true;
              if (name === "providerFallback" && initializer === "false") providerFallbackFalse = true;
            }
          }
        }
        sites.push({
          file,
          line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
          properties,
          exact,
          providerFallbackFalse,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return sites;
}

function display(site: CallModelSite): string {
  return `${relative(ROOT, site.file)}:${site.line}`;
}

describe("runtime model-selection architecture contract", () => {
  it("requires every callModel invocation to declare a stable semantic role", () => {
    const offenders = callModelSites(SERVER_ROOT)
      .filter(site => !site.properties.has("role"))
      .map(display);
    expect(offenders).toEqual([]);
  });

  it("requires exact-model instruments to name a model and disable provider fallback", () => {
    const offenders = callModelSites(SERVER_ROOT)
      .filter(site => site.exact)
      .filter(site => !site.properties.has("model") || !site.providerFallbackFalse)
      .map(display);
    expect(offenders).toEqual([]);
  });


  it("does not allow runtime calls to disable the cross-provider waterfall", () => {
    const offenders = callModelSites(SERVER_ROOT)
      .filter(site => site.providerFallbackFalse && !site.exact)
      .map(display);
    expect(offenders).toEqual([]);
  });

  it("does not allow production runtime call sites to opt out into exact-model mode", () => {
    const exactModeAllowed = new Set([
      join(RUNTIME_ROOT, "providers/index.ts"),
      // Baseline is an explicit control/replay surface, not RESONANCE runtime
      // cognition; its recorded model must be replayed exactly.
      join(RUNTIME_ROOT, "baseline-runner.ts"),
    ]);
    const offenders = callModelSites(RUNTIME_ROOT)
      .filter(site => site.exact && !exactModeAllowed.has(site.file))
      .map(display);

    expect(offenders).toEqual([]);
  });

  it("does not let production roles own a local model pin", () => {
    const allowedModelHint = new Set([
      join(RUNTIME_ROOT, "providers/index.ts"),
      // Baseline is a recorded control/replay surface and intentionally targets
      // its recorded provider/model exactly rather than acting as RESONANCE.
      join(RUNTIME_ROOT, "baseline-runner.ts"),
    ]);
    const offenders = callModelSites(RUNTIME_ROOT)
      .filter(site => site.properties.has("model") && !allowedModelHint.has(site.file))
      .map(display);

    expect(offenders).toEqual([]);
  });

  it("does not bypass the canonical provider layer with direct provider function calls", () => {
    const allowedPrefix = join(RUNTIME_ROOT, "providers") + "/";
    const offenders = tsFiles(SERVER_ROOT)
      .filter(file => !file.startsWith(allowedPrefix))
      .filter(file => /\b(callOpenAI|callAnthropic|callGemini)\s*\(/.test(text(file)))
      .map(file => relative(ROOT, file));

    expect(offenders).toEqual([]);
  });

  it("keeps lower-tier text-model constants out of production runtime call sites", () => {
    const offenders = tsFiles(RUNTIME_ROOT)
      .filter(file => !file.includes("/providers/"))
      .filter(file => /\b(?:OPENAI_MINI_MODEL|OPENAI_4O_MODEL|OPENAI_4O_MINI_MODEL|ANTHROPIC_FALLBACK_MODEL|ANTHROPIC_BUDGET_FAILOVER_MODEL|GEMINI_FLASH_LITE_MODEL|GEMINI_2_FLASH_MODEL|GEMINI_15_FLASH_MODEL)\b/.test(text(file)))
      .map(file => relative(ROOT, file));
    expect(offenders).toEqual([]);
  });

  it("keeps phase execution on the one canonical model/provider waterfall", () => {
    const source = text(join(RUNTIME_ROOT, "retry-manager.ts"));
    expect(source).not.toContain("getFailoverProviders");
    expect(source).not.toMatch(/providerFallback\s*:\s*false/);
    expect(source).not.toMatch(/ANTHROPIC_BUDGET_FAILOVER_MODEL|OPENAI_MINI_MODEL/);
    expect(source).toContain("signal => callModel({");
  });

  it("keeps the route classifier on the shared runtime cascade rather than a local cheap-first list", () => {
    const source = text(join(RUNTIME_ROOT, "llm-route-classifier.ts"));
    expect(source).toContain('role: "route_classifier"');
    expect(source).not.toMatch(/OPENAI_MINI_MODEL/);
    expect(source).not.toMatch(/MODEL_CASCADE|modelCascade\s*=|\[\s*OPENAI_.*MODEL/);
  });

  it("keeps web grounding on the generic canonical waterfall with only an explicit capability filter", () => {
    const source = text(join(RUNTIME_ROOT, "web-grounding.ts"));
    expect(source).toContain("executeRuntimeModelWaterfall");
    expect(source).toContain("getRuntimeProviderPriority");
    expect(source).not.toMatch(/for\s*\(const\s+model\s+of\s+getProviderModelPriority/);
    expect(source).not.toMatch(/\bOPENAI_(?:MINI|4O|4O_MINI)_MODEL\b/);
    expect(source).not.toMatch(/\bANTHROPIC_(?:FALLBACK|BUDGET_FAILOVER)_MODEL\b/);
  });

  it("isolates BYOK model health by credential scope instead of poisoning operator health", () => {
    const cascade = text(join(RUNTIME_ROOT, "providers/runtime-model-cascade.ts"));
    const providerIndex = text(join(RUNTIME_ROOT, "providers/index.ts"));
    expect(cascade).toContain("healthScope");
    expect(providerIndex).toContain("runtimeAttemptHealthScope");
    expect(providerIndex).toContain("deriveCredentialScope");
  });

  it("keeps the unused Replit demo chat router disconnected from production routing", () => {
    const offenders = tsFiles(SERVER_ROOT)
      .filter(file => !file.includes("/replit_integrations/chat/"))
      .filter(file => /\bregisterChatRoutes\b/.test(text(file)))
      .map(file => relative(ROOT, file));
    expect(offenders).toEqual([]);
  });

  it("keeps final synthesis on callModel so synthesis cannot own a separate provider/model waterfall", () => {
    const source = text(join(RUNTIME_ROOT, "final-answer-synthesizer.ts"));
    expect(source).toMatch(/\bcallModel\s*\(/);
    expect(source).not.toMatch(/\bcallOpenAI\s*\(/);
    expect(source).not.toMatch(/\bcallAnthropic\s*\(/);
    expect(source).not.toMatch(/\bcallGemini\s*\(/);
  });

  it("requires benchmark control/judge callModel invocations to use exact-model mode", () => {
    const offenders = callModelSites(BENCHMARK_ROOT)
      .filter(site => !site.exact)
      .map(display);
    expect(offenders).toEqual([]);
  });

  it("keeps the benchmark candidate on normal runtime routing without an exact model override", () => {
    const source = text(join(BENCHMARK_ROOT, "runner.ts"));
    const pipelineStart = source.indexOf("export async function runPipelineForBenchmark");
    const pipelineEnd = source.indexOf("export async function runBenchmark", pipelineStart);
    const pipeline = source.slice(pipelineStart, pipelineEnd);

    expect(pipeline).not.toContain("modelSelectionMode");
    expect(pipeline).not.toContain("providerFallback");
    expect(pipeline).toContain("the canonical production");
    expect(pipeline).not.toMatch(/advanceSession\([^;]*,\s*model\s*\)/s);
  });
});
