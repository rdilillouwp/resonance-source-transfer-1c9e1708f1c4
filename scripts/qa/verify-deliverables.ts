/**
 * Final Live Experience QA — deliverable verification.
 *
 * Asserts that every artifact required by Task #1044 is present on disk and
 * structurally consistent with the prompt suite:
 *
 *   1. .local/qa/final-live/FINAL_LIVE_EXPERIENCE_QA_REPORT.md exists and
 *      contains all 8 required section headings.
 *   2. .local/qa/final-live/captures/<id>.json exists for every prompt in
 *      PROMPT_SUITE (12 files), each with a non-null sessionId, finalStatus,
 *      and completedAt timestamp.
 *   3. .local/qa/final-live/captures/<id>.view.json exists for every prompt.
 *   4. .local/qa/final-live/captures/_invite.json exists.
 *   5. .local/qa/final-live/screenshots/ contains at least the 8 numbered
 *      walkthrough captures (00 / 01 / 02 / 03 / 04 / 05 / 06 / 07).
 *
 * Exits non-zero on any missing/inconsistent artifact, so this script can
 * gate any future "QA complete" claim. The report itself is curated narrative
 * (per the task spec's 8-section bug-triage format) and is not regenerated
 * deterministically — but the *evidence* it cites is reproducible from the
 * captures, and this script proves the evidence exists.
 *
 * Usage:
 *   npx tsx scripts/qa/verify-deliverables.ts
 */
import fs from "node:fs";
import path from "node:path";
import { PROMPT_SUITE } from "./_lib";

const ROOT = ".local/qa/final-live";
const REPORT = path.join(ROOT, "FINAL_LIVE_EXPERIENCE_QA_REPORT.md");
const CAPTURES = path.join(ROOT, "captures");
const SCREENSHOTS = path.join(ROOT, "screenshots");

/**
 * Match the actual section heading prefixes in the report. The full headings
 * include trailing context (e.g. "— End-to-End User Journey"), so we match on
 * the numbered prefix only to keep the verifier robust against editorial
 * tweaks to the trailing text.
 */
const REQUIRED_SECTIONS = [
  "## 1. Executive Verdict",
  "## 2. Invite",
  "## 3. Per-Prompt Results",
  "## 4. UX Walkthrough",
  "## 5. Visual",
  "## 6. Bug Report",
  "## 7. System Behavior Notes",
  "## 8. Final Call",
];

const REQUIRED_SCREENSHOT_PREFIXES = ["00", "01", "02", "03", "04", "05", "06", "07"];

interface CaptureFile {
  sessionId?: number | null;
  finalStatus?: string | null;
  completedAt?: string | null;
  error?: unknown;
}

/**
 * Vocabulary of acceptable terminal session.status values. A capture is
 * considered "complete" when finalStatus is non-null AND lives in this set.
 *
 * `failed` is intentionally included — Bug #5 in the report covers a CORE-4
 * hard failure with no AI envelope, and that is still a captured outcome.
 */
const TERMINAL_STATUS_VOCAB = new Set([
  "completed",
  "completed_with_errors",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
  "cancelled",
  "failed",
  "advisory",
  "withheld",
  // Documented non-terminal outcome that the harness records as the "stuck
  // finalizing" finding (Bug #1). Captures with this status are still
  // evidence — the report cites them — so the verifier accepts them.
  "finalizing",
]);

function fileExists(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function dirExists(dirPath: string): boolean {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function checkReport(): string[] {
  const failures: string[] = [];
  if (!fileExists(REPORT)) {
    failures.push(`missing report: ${REPORT}`);
    return failures;
  }
  const body = fs.readFileSync(REPORT, "utf8");
  for (const heading of REQUIRED_SECTIONS) {
    if (!body.includes(heading)) {
      failures.push(`report is missing section heading: "${heading}"`);
    }
  }
  if (body.length < 5000) {
    failures.push(`report is suspiciously small: ${body.length} bytes`);
  }
  return failures;
}

function checkCaptures(): string[] {
  const failures: string[] = [];
  if (!dirExists(CAPTURES)) {
    failures.push(`missing captures dir: ${CAPTURES}`);
    return failures;
  }
  const inviteFile = path.join(CAPTURES, "_invite.json");
  if (!fileExists(inviteFile)) {
    failures.push(`missing invite metadata: ${inviteFile}`);
  }
  for (const prompt of PROMPT_SUITE) {
    const captureFile = path.join(CAPTURES, `${prompt.id}.json`);
    const viewFile = path.join(CAPTURES, `${prompt.id}.view.json`);
    if (!fileExists(captureFile)) {
      failures.push(`missing capture: ${captureFile}`);
      continue;
    }
    if (!fileExists(viewFile)) {
      failures.push(`missing view payload: ${viewFile}`);
    }
    let parsed: CaptureFile;
    try {
      parsed = JSON.parse(fs.readFileSync(captureFile, "utf8")) as CaptureFile;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failures.push(`capture not parseable: ${captureFile} (${message})`);
      continue;
    }
    if (typeof parsed.sessionId !== "number" || parsed.sessionId <= 0) {
      failures.push(`capture missing sessionId: ${captureFile}`);
    }
    if (!parsed.completedAt) {
      failures.push(`capture missing completedAt: ${captureFile}`);
    }
    if (parsed.finalStatus === undefined || parsed.finalStatus === null) {
      failures.push(`capture missing finalStatus: ${captureFile}`);
    } else if (!TERMINAL_STATUS_VOCAB.has(parsed.finalStatus)) {
      failures.push(
        `capture has unrecognized finalStatus="${parsed.finalStatus}": ${captureFile}`,
      );
    }
  }
  return failures;
}

function checkScreenshots(): string[] {
  const failures: string[] = [];
  if (!dirExists(SCREENSHOTS)) {
    failures.push(`missing screenshots dir: ${SCREENSHOTS}`);
    return failures;
  }
  const files = fs.readdirSync(SCREENSHOTS);
  for (const prefix of REQUIRED_SCREENSHOT_PREFIXES) {
    const found = files.some((f) => f.startsWith(`${prefix}-`));
    if (!found) {
      failures.push(`screenshots dir missing entry with prefix "${prefix}-"`);
    }
  }
  return failures;
}

function main(): void {
  const failures = [
    ...checkReport(),
    ...checkCaptures(),
    ...checkScreenshots(),
  ];

  console.log("=== Final Live Experience QA — deliverable verification ===");
  console.log(`Report:       ${REPORT}`);
  console.log(`Captures:     ${CAPTURES}`);
  console.log(`Screenshots:  ${SCREENSHOTS}`);
  console.log(`Prompts:      ${PROMPT_SUITE.length} expected`);

  if (failures.length === 0) {
    console.log("\n[OK] All deliverables present and structurally valid.");
    process.exit(0);
  }

  console.error(`\n[FAIL] ${failures.length} deliverable issue(s):`);
  for (const failure of failures) {
    console.error(`  - ${failure}`);
  }
  process.exit(1);
}

main();
