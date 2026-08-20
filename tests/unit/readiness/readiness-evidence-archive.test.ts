import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  excludedGitTreeEntries,
  sha256File,
  SOURCE_ARCHIVE_EXCLUDED_PATHS,
  sourceArchivePathspecs,
} from "../../../scripts/readiness/common";

function git(root: string, args: string[]): void {
  execFileSync("git", args, { cwd: root, stdio: "ignore" });
}

describe("readiness evidence archive", () => {
  it("hashes the observed 2,926,012,245-byte failure size in bounded chunks", () => {
    const root = mkdtempSync(join(tmpdir(), "resonance-large-hash-"));
    const sparseFile = join(root, "larger-than-2-gib.bin");
    try {
      writeFileSync(sparseFile, "sparse-prefix");
      truncateSync(sparseFile, 2_926_012_245);

      expect(statSync(sparseFile).size).toBe(2_926_012_245);
      expect(sha256File(sparseFile)).toBe(
        "70cf21f97b4e1eb1841509fa53403e5ea08b04515d005bf3290dd9ac468503b2",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 20_000);

  it("keeps generated evidence roots out of the exact-HEAD source snapshot", () => {
    const root = mkdtempSync(join(tmpdir(), "resonance-source-archive-"));
    const archive = join(root, "source.tar");
    try {
      git(root, ["init"]);
      git(root, ["config", "user.email", "readiness@example.invalid"]);
      git(root, ["config", "user.name", "Readiness Test"]);
      mkdirSync(join(root, "server"), { recursive: true });
      mkdirSync(join(root, "artifacts", "bundles"), { recursive: true });
      mkdirSync(join(root, "downloads"), { recursive: true });
      mkdirSync(join(root, "reports"), { recursive: true });
      writeFileSync(join(root, "server", "index.ts"), "export const live = true;\n", "utf8");
      writeFileSync(join(root, "artifacts", "bundles", "old.zip"), "archived evidence", "utf8");
      writeFileSync(join(root, "downloads", "source.zip"), "bulk download", "utf8");
      writeFileSync(join(root, "reports", "old.md"), "generated report", "utf8");
      writeFileSync(
        join(root, "RESONANCE_READINESS_EVIDENCE_20260810T050838Z.zip"),
        "root readiness archive",
        "utf8",
      );
      git(root, ["add", "."]);
      git(root, ["commit", "-m", "fixture"]);

      const excludedEntries = excludedGitTreeEntries(root, "HEAD");

      execFileSync(
        "git",
        ["archive", "--format=tar", `--output=${archive}`, "HEAD", "--", ...sourceArchivePathspecs()],
        { cwd: root, stdio: "ignore" },
      );
      const entries = execFileSync("tar", ["-tf", archive], { encoding: "utf8" });

      expect(SOURCE_ARCHIVE_EXCLUDED_PATHS).toEqual([
        "artifacts",
        "downloads",
        "reports",
        "RESONANCE_READINESS_EVIDENCE_20260810T050838Z.zip",
      ]);
      expect(excludedEntries).toHaveLength(4);
      expect(excludedEntries).toEqual(expect.arrayContaining([
        expect.objectContaining({
          path: "artifacts/bundles/old.zip",
          mode: "100644",
          size_bytes: 17,
        }),
        expect.objectContaining({
          path: "downloads/source.zip",
          mode: "100644",
          size_bytes: 13,
        }),
        expect.objectContaining({
          path: "reports/old.md",
          mode: "100644",
          size_bytes: 16,
        }),
        expect.objectContaining({
          path: "RESONANCE_READINESS_EVIDENCE_20260810T050838Z.zip",
          mode: "100644",
          size_bytes: 22,
        }),
      ]));
      expect(excludedEntries.every((entry) => /^[0-9a-f]{40,64}$/.test(entry.blob))).toBe(true);
      expect(entries).toContain("server/index.ts");
      expect(entries).not.toContain("artifacts/");
      expect(entries).not.toContain("downloads/");
      expect(entries).not.toContain("reports/");
      expect(entries).not.toContain("RESONANCE_READINESS_EVIDENCE_20260810T050838Z.zip");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("records excluded payload provenance instead of claiming a full repository archive", () => {
    const orchestrator = readFileSync(
      join(process.cwd(), "scripts", "readiness", "run-current-head-readiness.ts"),
      "utf8",
    );

    expect(orchestrator).toContain('snapshot_kind: "application_source_only_not_full_repository"');
    expect(orchestrator).toContain('"01_excluded_tree_manifest.json"');
    expect(orchestrator).toContain("excluded_tree_manifest_sha256");
    expect(orchestrator).toContain("excluded_tree_entry_count");
    expect(orchestrator).toContain("path, mode, blob id, and size");
  });

  it("writes newly generated readiness evidence to private local storage by default", () => {
    const orchestrator = readFileSync(
      join(process.cwd(), "scripts", "readiness", "run-current-head-readiness.ts"),
      "utf8",
    );
    const canary = readFileSync(
      join(process.cwd(), "scripts", "readiness", "run-current-head-canary.ts"),
      "utf8",
    );

    expect(orchestrator).toContain('process.env.RESONANCE_READINESS_OUTPUT_ROOT ?? ".local/readiness"');
    expect(canary).toContain('process.env.RESONANCE_READINESS_OUTPUT_ROOT ?? ".local/readiness"');
  });
});
