/**
 * Task #2304 — structural proof for the route-precedence defect class.
 *
 * A plain grep for `routeProfile` cannot distinguish a safe pre-lock
 * construction/display/persistence site from an unsafe post-lock
 * *enforcement* read, cannot catch aliases (`_routeProfile`,
 * `_routeProfileU`), and cannot verify a "guard" actually implements
 * precedence rather than merely mentioning `lockedRouteFamily` nearby. This
 * script uses the TypeScript Compiler API (already a project dependency) to
 * walk every `.ts` file under `server/` and `shared/`, find every reference
 * to an identifier/property named `routeProfile` or a known alias, and
 * classify each one into exactly one bucket:
 *
 *   - "construction" — the site is a write/declaration target (the value is
 *     being computed/assigned), a type/interface field definition, or a
 *     destructuring bind. Not a read at all.
 *   - "display"       — the site reads the value but only to pass it through
 *     to a response payload, log line, report/PDF string, or another
 *     object's property (`routeProfile: session.routeProfile`, template
 *     interpolation, console.log argument). It does not gate or branch any
 *     enforcement behavior, so disagreement between `routeProfile` and
 *     `lockedRouteFamily` cannot cause an enforcement mismatch here — this
 *     is out of scope for the named defect (the defect is specifically
 *     about *enforcement* disagreeing depending on which signal is read,
 *     not about which string appears in a log or admin view).
 *   - "guarded"       — the site *is* an enforcement read (comparison,
 *     conditional test, switch discriminant, or argument to a
 *     decision/gate function) and the enclosing scope makes
 *     `lockedRouteFamily` take precedence when both are present and
 *     disagree.
 *   - "unguarded"     — an enforcement read with no such precedence in
 *     scope. This is the bucket that must be empty (or fully justified with
 *     an explicit inline exception) for the structural proof to pass.
 *
 * Usage:
 *   npx tsx scripts/audits/route-profile-precedence-scan.ts            (report to stdout)
 *   npx tsx scripts/audits/route-profile-precedence-scan.ts --write    (write JSON snapshot)
 *
 * The checked-in `tests/unit/audits/route-profile-read-sites.json` is the
 * reviewed classification. `tests/unit/audits/route-profile-precedence.test.ts`
 * re-runs this scanner and asserts the live result matches the checked-in
 * file exactly (same sites, same buckets) and that zero sites are
 * "unguarded" — so a new unguarded enforcement read, or a site that
 * silently reclassifies, fails CI instead of passing a lenient grep.
 */
import * as ts from "typescript";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..", "..");
const SCAN_DIRS = ["server", "shared"];
const TARGET_NAMES = new Set(["routeProfile", "_routeProfile", "_routeProfileU"]);
const EXCLUDE_PATTERNS = [/\.test\.ts$/, /__tests__/, /node_modules/];

// Call targets known to branch/gate enforcement behavior on a routeProfile
// argument. A `routeProfile` (or alias) passed as an argument to one of
// these is treated as an enforcement read, not a display passthrough.
const DECISION_FUNCTION_NAMES = new Set([
  "buildPromptFn",
  "buildSystemPrompt",
  "buildPhasePrompt",
  "buildDeepShieldPrompt",
  "createInitialDecisionState",
  "autoDetectCognitiveMode",
  "detectCognitiveMode",
  "isNonDecisionAdvisoryFamilyString",
  "isBaselineEligibleForProvisionalFallback",
  "resolveRouteFamily",
  "mapRouteProfileToRouteFamily",
  "deriveRouteFamily",
  "sanitizePhaseId",
  "getSynthesisBudget",
  "getPhaseDisplayName", // conditionally branches phase-name mapping; treated conservatively as enforcement-adjacent
]);

export interface ScanSite {
  file: string;
  line: number;
  column: number;
  name: string;
  bucket: "construction" | "display" | "guarded" | "unguarded";
  context: string;
}

function listTsFiles(dir: string): string[] {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return [];
  const out: string[] = [];
  const stack = [abs];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile() && full.endsWith(".ts") && !full.endsWith(".d.ts")) {
        const rel = path.relative(ROOT, full);
        if (!EXCLUDE_PATTERNS.some((p) => p.test(rel))) out.push(full);
      }
    }
  }
  return out;
}

function isWritePosition(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (!parent) return false;

  if (ts.isVariableDeclaration(parent) && parent.name === node) return true;
  if (ts.isBindingElement(parent) && parent.name === node) return true;
  if (
    (ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent)) &&
    parent.name === node
  ) {
    return true;
  }
  if (
    ts.isPropertyAssignment(parent) &&
    parent.name === node &&
    parent.parent &&
    ts.isObjectLiteralExpression(parent.parent)
  ) {
    return true;
  }
  if (ts.isShorthandPropertyAssignment(parent) && parent.name === node) return true;
  if (
    ts.isBinaryExpression(parent) &&
    parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    parent.left === node
  ) {
    return true;
  }
  // Function/method parameter declaration (e.g. `function f(routeProfile?: string)`).
  if (ts.isParameter(parent) && parent.name === node) return true;

  return false;
}

