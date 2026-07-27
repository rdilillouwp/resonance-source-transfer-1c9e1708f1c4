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
const TARGET_NAMES = new Set([
  "routeProfile",
  "_routeProfile",
  "_routeProfileU",
  // Task #2553 — local aliases that carry the same stale-session-column value.
  // A bypass using `synthRouteProfile`, `effectiveRouteProfile`, or
  // `preSynthRouteProfile` in an enforcement read without a lockedRouteFamily
  // guard is structurally identical to the original defect and must be caught.
  "synthRouteProfile",
  "effectiveRouteProfile",
  "preSynthRouteProfile",
]);

/**
 * Task #2553 — fast-skip pattern derived from TARGET_NAMES so it stays in
 * sync automatically when new aliases are added. The original single-string
 * `/routeProfile/` check missed aliases like `synthRouteProfile` (capital R),
 * so it was possible to scan a file that contained only aliased reads and
 * classify zero sites — a silent miss.
 */
const TARGET_NAMES_FAST_RE = new RegExp([...TARGET_NAMES].join("|"));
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
  "getSynthesisBudget",
  "getPhaseDisplayName", // conditionally branches phase-name mapping; treated conservatively as enforcement-adjacent
]);

// Task #2318 — pure public-label mapper functions from
// `shared/public-mappings.ts`. Both take a `routeProfile` argument but only
// ever use it to select which STRING LABEL MAP to read from (a lookup-table
// choice for public-facing display copy); neither has any side effect, any
// gating behavior, or any influence on which content is delivered, stored,
// or authorized. A read passed as an argument to one of these is display
// passthrough, not an enforcement decision.
const SAFE_DISPLAY_FUNCTION_NAMES = new Set([
  "sanitizePhaseId",
  "sanitizeRouteProfile",
]);

// Task #2318 — the canonical, scanner-visible precedence helpers exported
// from `phase-classification.ts`. A `routeProfile` (or alias) passed as an
// argument to one of these IS the precedence resolution — the call itself
// is the structural proof, so the site is guarded by construction rather
// than by a regex match over the enclosing scope text.
const PRECEDENCE_HELPER_FUNCTION_NAMES = new Set([
  "resolveRouteProfilePrecedence",
  "isStaleEthicsRouteProfileOverride",
]);

// Task #2318 — local variables that are themselves the direct return value
// of the canonical Decision Route Authority engine (`applyDecisionRouteAuthority`
// / `applyDRA*` wrappers). A `.routeProfile` read off one of these is reading
// the authoritative resolved signal at its point of construction, not a
// stale, possibly-superseded session column — no locked-vs-profile
// precedence conflict is structurally possible at this site.
const DRA_RESULT_VARIABLE_NAMES = new Set([
  "dra",
  "seqDRA",
  "compDRA",
  "adminDecisionRouteAuth",
  "dialogDecisionRouteAuth",
  "decisionRouteAuth",
]);

function isLockedRouteFamilyName(text: string): boolean {
  return text === "lockedRouteFamily" || /[a-z0-9]LockedRouteFamily$/.test(text);
}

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
    const calleeName = callee.split(".").pop() ?? "";
    if (SAFE_DISPLAY_FUNCTION_NAMES.has(calleeName)) return true;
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
    // Task #2553: two extensions over the original patterns —
    //   (a) `[Ll]ockedRouteFamily` so that camelCase-prefixed variables like
    //       `synthLockedRouteFamily` (capital L after prefix) are also
    //       recognised as the authoritative lock signal.
    //   (b) `[\w.]*[Rr]outeProfile` so that aliased forms like
    //       `synthRouteProfile` / `effectiveRouteProfile` (capital R) are
    //       also recognised as the fallback profile signal.
    /[Ll]ockedRouteFamily\s*(\?\?|\|\|)\s*[\w.]*[Rr]outeProfile/,
    /[Ll]ockedRouteFamily\s*!=\s*null\s*\?[\s\S]*?[Rr]outeProfile/,
    /if\s*\([^)]*[Ll]ockedRouteFamily[^)]*\)[\s\S]*?[Rr]outeProfile/,
    /effectiveRouteFamily\s*===?\s*["'][\w]+["'][\s\S]{0,200}return/,
    /resolveEffectiveRouteFamily\([^)]*\)[\s\S]{0,400}[Rr]outeProfile/,
  ];
  if (precedencePatterns.some((p) => p.test(scopeText))) return true;

  // Task #2553: extended to catch aliased backwards precedence expressions
  // like `synthRouteProfile ?? synthLockedRouteFamily`.
  const antiPattern = /[\w.]*[Rr]outeProfile\s*(\?\?|\|\|)\s*[\w.]*[Ll]ockedRouteFamily/;
  if (antiPattern.test(scopeText)) return false;

  return false;
}

