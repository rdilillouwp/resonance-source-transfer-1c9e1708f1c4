/**
 * Task #2867 — Pure aggregation helpers for the CE summary pipeline.
 *
 * Extracted from score-control-effectiveness.ts and report-control-effectiveness.ts
 * so they can be imported by tests without triggering the scripts' top-level
 * file-system side effects.
 *
 * No side-effects at module level. Safe to import in unit tests.
 */

import type { ControlPairOutput } from "./types";
import type { GroupScoringResult } from "../../../server/lib/benchmark/control-effectiveness";

// ── Types ──────────────────────────────────────────────────────────────────

export interface WithheldBreakdown {
  product_failure_canned_no_usable_answer: number;
  correct_withhold: number;
  unknown_withhold: number;
  total_withheld: number;
}

// ── H7: aggregateWithheldBreakdown ─────────────────────────────────────────

/**
 * Iterates over all collected pair outputs and tallies their
 * `withheld_classification` field into the four-bucket breakdown written
 * into control-effectiveness-summary.json.
 *
 * Pairs whose classification is null/undefined are silently skipped.
 */
export function aggregateWithheldBreakdown(
  pairs: ControlPairOutput[],
): WithheldBreakdown {
  const result: WithheldBreakdown = {
    product_failure_canned_no_usable_answer: 0,
    correct_withhold: 0,
    unknown_withhold: 0,
    total_withheld: 0,
  };
  for (const pair of pairs) {
    const wc = pair.withheld_classification;
    if (wc === "product_failure_canned_no_usable_answer") {
      result.product_failure_canned_no_usable_answer++;
      result.total_withheld++;
    } else if (wc === "correct_withhold") {
      result.correct_withhold++;
      result.total_withheld++;
    } else if (wc === "unknown_withhold") {
      result.unknown_withhold++;
      result.total_withheld++;
    }
  }
  return result;
}

// ── H5: aggregateFamilyCoverage ────────────────────────────────────────────

/**
 * Counts how many valid scoring results (causal + supplemental) exist per
 * failure family. The fixture map is used to resolve fixture_id → failureFamily.
 * Results with an unknown fixture_id are counted under "unknown".
 */
export function aggregateFamilyCoverage(
  results: GroupScoringResult[],
  fixtureMap: Map<string, { failureFamily: string }>,
): Record<string, number> {
  const coverage: Record<string, number> = {};
  for (const result of results) {
    const family = fixtureMap.get(result.fixture_id)?.failureFamily ?? "unknown";
    coverage[family] = (coverage[family] ?? 0) + 1;
  }
  return coverage;
}

// ── Markdown helpers (inline — no dependency on the report script) ─────────

function heading(level: number, text: string): string {
  return `${"#".repeat(level)} ${text}\n`;
}

function table(headers: string[], rows: string[][]): string {
  const header = `| ${headers.join(" | ")} |`;
  const sep = `| ${headers.map(() => "---").join(" | ")} |`;
  const body = rows.map((row) => `| ${row.join(" | ")} |`).join("\n");
  return `${header}\n${sep}\n${body}\n`;
}

// ── H7: renderWithheldBreakdown ────────────────────────────────────────────

/**
 * Renders the withheld-pair breakdown as a markdown section.
 * Returns an empty string when `wb` is absent or `total_withheld` is zero
 * (consistent with how the report script treats pairs where nothing was withheld).
 */
export function renderWithheldBreakdown(wb: WithheldBreakdown | undefined | null): string {
  if (!wb || wb.total_withheld === 0) return "";

  return (
    heading(3, "Withheld Pair Breakdown") +
    table(
      ["Classification", "Count"],
      [
        [
          "product_failure_canned_no_usable_answer",
          String(wb.product_failure_canned_no_usable_answer),
        ],
        ["correct_withhold", String(wb.correct_withhold)],
        ["unknown_withhold", String(wb.unknown_withhold)],
        ["**Total withheld**", `**${wb.total_withheld}**`],
      ],
    ) +
    "\n"
  );
}
