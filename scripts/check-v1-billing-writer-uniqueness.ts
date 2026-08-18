#!/usr/bin/env -S npx tsx

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface V1BillingWriterViolation {
  file: string;
  line: number;
  excerpt: string;
  reason: string;
}

const ROOT = resolve(import.meta.dirname, "..");
const EXACT_WRITER_FILE = "server/lib/v1-parse-run-billing.ts";

function productionMatches(pattern: string): Array<{ file: string; line: number; excerpt: string }> {
  let output = "";
  try {
    output = execFileSync(
      "rg",
      ["-n", "--no-heading", "--glob", "*.ts", pattern, "server"],
      { cwd: ROOT, encoding: "utf8" },
    );
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 1) return [];
    throw error;
  }
  return output.trim().split("\n").filter(Boolean).map((line) => {
    const match = /^([^:]+):(\d+):(.*)$/.exec(line);
    if (!match) throw new Error(`Unparseable rg output: ${line}`);
    return { file: match[1], line: Number(match[2]), excerpt: match[3].trim() };
  });
}

function retiredMethodIsFailClosed(source: string, method: "createApiBillingEvent" | "createBillingEvent"): boolean {
  const start = source.indexOf(`async ${method}(`);
  if (start < 0) return false;
  const nextMethod = source.indexOf("\n  async ", start + 10);
  const body = source.slice(start, nextMethod < 0 ? source.length : nextMethod);
  return body.includes("[V1_BILLING_WRITER_RETIRED]")
    && body.includes("throw new Error")
    && !/db\s*\.\s*insert\s*\(/.test(body)
    && !/INSERT\s+INTO\s+billing_events/i.test(body);
}

export function scanV1BillingWriterUniqueness(): V1BillingWriterViolation[] {
  const violations: V1BillingWriterViolation[] = [];
  const physicalWrites = productionMatches("INSERT\\s+INTO\\s+billing_events|insert\\s*\\(\\s*(?:apiBillingEvents|billingEvents)\\s*\\)");
  for (const hit of physicalWrites) {
    if (hit.file !== EXACT_WRITER_FILE) {
      violations.push({ ...hit, reason: "billing_events physical write outside exact V1 settlement authority" });
    }
  }
  const exactWriterHits = physicalWrites.filter((hit) => hit.file === EXACT_WRITER_FILE);
  if (exactWriterHits.length !== 1) {
    violations.push({
      file: EXACT_WRITER_FILE,
      line: 0,
      excerpt: `physical writer count=${exactWriterHits.length}`,
      reason: "expected exactly one exact billing_events physical writer",
    });
  }

  const genericCalls = productionMatches("\\.(?:createApiBillingEvent|createBillingEvent)\\s*\\(")
    .filter((hit) => hit.file !== "server/storage.ts");
  for (const hit of genericCalls) {
    violations.push({ ...hit, reason: "retired generic billing writer is still called" });
  }

  const storageSource = readFileSync(resolve(ROOT, "server/storage.ts"), "utf8");
  for (const method of ["createApiBillingEvent", "createBillingEvent"] as const) {
    if (!retiredMethodIsFailClosed(storageSource, method)) {
      violations.push({
        file: "server/storage.ts",
        line: 0,
        excerpt: method,
        reason: "generic billing writer is not a fail-closed retired stub",
      });
    }
  }
  for (const marker of [
    "[V1_PARSE_RUN_CREATE_RETIRED]",
    "[V1_PARSE_RUN_TERMINAL_WRITER_RETIRED]",
    "[V1_API_CREDIT_WRITER_RETIRED]",
  ]) {
    if (!storageSource.includes(marker)) {
      violations.push({
        file: "server/storage.ts",
        line: 0,
        excerpt: marker,
        reason: "generic parse-run mutation side door is not fail-closed",
      });
    }
  }
  return violations;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const violations = scanV1BillingWriterUniqueness();
  if (violations.length > 0) {
    for (const violation of violations) {
      console.error(
        `${violation.file}:${violation.line} ${violation.reason}: ${violation.excerpt}`,
      );
    }
    process.exitCode = 1;
  } else {
    console.log("V1 BILLING WRITER UNIQUENESS: PASS");
  }
}