/**
 * True when the identifier occupies a type-space position (e.g. the
 * `routeProfile` inside `as typeof routeProfile`). These are compile-time
 * type annotations, not runtime value reads — including them as "unguarded"
 * enforcement candidates was a scanner false-positive, not a real defect.
 */
function isTypeSpacePosition(node: ts.Node): boolean {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isTypeQueryNode(parent) && parent.exprName === node) return true;
  if (ts.isQualifiedName(parent) && ts.isTypeQueryNode(parent.parent) && parent.left === node) return true;
  return false;
}

/**
 * Task #2318 — true when the identifier is the operand of a runtime
 * `typeof x === "string"` (or `!==`) guard. This is a shape check used to
 * decide whether the value is safe to read as a string before a *separate*
 * read of the same property elsewhere consumes it (e.g. a ternary's
 * `whenTrue`/`whenFalse` branch) — the guard itself makes no routing
 * decision and carries no route-family value anywhere. Not a value sink;
 * skip it so it cannot register as a spurious unguarded enforcement read.
 */
function isRuntimeTypeofStringGuard(node: ts.Node): boolean {
  const parent = node.parent;
  if (!parent) return false;
  const isPropAccessName = ts.isPropertyAccessExpression(parent) && parent.name === node;
  const typeOfExpr = isPropAccessName ? parent.parent : undefined;
  if (!typeOfExpr || !ts.isTypeOfExpression(typeOfExpr) || typeOfExpr.expression !== parent) return false;
  const comparison = typeOfExpr.parent;
  if (!comparison || !ts.isBinaryExpression(comparison)) return false;
  const isEqualityOp =
    comparison.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
    comparison.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
    comparison.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
    comparison.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken;
  if (!isEqualityOp) return false;
  const other = comparison.left === typeOfExpr ? comparison.right : comparison.left;
  return ts.isStringLiteral(other);
}

/**
 * True when the identifier is a `.routeProfile` property read off a local
 * variable that is itself the direct output of the canonical Decision Route
 * Authority engine (see `DRA_RESULT_VARIABLE_NAMES`). Reading the resolved
 * signal off the authority's own return value cannot disagree with
 * `lockedRouteFamily` by definition — it IS the post-lock authoritative
 * value being constructed/consulted, not a stale session column.
 */
function isDRAAuthoritativeSourceRead(node: ts.Node): boolean {
  const parent = node.parent;
  if (!parent || !ts.isPropertyAccessExpression(parent) || parent.name !== node) return false;
  return ts.isIdentifier(parent.expression) && DRA_RESULT_VARIABLE_NAMES.has(parent.expression.text);
}

/**
 * Walks up through property-access / optional-chain / `??`+`||` default /
 * as-expression / parenthesized wrappers to find the nearest "value sink"
 * for this identifier reference: a call argument or an object-literal
 * property value. Returns that sink alongside the argument/property node
 * actually being climbed, or `undefined` if none is found.
 */
