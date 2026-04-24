import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

describe("terminal-writer uniqueness (Task #1048 Part 17)", () => {
  it("the build-time check passes — no off-path writers of any terminal column", { timeout: 90_000 }, () => {
    const script = resolve(
      __dirname,
      "..",
      "..",
      "scripts",
      "check-terminal-writer-uniqueness.ts",
    );
    const result = spawnSync("npx", ["tsx", script], {
      cwd: resolve(__dirname, "..", ".."),
      encoding: "utf-8",
      timeout: 60_000,
    });
    if (result.status !== 0) {
      const out = (result.stdout ?? "") + (result.stderr ?? "");
      throw new Error(
        `check-terminal-writer-uniqueness failed (exit ${result.status}):\n${out}`,
      );
    }
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("OK — no off-path terminal writers detected");
  });
});
