// Regression test for Task #2287 remediation of Task #698.
//
// Task #693/#696 established the rule that every call to
// sendStuckSessionNotification must be preceded by an atomic
// createAuditLogIfAbsent claim, so concurrent watchdog ticks / admin
// actions can never send a duplicate stuck-session email for the same
// session. Task #698 asked for a lint/CI rule enforcing that pattern
// going forward but no such check was ever added — a live audit for
// Task #2287 found zero call sites currently unguarded, but nothing in
// the repo would catch a future regression introducing an unguarded
// call site.
//
// This test is a lightweight, dependency-free static check (no server
// boot required) that greps server/routes.ts for every call to
// sendStuckSessionNotification and asserts that a
// storage.createAuditLogIfAbsent(...) guard, followed by an
// `if (...)` gate wrapping the call, appears within a small preceding
// window of source lines.

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const ROUTES_PATH = join(__dirname, "../../server/routes.ts");
const CALL_PATTERN = /sendStuckSessionNotification\s*\(/g;
const GUARD_WINDOW_LINES = 12;

describe("stuck-session notification call-site guard (Task #698 regression)", () => {
  const source = readFileSync(ROUTES_PATH, "utf8");
  const lines = source.split("\n");

  const callLineNumbers: number[] = [];
  lines.forEach((line, idx) => {
    if (CALL_PATTERN.test(line)) {
      callLineNumbers.push(idx);
    }
    CALL_PATTERN.lastIndex = 0;
  });

  it("finds at least one call site to guard against (sanity check)", () => {
    expect(callLineNumbers.length).toBeGreaterThan(0);
  });

  it("wraps every sendStuckSessionNotification call in a createAuditLogIfAbsent-derived guard", () => {
    const unguarded: number[] = [];

    for (const lineIdx of callLineNumbers) {
      const windowStart = Math.max(0, lineIdx - GUARD_WINDOW_LINES);
      const preceding = lines.slice(windowStart, lineIdx + 1).join("\n");

      const hasClaimCall = /createAuditLogIfAbsent\s*\(/.test(preceding);
      const hasIfGate = /if\s*\(\s*\w*[Cc]laimed\s*\)/.test(preceding);

      if (!hasClaimCall || !hasIfGate) {
        unguarded.push(lineIdx + 1); // 1-indexed for readability
      }
    }

    if (unguarded.length > 0) {
      throw new Error(
        `sendStuckSessionNotification called without a createAuditLogIfAbsent claim guard ` +
          `at server/routes.ts line(s): ${unguarded.join(", ")}. Every call site must be ` +
          `preceded by an atomic storage.createAuditLogIfAbsent(...) claim and gated with ` +
          `an "if (...Claimed)" check (see Task #693/#696).`,
      );
    }

    expect(unguarded).toEqual([]);
  });
});
