import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("release-gate test-suite timeout contract", () => {
  it("gives the full unit suite a realistic bounded runtime", () => {
    const source = readFileSync(resolve(process.cwd(), "scripts/release-gate.ts"), "utf8");
    const suites = source.slice(
      source.indexOf("const suites:"),
      source.indexOf("const KNOWN_FLAKY_PATTERN"),
    );

    expect(suites).toContain('name: "test:unit"');
    expect(suites).toContain("timeoutMs: 15 * 60_000");
    expect(source).toContain("timeout: suite.timeoutMs");
    expect(source).not.toContain("timeout: 120_000");
  });
});