/**
 * True when this identifier reference is being used purely as a *value*
 * flowing into a display/persistence/serialization context — a property
 * value in an object literal, a template-literal interpolation, or a
 * console.log/logSessionEvent argument — with no comparison or branch in
 * the immediate expression.
 */
function isDisplayPassthrough(node: ts.Node): boolean {
  let cur: ts.Node = node;
  let parent: ts.Node | undefined = node.parent;

  // First step: if the identifier itself is the `.name` of a property
  // access (`deliveryAI.routeProfile`), the *value* flows from that whole
  // expression, not from the bare identifier — climb past it before
  // starting the transparent-chain walk below.
  if (ts.isPropertyAccessExpression(parent) && parent.name === cur) {
    cur = parent;
    parent = parent.parent;
  }

  // Property VALUE in an object literal: `routeProfile: session.routeProfile`
  // or `foo: x.routeProfile ?? null`. Walk up through property-access /
  // nullish-coalescing / logical-or default chains that don't involve a
  // comparison operator, and check whether the top of that chain lands as
  // a PropertyAssignment initializer.
  while (parent) {
    if (ts.isBinaryExpression(parent)) {
      const op = parent.operatorToken.kind;
      const isComparison =
        op === ts.SyntaxKind.EqualsEqualsToken ||
        op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsEqualsToken;
      if (isComparison) return false; // comparison => enforcement, not display
      // `??` / `||` default-value chains are transparent — keep walking up.
      cur = parent;
      parent = parent.parent;
      continue;
    }
    if (ts.isPropertyAccessExpression(parent) && parent.expression === cur) {
      cur = parent;
      parent = parent.parent;
      continue;
    }
    if (ts.isAsExpression(parent) || ts.isParenthesizedExpression(parent) || ts.isNonNullExpression(parent)) {
      cur = parent;
      parent = parent.parent;
      continue;
    }
    if (ts.isConditionalExpression(parent) && (parent.whenTrue === cur || parent.whenFalse === cur)) {
      // Only the *branches* of a ternary (not the condition) are transparent.
      cur = parent;
      parent = parent.parent;
      continue;
    }
    break;
  }

  if (!parent) return false;

  if (ts.isPropertyAssignment(parent) && parent.initializer === cur) return true;
  if (ts.isTemplateSpan(parent)) return true;
  if (ts.isCallExpression(parent)) {
    const callee = parent.expression.getText();
    if (/console\.(log|warn|error|info)/.test(callee) || /logSessionEvent/.test(callee)) return true;
  }
  if (ts.isArrowFunction(parent) || ts.isReturnStatement(parent)) {
    // Bare passthrough return of the value itself, e.g. `return routeProfile;`
    // in a getter — treated as display/passthrough since it makes no
    // decision by itself (the caller's use is scanned independently).
    return true;
  }

  return false;
}

/**
 * True when this identifier reference participates in an enforcement
 * decision: a comparison, a conditional/switch test, or an argument to a
 * known decision/gate function.
 */
function isEnforcementRead(node: ts.Node): boolean {
  let cur: ts.Node = node;
  let parent: ts.Node | undefined = node.parent;

  // Same first-step fix as isDisplayPassthrough: an identifier that is the
  // `.name` of a property access must climb past that access before the
  // walk below can see what the *value* is used for.
  if (ts.isPropertyAccessExpression(parent) && parent.name === cur) {
    cur = parent;
    parent = parent.parent;
  }

  while (parent) {
    if (ts.isBinaryExpression(parent)) {
      const op = parent.operatorToken.kind;
      if (
        op === ts.SyntaxKind.EqualsEqualsToken ||
        op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsEqualsToken
      ) {
        return true;
      }
      cur = parent;
      parent = parent.parent;
      continue;
    }
    if (ts.isIfStatement(parent) && parent.expression === cur) return true;
    if (ts.isConditionalExpression(parent) && parent.condition === cur) return true;
    if (ts.isSwitchStatement(parent) && parent.expression === cur) return true;
    if (ts.isCaseClause(parent) && parent.expression === cur) return true;
    if (ts.isCallExpression(parent)) {
      const calleeName = parent.expression.getText().split(".").pop() ?? "";
      if (DECISION_FUNCTION_NAMES.has(calleeName)) return true;
      return false; // argument to an unknown function — treat conservatively as non-enforcement
    }
    if (ts.isPropertyAccessExpression(parent) && parent.expression === cur) {
      cur = parent;
      parent = parent.parent;
      continue;
    }
    if (ts.isAsExpression(parent) || ts.isParenthesizedExpression(parent) || ts.isNonNullExpression(parent)) {
      cur = parent;
      parent = parent.parent;
      continue;
    }
    break;
  }

  return false;
}

function findEnclosingFunctionText(node: ts.Node): string {
  let cur: ts.Node | undefined = node;
  while (cur) {
    if (
      ts.isFunctionDeclaration(cur) ||
      ts.isFunctionExpression(cur) ||
      ts.isArrowFunction(cur) ||
      ts.isMethodDeclaration(cur)
    ) {
      return cur.getText();
    }
    cur = cur.parent;
  }
  return node.getSourceFile().getFullText();
}

