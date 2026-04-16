/**
 * Tasks #698 / #700 — Lint rule: every notification-sending call must be guarded.
 *
 * Tasks #693, #695, and #696 established the pattern: every call to
 * `sendStuckSessionNotification` must be preceded by a `createAuditLogIfAbsent`
 * guard whose boolean result is checked in an `if (…Claimed)` block before
 * the notification is fired. Task #700 extends this requirement to ALL
 * notification-sending functions that have dedup requirements:
 *   - sendStuckSessionNotification  (tasks #693/#695/#696)
 *   - sendClarificationTimeoutNotification  (tasks #681/#689/#700)
 *
 * This test enforces that pattern as a static code check so violations are
 * caught in CI before they ship.
 *
 * A violation is any source line containing a guarded function name that is NOT:
 *   - an import declaration
 *   - the function definition itself (in email-service.ts)
 *   - structurally contained inside an `if (…Claimed)` block (i.e. when we
 *     walk backwards through the brace scope from the call site, the first
 *     enclosing opening `{` belongs to an `if` whose condition contains a
 *     variable name ending with "Claimed")
 *
 * Required guard pattern:
 *   const xyzClaimed = await storage.createAuditLogIfAbsent({ … });
 *   if (xyzClaimed) {
 *     sendStuckSessionNotification(…).catch(…);  // or sendClarificationTimeoutNotification
 *   }
 *
 * Implementation note: the guard detector uses brace-scope tracking (walking
 * backwards from the call line, counting unmatched `{` / `}` pairs) to find
 * the structurally enclosing block header.  This is more rigorous than a
 * simple line-lookback scan and will correctly reject calls placed after a
 * closed if-Claimed block.
 */

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join, resolve } from "path";

// ---------------------------------------------------------------------------
// Guard-detection implementation
// ---------------------------------------------------------------------------

const CLAIMED_IF_RE = /if\s*\(\s*\w*[Cc]laimed\w*\s*\)/;

/**
 * Walk backwards from `callLineIndex` through `lines`, tracking brace depth.
 * Returns `true` when the first enclosing `{` that was unmatched on the way
 * back belongs to an `if (…Claimed)` block header (the same line or the
 * immediately preceding lines, to handle multi-line if conditions).
 *
 * Returns `false` if we reach the top of the file without finding such a block.
 */
function isGuarded(lines: string[], callLineIndex: number): boolean {
  let depth = 0;

  for (let i = callLineIndex; i >= 0; i--) {
    const line = lines[i];

    // Scan this line right-to-left (we are moving backwards through the file).
    for (let j = line.length - 1; j >= 0; j--) {
      const ch = line[j];

      if (ch === "}") {
        // A closing brace we must account for before we can claim containment.
        depth++;
      } else if (ch === "{") {
        if (depth > 0) {
          // This `{` matched a `}` we had already counted — keep going.
          depth--;
        } else {
          // depth === 0: this `{` is the block that directly contains the call.
          // Check whether the header for this block (this line + up to 2 lines
          // before it, to handle multi-line `if` conditions) contains an
          // if-Claimed pattern.
          const headerStart = Math.max(0, i - 2);
          const blockHeader = lines.slice(headerStart, i + 1).join(" ");
          return CLAIMED_IF_RE.test(blockHeader);
        }
      }
    }
  }

  // Reached the top of the file without finding an enclosing block.
  return false;
}

// ---------------------------------------------------------------------------
// File-collection helpers
// ---------------------------------------------------------------------------

/** Collect all .ts files under a directory (recursive), excluding node_modules. */
function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules") continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (full.endsWith(".ts") && !full.endsWith(".d.ts")) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Return true when `line` should be excluded from guard-checking:
 *   - import declarations (function name appears in an import list)
 *   - the function definition / export line
 *   - lines inside __tests__ files (test files do not call the live function)
 */
