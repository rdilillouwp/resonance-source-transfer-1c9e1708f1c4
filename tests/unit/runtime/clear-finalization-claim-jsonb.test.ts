import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";

describe("clearFinalizationClaim JSON/JSONB compatibility", () => {
  it("casts adaptive_intelligence to jsonb before COALESCE", () => {
    const source = fs.readFileSync(path.resolve("server/storage.ts"), "utf8");
    const start = source.lastIndexOf("async clearFinalizationClaim");
    expect(start).toBeGreaterThan(-1);
    const body = source.slice(start, start + 5000);
    expect(body).toMatch(/adaptive_intelligence::jsonb/);
    expect(body).not.toMatch(/COALESCE\(\$\{sessions\.(?:adaptiveIntelligence|adaptive_intelligence)\},\s*['\"]\{\}['\"]::jsonb/);
  });
});
