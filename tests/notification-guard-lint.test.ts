/**
 * Tasks #700 / #701 — Canonical CI: notification-sending guard lint.
 *
 * Mirrors the guard lint checks from server/__tests__/task-698-… but lives in
 * the top-level `tests/` directory so it runs as part of the canonical CI
 * suite (`npx vitest run tests/`).
 *
 * Covered functions (all have DEDUP REQUIREMENT comments in email-service.ts):
 *   - sendStuckSessionNotification         (tasks #693/#695/#696/#698)
 *   - sendClarificationTimeoutNotification (tasks #681/#689/#700)
 *   - sendRunStartEmail                    (task #700 — admin auto-run vs public-run race)
 *   - sendCompletionNotification           (task #700 — completion vs cancel race)
 *   - sendRunCompletionEmail               (task #700 — public-run completion wrapper)
 *
 * Required guard pattern for all:
 *   const xyzClaimed = await storage.createAuditLogIfAbsent({ … });
 *   if (xyzClaimed) {
 *     sendXxxNotification(…).catch(…);
 *   }
 *
 * Exclusion note: email-service.ts is excluded from call-site scanning because
 * it is the implementation file — internal wrapper calls (e.g. sendRunCompletionEmail
 * calling sendCompletionNotification) are implementation details, not consumer call
 * sites that require guards.
 *
 * The brace-scope detector walks backwards from each call line, counting
 * unmatched `{` / `}` pairs to find the structurally enclosing block header.
 * This correctly catches calls that appear AFTER a closed if-Claimed block,
 * which a simple line-lookback scan would miss.
 */

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join, resolve } from "path";

// ---------------------------------------------------------------------------
// Shared guard-detection implementation
// ---------------------------------------------------------------------------

const CLAIMED_IF_RE = /if\s*\(\s*\w*[Cc]laimed\w*\s*\)/;

function isGuarded(lines: string[], callLineIndex: number): boolean {
  let depth = 0;

  for (let i = callLineIndex; i >= 0; i--) {
    const line = lines[i];

    for (let j = line.length - 1; j >= 0; j--) {
      const ch = line[j];

      if (ch === "}") {
        depth++;
      } else if (ch === "{") {
        if (depth > 0) {
          depth--;
        } else {
          const headerStart = Math.max(0, i - 2);
          const blockHeader = lines.slice(headerStart, i + 1).join(" ");
          return CLAIMED_IF_RE.test(blockHeader);
        }
      }
    }
  }

  return false;
}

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

const SERVER_DIR = resolve(__dirname, "../server");

// ---------------------------------------------------------------------------
// Per-function configuration
// ---------------------------------------------------------------------------

interface GuardedFnConfig {
  fnName: string;
  minCallSites: number;
  taskRefs: string;
}

const GUARDED_FUNCTIONS: GuardedFnConfig[] = [
  {
    fnName: "sendStuckSessionNotification",
    minCallSites: 4,
    taskRefs: "#693, #695, #696, #698",
  },
  {
    fnName: "sendClarificationTimeoutNotification",
    minCallSites: 2,
    taskRefs: "#681, #689, #700",
  },
  {
    fnName: "sendRunStartEmail",
    minCallSites: 2,
    taskRefs: "#700",
  },
  {
    fnName: "sendCompletionNotification",
    minCallSites: 3,
    taskRefs: "#700",
  },
  {
    fnName: "sendRunCompletionEmail",
    minCallSites: 2,
    taskRefs: "#700",
  },
];

/**
 * Returns true when a line should be skipped:
 *   - any file inside __tests__ or /tests/ (test fixtures are not production call sites)
 *   - email-service.ts itself (internal wrapper calls are implementation details, not
 *     consumer call sites; the DEDUP REQUIREMENT comment on each function covers intent)
 *   - import declarations
 *   - the function definition / export line
 */
function makeExclusionFilter(fnName: string) {
  const defnRe = new RegExp(
    `(?:export\\s+)?(?:async\\s+)?function\\s+${fnName}`
  );
  return (line: string, filePath: string): boolean => {
    if (filePath.includes("__tests__") || filePath.includes("/tests/")) return true;
    if (filePath.endsWith("lib/email-service.ts")) return true;
    const trimmed = line.trim();
    if (trimmed.startsWith("import ")) return true;
    if (defnRe.test(trimmed)) return true;
    return false;
  };
}