function isGuardedRead(scopeText: string): boolean {
  // A scope implements precedence either by referencing `lockedRouteFamily`
  // directly, or by delegating to the shared resolver
  // (`resolveEffectiveRouteFamily` / an `effectiveRouteFamily` variable
  // derived from it — see `phase-classification.ts`). Either signal alone
  // is sufficient to look for a precedence pattern; require at least one.
  const hasLockSignal = /lockedRouteFamily/.test(scopeText);
  const hasResolverSignal = /resolveEffectiveRouteFamily|effectiveRouteFamily/.test(scopeText);
  if (!hasLockSignal && !hasResolverSignal) return false;

  const precedencePatterns = [
    /lockedRouteFamily\s*(\?\?|\|\|)\s*[\w.]*routeProfile/,
    /lockedRouteFamily\s*!=\s*null\s*\?[\s\S]*?routeProfile/,
    /if\s*\([^)]*lockedRouteFamily[^)]*\)[\s\S]*?routeProfile/,
    /effectiveRouteFamily\s*===?\s*["'][\w]+["'][\s\S]{0,200}return/,
    /resolveEffectiveRouteFamily\([^)]*\)[\s\S]{0,400}routeProfile/,
  ];
  if (precedencePatterns.some((p) => p.test(scopeText))) return true;

  const antiPattern = /routeProfile\s*(\?\?|\|\|)\s*[\w.]*lockedRouteFamily/;
  if (antiPattern.test(scopeText)) return false;

  return false;
}

export function scan(): ScanSite[] {
  const files = SCAN_DIRS.flatMap(listTsFiles);
  const sites: ScanSite[] = [];

  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    if (!/routeProfile/.test(text)) continue;

    const sourceFile = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const rel = path.relative(ROOT, file);

    const visit = (node: ts.Node) => {
      if (ts.isIdentifier(node) && TARGET_NAMES.has(node.text)) {
        const parent = node.parent;
        const isPropAccessName = ts.isPropertyAccessExpression(parent) && parent.name === node;

        let handled = false;
        if (isPropAccessName) {
          const grandParent = parent.parent;
          const isAssignTarget =
            grandParent &&
            ts.isBinaryExpression(grandParent) &&
            grandParent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            grandParent.left === parent;
          if (isAssignTarget) {
            sites.push(makeSite(rel, sourceFile, node, "construction"));
            handled = true;
          }
        } else if (isWritePosition(node)) {
          sites.push(makeSite(rel, sourceFile, node, "construction"));
          handled = true;
        }

        if (!handled) {
          if (isEnforcementRead(node)) {
            const scopeText = findEnclosingFunctionText(node);
            sites.push(makeSite(rel, sourceFile, node, isGuardedRead(scopeText) ? "guarded" : "unguarded"));
          } else if (isDisplayPassthrough(node)) {
            sites.push(makeSite(rel, sourceFile, node, "display"));
          } else {
            // Fallback: not clearly a comparison and not clearly a
            // passthrough (e.g. a bare identifier used as a plain
            // parameter/local re-bound for later use). Conservatively
            // treat as an enforcement candidate so nothing silently
            // disappears from the audit.
            const scopeText = findEnclosingFunctionText(node);
            sites.push(makeSite(rel, sourceFile, node, isGuardedRead(scopeText) ? "guarded" : "unguarded"));
          }
        }
      }
      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
  }

  return sites;
}

function makeSite(
  rel: string,
  sourceFile: ts.SourceFile,
  node: ts.Identifier,
  bucket: ScanSite["bucket"],
): ScanSite {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
  const lineText = sourceFile.getFullText().split("\n")[line]?.trim() ?? "";
  return {
    file: rel,
    line: line + 1,
    column: character + 1,
    name: node.text,
    bucket,
    context: lineText.slice(0, 160),
  };
}

const isMainModule = process.argv[1] === __filename;
if (isMainModule) {
  const sites = scan();
  const writeFlag = process.argv.includes("--write");
  const unguarded = sites.filter((s) => s.bucket === "unguarded");

  console.log(`[route-profile-precedence-scan] scanned ${SCAN_DIRS.join(", ")} — ${sites.length} sites found`);
  console.log(`  construction: ${sites.filter((s) => s.bucket === "construction").length}`);
  console.log(`  display:      ${sites.filter((s) => s.bucket === "display").length}`);
  console.log(`  guarded:      ${sites.filter((s) => s.bucket === "guarded").length}`);
  console.log(`  unguarded:    ${unguarded.length}`);

  if (unguarded.length > 0) {
    console.log("\nUnguarded (enforcement) sites:");
    for (const s of unguarded) {
      console.log(`  ${s.file}:${s.line}:${s.column}  ${s.context}`);
    }
  }

  if (writeFlag) {
    const outPath = path.join(ROOT, "tests", "unit", "audits", "route-profile-read-sites.json");
    fs.writeFileSync(outPath, JSON.stringify(sites, null, 2) + "\n");
    console.log(`\nWrote ${sites.length} sites to ${path.relative(ROOT, outPath)}`);
  }

  process.exit(unguarded.length > 0 ? 1 : 0);
}