function isExcludedLine(line: string, filePath: string): boolean {
  if (filePath.includes("__tests__")) return true;
  const trimmed = line.trim();
  if (trimmed.startsWith("import ")) return true;
  if (/(?:export\s+)?(?:async\s+)?function\s+sendStuckSessionNotification/.test(trimmed)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

const SERVER_DIR = resolve(__dirname, "..");

describe("Task #698 – sendStuckSessionNotification guard lint rule", () => {
  // -------------------------------------------------------------------------
  // Negative fixture tests — verify the detector catches unguarded calls
  // -------------------------------------------------------------------------

  it("detector: correctly identifies an unguarded call as a violation", () => {
    // A bare call with no enclosing if-Claimed block must NOT be considered guarded.
    const lines = [
      "const stuckEmailClaimed = await storage.createAuditLogIfAbsent({ sessionId });",
      "if (stuckEmailClaimed) {",
      "  doSomethingElse();",
      "}",
      "// Block is now CLOSED — the call below is outside it:",
      "sendStuckSessionNotification(sessionId, 'marked_failed').catch(console.error);",
    ];
    const callLine = lines.findIndex(l => l.includes("sendStuckSessionNotification("));
    expect(isGuarded(lines, callLine)).toBe(false);
  });

  it("detector: correctly identifies a properly guarded call", () => {
    // A call inside an if (xClaimed) { … } block must be considered guarded.
    const lines = [
      "const resumeEmailClaimed = await storage.createAuditLogIfAbsent({ sessionId });",
      "if (resumeEmailClaimed) {",
      "  sendStuckSessionNotification(sessionId, 'auto_recovered').catch(e => {",
      "    console.error('Failed:', e);",
      "  });",
      "}",
    ];
    const callLine = lines.findIndex(l => l.includes("sendStuckSessionNotification("));
    expect(isGuarded(lines, callLine)).toBe(true);
  });

  it("detector: call at top level (no enclosing block at all) is flagged as a violation", () => {
    // A call at module scope with no surrounding braces must not be considered guarded.
    const lines = [
      "sendStuckSessionNotification(sessionId, 'marked_failed');",
    ];
    expect(isGuarded(lines, 0)).toBe(false);
  });

  it("detector: call nested inside a non-Claimed if block is flagged as a violation", () => {
    // Only an if (...Claimed) block counts as a guard — other if blocks do not.
    const lines = [
      "if (session.status === 'stuck') {",
      "  sendStuckSessionNotification(sessionId, 'marked_failed').catch(console.error);",
      "}",
    ];
    const callLine = lines.findIndex(l => l.includes("sendStuckSessionNotification("));
    expect(isGuarded(lines, callLine)).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Production source scan — all live call sites must be guarded
  // -------------------------------------------------------------------------

  it("every call to sendStuckSessionNotification in the server source is wrapped in an if-Claimed guard", () => {
    const tsFiles = collectTsFiles(SERVER_DIR);
    const violations: string[] = [];

    for (const filePath of tsFiles) {
      const source = readFileSync(filePath, "utf-8");
      const lines = source.split("\n");

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.includes("sendStuckSessionNotification(")) continue;
        if (isExcludedLine(line, filePath)) continue;

        if (!isGuarded(lines, i)) {
          const relativePath = filePath.replace(resolve(__dirname, "../../") + "/", "");
          violations.push(
            `${relativePath}:${i + 1} — unguarded call: ${line.trim()}`
          );
        }
      }
    }

    if (violations.length > 0) {
      const message = [
        `Found ${violations.length} unguarded sendStuckSessionNotification call(s).`,
        "",
        "Every call MUST be preceded by a createAuditLogIfAbsent guard and",
        "wrapped in an `if (…Claimed)` block to prevent duplicate emails.",
        "See tasks #693, #695, #696, #698 for the required pattern.",
        "",
        "Violations:",
        ...violations.map(v => `  • ${v}`),
      ].join("\n");
      throw new Error(message);
    }

    expect(violations).toHaveLength(0);
  });

  it("finds at least 4 guarded call sites (regression guard against broken detection)", () => {
    // If this count drops, it means call sites were silently removed or the
    // guard detector broke.  Either warrants investigation.
    const tsFiles = collectTsFiles(SERVER_DIR);
    let guardedCount = 0;

    for (const filePath of tsFiles) {
      if (filePath.includes("__tests__")) continue;
      const source = readFileSync(filePath, "utf-8");
      const lines = source.split("\n");

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.includes("sendStuckSessionNotification(")) continue;
        if (isExcludedLine(line, filePath)) continue;
        if (isGuarded(lines, i)) guardedCount++;
      }
    }

    expect(guardedCount).toBeGreaterThanOrEqual(4);
  });

  it("the function definition exists in email-service.ts (sanity check)", () => {
    const emailServicePath = join(SERVER_DIR, "lib/email-service.ts");
    const source = readFileSync(emailServicePath, "utf-8");
    expect(source).toContain("sendStuckSessionNotification");
  });
});