// ---------------------------------------------------------------------------
// Tests — one describe block per guarded function
// ---------------------------------------------------------------------------

for (const cfg of GUARDED_FUNCTIONS) {
  const { fnName, minCallSites, taskRefs } = cfg;
  const isExcluded = makeExclusionFilter(fnName);

  describe(`Notification guard lint — ${fnName}`, () => {
    it("detector: flags a call placed after a closed if-Claimed block", () => {
      const lines = [
        `const xClaimed = await storage.createAuditLogIfAbsent({ sessionId });`,
        `if (xClaimed) {`,
        `  doSomethingElse();`,
        `}`,
        `${fnName}(sessionId, 'arg').catch(console.error);`,
      ];
      const idx = lines.findIndex(l => l.includes(`${fnName}(`));
      expect(isGuarded(lines, idx)).toBe(false);
    });

    it("detector: accepts a call properly nested inside an if-Claimed block", () => {
      const lines = [
        `const xClaimed = await storage.createAuditLogIfAbsent({ sessionId });`,
        `if (xClaimed) {`,
        `  ${fnName}(sessionId, 'arg').catch(e => { console.error(e); });`,
        `}`,
      ];
      const idx = lines.findIndex(l => l.includes(`${fnName}(`));
      expect(isGuarded(lines, idx)).toBe(true);
    });

    it("detector: flags a call at top-level (no enclosing block)", () => {
      const lines = [`${fnName}(sessionId, 'arg');`];
      expect(isGuarded(lines, 0)).toBe(false);
    });

    it("detector: flags a call inside a non-Claimed if block", () => {
      const lines = [
        `if (session.status === 'stuck') {`,
        `  ${fnName}(sessionId, 'arg').catch(console.error);`,
        `}`,
      ];
      const idx = lines.findIndex(l => l.includes(`${fnName}(`));
      expect(isGuarded(lines, idx)).toBe(false);
    });

    it(`every ${fnName} call in the server source is wrapped in an if-Claimed guard`, () => {
      const tsFiles = collectTsFiles(SERVER_DIR);
      const violations: string[] = [];

      for (const filePath of tsFiles) {
        const source = readFileSync(filePath, "utf-8");
        const lines = source.split("\n");

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (!line.includes(`${fnName}(`)) continue;
          if (isExcluded(line, filePath)) continue;

          if (!isGuarded(lines, i)) {
            const relativePath = filePath.replace(resolve(__dirname, "../") + "/", "");
            violations.push(`${relativePath}:${i + 1} — unguarded call: ${line.trim()}`);
          }
        }
      }

      if (violations.length > 0) {
        const message = [
          `Found ${violations.length} unguarded ${fnName} call(s).`,
          "",
          "Every call MUST be preceded by a createAuditLogIfAbsent guard and",
          "wrapped in an `if (…Claimed)` block to prevent duplicate emails.",
          `See tasks ${taskRefs} for the required pattern.`,
          "",
          "Violations:",
          ...violations.map(v => `  • ${v}`),
        ].join("\n");
        throw new Error(message);
      }

      expect(violations).toHaveLength(0);
    });

    it(`finds at least ${minCallSites} guarded ${fnName} call sites (regression guard)`, () => {
      const tsFiles = collectTsFiles(SERVER_DIR);
      let guardedCount = 0;

      for (const filePath of tsFiles) {
        const source = readFileSync(filePath, "utf-8");
        const lines = source.split("\n");

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (!line.includes(`${fnName}(`)) continue;
          if (isExcluded(line, filePath)) continue;
          if (isGuarded(lines, i)) guardedCount++;
        }
      }

      expect(guardedCount).toBeGreaterThanOrEqual(minCallSites);
    });

    it(`${fnName} definition exists in email-service.ts (sanity check)`, () => {
      const emailServicePath = join(SERVER_DIR, "lib/email-service.ts");
      const source = readFileSync(emailServicePath, "utf-8");
      expect(source).toContain(fnName);
    });
  });
}
