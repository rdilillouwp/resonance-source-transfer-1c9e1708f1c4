import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getGitProvenance } from "../../../scripts/readiness/common";

function git(root: string, args: string[]): void {
  execFileSync("git", args, { cwd: root, stdio: "ignore" });
}

describe("readiness source provenance", () => {
  it("keeps archived evidence source snapshots outside the live output-pipeline scan", () => {
    const scanner = readFileSync(
      join(process.cwd(), "scripts", "verify-output-pipeline.ts"),
      "utf8",
    );
    const exclusions = scanner.match(
      /const EXCLUDED_GLOBS: string\[\] = \[([\s\S]*?)\n\];/,
    )?.[1];

    expect(exclusions).toBeDefined();
    expect(exclusions).toContain('"artifacts"');
    expect(exclusions).toContain('"reports"');
    expect(scanner).toContain("whole historical source snapshots");
  });

  it("excludes generated readiness evidence but still detects source changes", () => {
    const root = mkdtempSync(join(tmpdir(), "resonance-readiness-provenance-"));
    git(root, ["init"]);
    git(root, ["config", "user.email", "readiness@example.invalid"]);
    git(root, ["config", "user.name", "Readiness Test"]);
    writeFileSync(join(root, "runtime.ts"), "export const version = 1;\n", "utf8");
    git(root, ["add", "runtime.ts"]);
    git(root, ["commit", "-m", "baseline"]);

    const clean = getGitProvenance(root);
    mkdirSync(join(root, "artifacts", "readiness", "run-1"), { recursive: true });
    writeFileSync(join(root, "artifacts", "readiness", "run-1", "manifest.json"), "{}\n", "utf8");
    mkdirSync(join(root, "dist"), { recursive: true });
    writeFileSync(join(root, "dist", "index.js"), "// generated bundle\n", "utf8");
    mkdirSync(join(root, ".local", "readiness"), { recursive: true });
    writeFileSync(join(root, ".local", "readiness", "lease.json"), "{}\n", "utf8");
    mkdirSync(join(root, "test-output", "artifact-quality"), { recursive: true });
    writeFileSync(join(root, "test-output", "artifact-quality", "result.json"), "{}\n", "utf8");
    mkdirSync(join(root, "reports"), { recursive: true });
    writeFileSync(join(root, "reports", "release-gate-generated.md"), "# generated\n", "utf8");
    const evidenceOnly = getGitProvenance(root);
    expect(evidenceOnly.dirty).toBe(false);
    expect(evidenceOnly.sourceFingerprint).toBe(clean.sourceFingerprint);

    writeFileSync(join(root, "runtime.ts"), "export const version = 2;\n", "utf8");
    const sourceChanged = getGitProvenance(root);
    expect(sourceChanged.dirty).toBe(true);
    expect(sourceChanged.sourceFingerprint).not.toBe(clean.sourceFingerprint);
  });
});