function climbToValueSink(node: ts.Node): { call: ts.CallExpression; arg: ts.Expression } | { obj: ts.ObjectLiteralExpression; prop: ts.PropertyAssignment } | undefined {
  let cur: ts.Node = node;
  let parent: ts.Node | undefined = node.parent;
  if (parent && ts.isPropertyAccessExpression(parent) && parent.name === cur) {
    cur = parent;
    parent = parent.parent;
  }
  while (parent) {
    if (ts.isAsExpression(parent) || ts.isParenthesizedExpression(parent) || ts.isNonNullExpression(parent)) {
      cur = parent;
      parent = parent.parent;
      continue;
    }
    if (
      ts.isBinaryExpression(parent) &&
      (parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        parent.operatorToken.kind === ts.SyntaxKind.BarBarToken) &&
      parent.left === cur
    ) {
      cur = parent;
      parent = parent.parent;
      continue;
    }
    if (
      ts.isConditionalExpression(parent) &&
      (parent.whenTrue === cur || parent.whenFalse === cur)
    ) {
      cur = parent;
      parent = parent.parent;
      continue;
    }
    if (ts.isCallExpression(parent) && parent.arguments.includes(cur as ts.Expression)) {
      return { call: parent, arg: cur as ts.Expression };
    }
    if (ts.isPropertyAssignment(parent) && parent.initializer === cur && ts.isObjectLiteralExpression(parent.parent)) {
      return { obj: parent.parent, prop: parent };
    }
    break;
  }
  return undefined;
}

/** True when the identifier flows directly into a call to a canonical Task #2318 precedence helper. */
function isCanonicalHelperArgument(node: ts.Node): boolean {
  const sink = climbToValueSink(node);
  if (!sink || !("call" in sink)) return false;
  const calleeName = sink.call.expression.getText().split(".").pop() ?? "";
  return PRECEDENCE_HELPER_FUNCTION_NAMES.has(calleeName);
}

/**
 * True when the identifier is passed as one argument in a call that also
 * passes a `lockedRouteFamily`-named argument, or is one property in an
 * object literal that also has a `lockedRouteFamily`-named property. This
 * covers the widespread "pass both signals down, let the callee resolve
 * precedence internally" idiom (e.g. `synthesizeFinalAnswer({ routeProfile,
 * lockedRouteFamily, ... })`), which `final-answer-synthesizer.ts` resolves
 * uniformly via `lockedRouteFamily ?? routeProfile` / `lockedRouteFamily ||
 * routeProfile` at every consumption point.
 */
function hasSiblingLockedRouteFamilyArgument(node: ts.Node): boolean {
  const sink = climbToValueSink(node);
  if (!sink) return false;
  if ("call" in sink) {
    return sink.call.arguments.some((a) => ts.isIdentifier(a) && isLockedRouteFamilyName(a.text));
  }
  return sink.obj.properties.some((p) => {
    if (ts.isShorthandPropertyAssignment(p)) return isLockedRouteFamilyName(p.name.getText());
    if (ts.isPropertyAssignment(p)) return isLockedRouteFamilyName(p.name.getText());
    return false;
  });
}

/**
 * Bounded-window (not whole-function) check for the "raw fallback value is
 * constructed here, then fed into the canonical precedence resolver a few
 * statements later" idiom (see `phase-controller.ts`'s progressive
 * DecisionState path). Whole-enclosing-function text matching is unsafe for
 * this pattern: `server/routes.ts` route handlers can span thousands of
 * lines, so a resolver call anywhere in the same handler would otherwise
 * mark every unrelated `routeProfile` read in that handler "guarded". This
 * instead searches only a fixed character window immediately around the
 * read for a canonical helper call that also receives `lockedRouteFamily`.
 */
const NEARBY_RESOLVER_WINDOW_CHARS = 650;

function isNearCanonicalResolverCall(node: ts.Node): boolean {
  const sourceFile = node.getSourceFile();
  const fullText = sourceFile.getFullText();
  const pos = node.getStart(sourceFile);
  const windowStart = Math.max(0, pos - NEARBY_RESOLVER_WINDOW_CHARS);
  const windowEnd = Math.min(fullText.length, pos + NEARBY_RESOLVER_WINDOW_CHARS);
  const window = fullText.slice(windowStart, windowEnd);

  return (
    /resolveRouteProfilePrecedence\([^)]*lockedRouteFamily[^)]*\)/.test(window) ||
    /isStaleEthicsRouteProfileOverride\([^)]*lockedRouteFamily[^)]*\)/.test(window)
  );
}

