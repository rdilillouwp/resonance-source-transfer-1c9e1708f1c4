/**
 * audit:sync — keeps answer-discard-sites.json in sync after large code
 * insertions without requiring a manual Python-remap pass.
 *
 * What this does
 * ──────────────
 * 1. Runs `answer-discard-sites-update-contexts.ts --fix-lines` to re-anchor
 *    all `lines[]` entries by searching for their stored `contexts[]` strings
 *    in the current source files.
 * 2. Checks `git diff` against HEAD for `tests/unit/audits/answer-discard-sites.json`.
 *    This uses HEAD as the reference point — not just the pre-run bytes — so a
 *    pre-existing uncommitted baseline change is detected even when update-contexts
 *    itself makes no further edits in this run.
 * 3. Reports the result and exits with a distinct code:
 *      0  — baseline is clean (no uncommitted diff against HEAD)
 *      1  — unresolvable context strings were found; these cannot be fixed
 *           automatically and require manual intervention
 *      2  — drift was repaired (lines[] re-anchored successfully); the updated
 *           JSON should be staged and committed
 *
 * Exit-code semantics (for callers / the pre-commit hook):
 *   0  → nothing to do, commit can proceed as-is
 *   1  → hard stop: fix the reported unresolvable entries manually, then re-run
 *   2  → normal drift: baseline was updated on disk; stage the JSON and commit
 *
 * Usage
 * ─────
 *   npx tsx scripts/audits/audit-sync.ts              # sync + diff check
 *   npx tsx scripts/audits/audit-sync.ts --warn-only  # exit 0 even on drift
 *                                                      # (still exits 1 on errors)
 * Or via npm:
 *   npm run audit:sync
 *
 * Pre-commit hook
 * ───────────────
 *   Run `scripts/audits/install-audit-pre-commit-hook.sh` once to install
 *   the hook.  After installation, every `git commit` that touches a scanned
 *   source file or the JSON baseline automatically re-anchors the baseline.
 *   The hook handles all three exit codes transparently:
 *     exit 0 → commit continues normally
 *     exit 1 → commit aborted; operator fixes unresolvable entries
 *     exit 2 → baseline updated on disk, auto-staged, commit continues
 */
import { execSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SITES_JSON_REL = "tests/unit/audits/answer-discard-sites.json";
const SITES_JSON = path.join(REPO_ROOT, SITES_JSON_REL);
const UPDATE_SCRIPT = path.join(
  REPO_ROOT,
  "scripts",
  "audits",
  "answer-discard-sites-update-contexts.ts",
);

function main(): void {
  const args = process.argv.slice(2);
  const warnOnly = args.includes("--warn-only");

  // ── Step 1: run the update-contexts script in --fix-lines mode ───────────
  console.log("audit:sync — running answer-discard-sites-update-contexts --fix-lines …");
  const result = spawnSync(
    "npx",
    ["tsx", UPDATE_SCRIPT, "--fix-lines"],
    { cwd: REPO_ROOT, stdio: "inherit", shell: false },
  );

  if (result.error) {
    console.error("audit:sync — failed to spawn update-contexts script:", result.error.message);
    process.exit(1);
  }

  const updateCtxFailed = result.status !== 0;

  // ── Step 2: check git diff against HEAD ──────────────────────────────────
  // Always compare against HEAD, not just pre-run bytes, so that a
  // pre-existing uncommitted baseline change is surfaced even when
  // update-contexts itself made no new edits in this run.
  let gitDiffOutput = "";
  let hasDiff = false;
  try {
    // `git diff HEAD` compares the working tree against HEAD, covering both
    // staged and unstaged divergence.  Plain `git diff` only compares the
    // working tree to the index, so a pre-existing staged-but-not-committed
    // baseline change would be reported as clean — incorrectly.
    gitDiffOutput = execSync(`git diff HEAD -- "${SITES_JSON_REL}"`, {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    hasDiff = gitDiffOutput.trim().length > 0;
  } catch {
    // git unavailable — compare working-tree bytes against HEAD via git show.
    try {
      const head = execSync(`git show HEAD:${SITES_JSON_REL}`, {
        cwd: REPO_ROOT,
        encoding: "utf8",
      });
      const disk = fs.existsSync(SITES_JSON) ? fs.readFileSync(SITES_JSON, "utf8") : "";
      hasDiff = head !== disk;
      gitDiffOutput = hasDiff ? "(git diff HEAD unavailable — compare manually)" : "";
    } catch {
      gitDiffOutput = "(git unavailable — skipping diff check)";
      hasDiff = false;
    }
  }

  // ── Step 3: handle unresolvable-context failures ─────────────────────────
  if (updateCtxFailed) {
    // The update-contexts script already printed the list of unresolvable
    // entries.  If the JSON also has uncommitted drift from this run, surface
    // it, but the primary exit is 1 (manual intervention required).
    if (hasDiff) {
      console.log(
        `\naudit:sync — note: some entries were re-anchored before the error above.\n` +
          `Stage those repairs after fixing the unresolvable entries:\n` +
          `  git add ${SITES_JSON_REL}`,
      );
    }
    console.error(
      `\naudit:sync — update-contexts exited with errors.\n` +
        `Manually fix the reported entries in answer-discard-sites.json, then re-run:\n` +
        `  npm run audit:sync`,
    );
    process.exit(1);
  }

  // ── Step 4: clean or repaired ─────────────────────────────────────────────
  if (!hasDiff) {
    console.log("audit:sync — baseline is in sync with HEAD. Nothing to stage.");
    process.exit(0);
  }

  // Drift was repaired.  Summarise the changed entries.
  let summary = "";
  try {
    // Parse the changed line numbers from the git diff output.
    const changedLines = (gitDiffOutput.match(/^[+-]\s+"lines":\s*\[([^\]]+)\]/gm) ?? [])
      .slice(0, 10)
      .join("\n  ");
    if (changedLines) summary = `\nChanged lines[] blocks (first 10):\n  ${changedLines}`;
  } catch {
    // best-effort summary
  }

  const message =
    `\naudit:sync — baseline drift detected and repaired.${summary}\n\n` +
    `Stage the updated file before committing:\n` +
    `  git add ${SITES_JSON_REL}\n\n` +
    `Raw diff:\n` +
    gitDiffOutput;

  console.warn(message);

  if (warnOnly) {
    console.log("audit:sync — --warn-only: exiting 0 despite drift.");
    process.exit(0);
  } else {
    // Exit 2: drift repaired — distinct from exit 1 (unresolvable error).
    // Callers (e.g. the pre-commit hook) use this code to auto-stage and
    // continue, rather than aborting the commit.
    process.exit(2);
  }
}

main();
