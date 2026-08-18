import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("release gate publication-authority flags", () => {
  it("blocks an explicit canonical publication authority kill switch", () => {
    const source = readFileSync(resolve(process.cwd(), "scripts/release-gate.ts"), "utf8");
    const requiredFlagsStart = source.indexOf("const requiredActive:");
    const requiredFlagsEnd = source.indexOf("let anyFail", requiredFlagsStart);
    expect(requiredFlagsStart).toBeGreaterThanOrEqual(0);
    expect(requiredFlagsEnd).toBeGreaterThan(requiredFlagsStart);
    const requiredFlagsBlock = source.slice(requiredFlagsStart, requiredFlagsEnd);
    expect(requiredFlagsBlock).toContain('key: "CANONICAL_PUBLICATION_AUTHORITY_V1"');
    expect(requiredFlagsBlock).toContain("Required so no legacy publication selector can bypass");
  });
});