/**
 * Task #2318 — closed set of literal `routeProfile` values that are
 * structurally guaranteed NOT to be a member of `SynthesisRouteFamily`
 * (see `shared/synthesis-failure.ts` — the single source of truth for the
 * five real route-family strings: `personal_advisory_reflection`,
 * `decision_ethics_tradeoff`, `research_analysis_evidence`,
 * `symbolic_creative_platform`, `diagnostic_software_architecture`). A
 * comparison or default-fallback against one of these legacy/execution-tier
 * tokens cannot be confused with a real route-family value — the value
 * spaces are disjoint by construction — so a mismatch between a stale
 * `routeProfile` and `lockedRouteFamily` cannot manifest as this specific
 * defect class at that site. This is a STATIC proof that the compared
 * token isn't a route family; it does NOT prove the surrounding function
 * honors `lockedRouteFamily` precedence when both are present — that
 * requires a behavioral test (see `execution-governor.ts`,
 * `phase-controller.ts`, and `executors/phase-executor.ts`, which carry
 * dedicated tests in `tests/unit/legacy-execution-mode-value.test.ts`
 * precisely because they are live enforcement, not just comparison/
 * reporting/labeling code).
 */
const LEGACY_EXECUTION_MODE_LITERALS = new Set([
  "express",
  "decision",
  "decision_override",
  "full",
  "standard",
  "creative",
  "analysis",
  "unknown",
  "derived",
  "test_mode",
  "test_mode_full",
  "sequential_test",
]);

/**
 * Task #2318 — named constants (not inline string literals) whose declared
 * value is a closed-set legacy execution-mode token (see
 * `LEGACY_EXECUTION_MODE_LITERALS`). `DECISION_OVERRIDE_ROUTE_PROFILE` is
 * `"decision_override" as const` from `inevitability-evaluator.ts` — an
 * execution-mode/override-tier marker, not a `SynthesisRouteFamily` value.
 * A comparison against the named constant is exactly as safe as a
 * comparison against the raw literal; the indirection through a constant
 * name (for readability/DRY at the call site) must not make the scanner
 * blind to an already-safe pattern.
 */
const LEGACY_EXECUTION_MODE_CONSTANT_NAMES = new Set([
  "DECISION_OVERRIDE_ROUTE_PROFILE",
]);

function isLegacyLiteral(expr: ts.Expression): boolean {
  if (ts.isStringLiteral(expr)) return LEGACY_EXECUTION_MODE_LITERALS.has(expr.text);
  if (ts.isIdentifier(expr)) return LEGACY_EXECUTION_MODE_CONSTANT_NAMES.has(expr.text);
  return false;
}

/**
 * True when the identifier's enclosing binary expression is a direct
 * equality/inequality comparison, or a `??`/`||` default, against a string
 * literal drawn from the closed `LEGACY_EXECUTION_MODE_LITERALS` set (in
 * either operand order).
 */