// ---------------------------------------------------------------------------
// Task #700 — extend the same guard requirement to sendClarificationTimeoutNotification
// ---------------------------------------------------------------------------

describe("Task #700 – sendClarificationTimeoutNotification guard lint rule", () => {
  function isExcludedClarLine(line: string, filePath: string): boolean {
    if (filePath.includes("__tests__")) return true;
    const trimmed = line.trim();
    if (trimmed.startsWith("import ")) return true;
    if (/(?:export\s+)?(?:async\s+)?function\s+sendClarificationTimeoutNotification/.test(trimmed)) return true;
    return false;
  }

  it("detector: correctly identifies an unguarded clarification timeout call as a violation", () => {
    const lines = [
      "const clarEmailClaimed = await storage.createAuditLogIfAbsent({ sessionId });",
      "if (clarEmailClaimed) {",
      "  doSomethingElse();",
      "}",
      "sendClarificationTimeoutNotification(sessionId, question).catch(console.error);",
    ];
    const callLine = lines.findIndex(l => l.includes("sendClarificationTimeoutNotification("));
    expect(isGuarded(lines, callLine)).toBe(false);
  });

  it("detector: correctly identifies a properly guarded clarification timeout call", () => {
    const lines = [
      "const claimed = await storage.createAuditLogIfAbsent({ sessionId, action: 'clarification_timeout_email_sent' });",
      "if (claimed) {",
      "  sendClarificationTimeoutNotification(sessionId, question).catch(e => {",
      "    console.error('Failed:', e);",
      "  });",
      "}",
    ];
    const callLine = lines.findIndex(l => l.includes("sendClarificationTimeoutNotification("));
    expect(isGuarded(lines, callLine)).toBe(true);
  });

  it("every call to sendClarificationTimeoutNotification in the server source is wrapped in an if-Claimed guard", () => {
    const tsFiles = collectTsFiles(SERVER_DIR);
    const violations: string[] = [];

    for (const filePath of tsFiles) {
      const source = readFileSync(filePath, "utf-8");
      const lines = source.split("\n");

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.includes("sendClarificationTimeoutNotification(")) continue;
        if (isExcludedClarLine(line, filePath)) continue;

        if (!isGuarded(lines, i)) {
          const relativePath = filePath.replace(resolve(__dirname, "../../") + "/", "");
          violations.push(
            `${relativePath}:${i + 1} — unguarded call: ${line.trim()}`
          );
        }
      }
    }

    if (violations.length > 0) {
      const message = [
        `Found ${violations.length} unguarded sendClarificationTimeoutNotification call(s).`,
        "",
        "Every call MUST be preceded by a createAuditLogIfAbsent guard and",
        "wrapped in an `if (…Claimed)` block to prevent duplicate emails.",
        "See tasks #681, #689, #700 for the required pattern.",
        "",
        "Violations:",
        ...violations.map(v => `  • ${v}`),
      ].join("\n");
      throw new Error(message);
    }

    expect(violations).toHaveLength(0);
  });

  it("finds at least 2 guarded sendClarificationTimeoutNotification call sites (regression guard)", () => {
    const tsFiles = collectTsFiles(SERVER_DIR);
    let guardedCount = 0;

    for (const filePath of tsFiles) {
      if (filePath.includes("__tests__")) continue;
      const source = readFileSync(filePath, "utf-8");
      const lines = source.split("\n");

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.includes("sendClarificationTimeoutNotification(")) continue;
        if (isExcludedClarLine(line, filePath)) continue;
        if (isGuarded(lines, i)) guardedCount++;
      }
    }

    expect(guardedCount).toBeGreaterThanOrEqual(2);
  });

  it("sendClarificationTimeoutNotification definition exists in email-service.ts (sanity check)", () => {
    const emailServicePath = join(SERVER_DIR, "lib/email-service.ts");
    const source = readFileSync(emailServicePath, "utf-8");
    expect(source).toContain("sendClarificationTimeoutNotification");
  });
});