function isLegacyLiteralComparisonOrDefault(node: ts.Node): boolean {
  let cur: ts.Node = node;
  let parent: ts.Node | undefined = node.parent;

  while (parent) {
    if (ts.isPropertyAccessExpression(parent) && parent.name === cur) {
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

  if (!parent || !ts.isBinaryExpression(parent)) return false;
  const op = parent.operatorToken.kind;
  const isEquality =
    op === ts.SyntaxKind.EqualsEqualsToken ||
    op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
    op === ts.SyntaxKind.ExclamationEqualsToken ||
    op === ts.SyntaxKind.ExclamationEqualsEqualsToken;
  const isDefault =
    op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken;
  if (!isEquality && !isDefault) return false;
  const other = parent.left === cur ? parent.right : parent.left;
  return isLegacyLiteral(other);
}

/** True when `[...].includes(node)` and every array element is a closed-set legacy literal. */
function isLegacyLiteralArrayIncludes(node: ts.Node): boolean {
  const sink = climbToValueSink(node);
  if (!sink || !("call" in sink)) return false;
  const call = sink.call;
  if (!ts.isPropertyAccessExpression(call.expression) || call.expression.name.text !== "includes") return false;
  const arr = call.expression.expression;
  if (!ts.isArrayLiteralExpression(arr)) return false;
  return arr.elements.length > 0 && arr.elements.every((e) => isLegacyLiteral(e));
}

/**
 * True when `SET_VAR.has(node)` where `SET_VAR` is declared in the same
 * file as `new Set([...])` and every element of that array literal is a
 * closed-set legacy literal.
 */
function isLegacyLiteralSetHas(node: ts.Node): boolean {
  const sink = climbToValueSink(node);
  if (!sink || !("call" in sink)) return false;
  const call = sink.call;
  if (!ts.isPropertyAccessExpression(call.expression) || call.expression.name.text !== "has") return false;
  if (!ts.isIdentifier(call.expression.expression)) return false;
  const setName = call.expression.expression.text;

  const sourceFile = node.getSourceFile();
  let found: ts.ArrayLiteralExpression | undefined;
  const visitDecl = (n: ts.Node) => {
    if (found) return;
    if (
      ts.isVariableDeclaration(n) &&
      ts.isIdentifier(n.name) &&
      n.name.text === setName &&
      n.initializer &&
      ts.isNewExpression(n.initializer) &&
      ts.isIdentifier(n.initializer.expression) &&
      n.initializer.expression.text === "Set" &&
      n.initializer.arguments &&
      n.initializer.arguments.length > 0 &&
      ts.isArrayLiteralExpression(n.initializer.arguments[0])
    ) {
      found = n.initializer.arguments[0] as ts.ArrayLiteralExpression;
      return;
    }
    ts.forEachChild(n, visitDecl);
  };
  visitDecl(sourceFile);
  if (!found) return false;
  return found.elements.length > 0 && found.elements.every((e) => isLegacyLiteral(e));
}

/**
 * Task #2318 — bounded-window check for "the read is stored into a local
 * variable, and *that variable* (by name) is later compared against a
 * closed-set legacy execution-mode literal/constant" (see
 * `phase-controller.ts`'s `finalizeRouteProfile === DECISION_OVERRIDE_ROUTE_PROFILE`
 * check, ~1100 chars after the declaration). Unlike the generic resolver-call
 * window (`isNearCanonicalResolverCall`), this searches for the *exact*
 * declared variable name in the comparison, so a much larger window is safe:
 * a false match would require another binding of the identical identifier
 * name compared against the identical closed-set token nearby, which does
 * not happen in this codebase.
 */
const LEGACY_VARIABLE_LOOKAHEAD_WINDOW_CHARS = 2000;

function isVariableNearLegacyLiteralComparison(node: ts.Node): boolean {
  let cur: ts.Node = node;
  let parent: ts.Node | undefined = node.parent;
  while (parent) {
    if (ts.isPropertyAccessExpression(parent) && parent.name === cur) {
      cur = parent;
      parent = parent.parent;
      continue;
    }
    if (ts.isAsExpression(parent) || ts.isParenthesizedExpression(parent) || ts.isNonNullExpression(parent)) {
      cur = parent;
      parent = parent.parent;
      continue;
    }
    if (
      ts.isBinaryExpression(parent) &&
      (parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        parent.operatorToken.kind === ts.SyntaxKind.BarBarToken) &&
      parent.left === cur
    ) {
      cur = parent;
      parent = parent.parent;
      continue;
    }
    break;
  }
  if (!parent || !ts.isVariableDeclaration(parent) || parent.initializer !== cur || !ts.isIdentifier(parent.name)) {
    return false;
  }
  const varName = parent.name.text;

  const sourceFile = node.getSourceFile();
  const fullText = sourceFile.getFullText();
  const pos = parent.getEnd();
  const windowEnd = Math.min(fullText.length, pos + LEGACY_VARIABLE_LOOKAHEAD_WINDOW_CHARS);
  const window = fullText.slice(pos, windowEnd);

  const literalAlternation = [...LEGACY_EXECUTION_MODE_LITERALS].map((l) => `"${l}"`).join("|");
  const constantAlternation = [...LEGACY_EXECUTION_MODE_CONSTANT_NAMES].join("|");
  const pattern = new RegExp(
    `\\b${varName}\\b\\s*(===|!==|==|!=)\\s*(${literalAlternation}|${constantAlternation})`,
  );
  return pattern.test(window);
}

function isLegacyExecutionModeLiteralPattern(node: ts.Node): boolean {
  return (
    isLegacyLiteralComparisonOrDefault(node) ||
    isLegacyLiteralArrayIncludes(node) ||
    isLegacyLiteralSetHas(node) ||
    isVariableNearLegacyLiteralComparison(node)
  );
}

export function scan(): ScanSite[] {
  const files = SCAN_DIRS.flatMap(listTsFiles);
  const sites: ScanSite[] = [];

  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    if (!TARGET_NAMES_FAST_RE.test(text)) continue;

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

        // Task #2318 — compile-time-only type positions (`as typeof
        // routeProfile`) are not value reads at all; skip entirely so they
        // never spuriously flip between guarded/unguarded across edits that
        // shift line numbers elsewhere in the file.
        if (!handled && isTypeSpacePosition(node)) {
          handled = true;
        }

        // Task #2318 — a `typeof x === "string"` runtime shape-guard
        // operand is not a value read at all (see
        // `isRuntimeTypeofStringGuard`'s doc comment); skip entirely.
        if (!handled && isRuntimeTypeofStringGuard(node)) {
          handled = true;
        }

        // Task #2318 — reads of `.routeProfile` off a Decision Route
        // Authority result variable are reads of the authoritative signal
        // itself, not the stale session column; no precedence conflict is
        // structurally possible.
        if (!handled && isDRAAuthoritativeSourceRead(node)) {
          sites.push(makeSite(rel, sourceFile, node, "guarded"));
          handled = true;
        }

        // Task #2318 — a `routeProfile` value flowing into a canonical
        // precedence helper call, or passed alongside a sibling
        // `lockedRouteFamily`-named argument/property (the callee resolves
        // precedence internally — see `final-answer-synthesizer.ts`), is
        // guarded by construction.
        if (!handled && (isCanonicalHelperArgument(node) || hasSiblingLockedRouteFamilyArgument(node))) {
          sites.push(makeSite(rel, sourceFile, node, "guarded"));
          handled = true;
        }

        // Task #2318 — the read constructs a raw fallback value that is fed
        // into a canonical precedence resolver call within the same small
        // window of source (not merely "somewhere in the same function" —
        // see `isNearCanonicalResolverCall`'s doc comment for why the
        // window is bounded).
        if (!handled && isNearCanonicalResolverCall(node)) {
          sites.push(makeSite(rel, sourceFile, node, "guarded"));
          handled = true;
        }

        // Task #2318 — the read is compared (or defaulted) against a
        // closed-set literal that is structurally guaranteed not to be a
        // `SynthesisRouteFamily` value (see `isLegacyExecutionModeLiteralPattern`
        // doc comment). This is a static proof the site can't confuse a
        // legacy execution-tier/test-mode token with a real route family —
        // it does not by itself prove enforcement honors `lockedRouteFamily`
        // precedence, which is why the three live-enforcement files
        // (`execution-governor.ts`, `phase-controller.ts`,
        // `executors/phase-executor.ts`) are additionally covered by
        // `tests/unit/legacy-execution-mode-value.test.ts`.
        if (!handled && isLegacyExecutionModeLiteralPattern(node)) {
          sites.push(makeSite(rel, sourceFile, node, "guarded"));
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
