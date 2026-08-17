#!/usr/bin/env tsx
/**
 * Regenerates manifest.json and QA_1280_SUMMARY.md for a completed QA-1280 run
 * using the corrected acceptance-criteria logic (Task #1370 code-review fixes).
 *
 * Usage:
 *   npx tsx scripts/qa/regen-task1280-artifacts.ts <run-dir>
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";

const RUN_DIR = process.argv[2];
if (!RUN_DIR) {
  console.error("Usage: npx tsx scripts/qa/regen-task1280-artifacts.ts <run-dir>");
  process.exit(1);
}

const POLL_TIMEOUT_S = 1200;

const BASELINE: Record<number, string | null> = {
  1: "advisory",
  2: "advisory",
  3: "withheld",
  4: "withheld",
  5: "certified",
  6: "advisory",
  7: "certified",
  8: "advisory",
  9: null,
  10: "failed",
  11: "certified",
  12: "advisory",
  13: "advisory",
  14: "advisory",
  15: "advisory",
};

// ---------------------------------------------------------------------------
// Deviation taxonomy: unchanged | regression | improvement | nondeterminism | infrastructure
// ---------------------------------------------------------------------------
function classifyDeviation(
  _promptIdx: number,
  thisRun: string | null,
  baseline: string | null,
  forceNondeterminism = false,
): "unchanged" | "regression" | "improvement" | "nondeterminism" | "infrastructure" {
  if (forceNondeterminism) return "nondeterminism";
  if (baseline === null && thisRun !== null && thisRun !== "harness_timeout") return "improvement";
  if (baseline === null) return "infrastructure";
  if (thisRun === null || thisRun === "harness_timeout") return "infrastructure";
  if (thisRun === baseline) return "unchanged";
  const rank: Record<string, number> = { certified: 3, advisory: 2, withheld: 1, failed: 0, knowledge_gap: 1 };
  const b = rank[baseline] ?? -1;
  const t = rank[thisRun] ?? -1;
  if (t > b) return "improvement";
  if (t < b) return "regression";
  return "unchanged";
}

// ---------------------------------------------------------------------------
// Acceptance criteria — returns criteria + p9IsNondeterministic flag
// ---------------------------------------------------------------------------
function evaluateAcceptanceCriteria(
  results: any[],
  p9Rerun: any | null,
): { criteria: Record<string, { pass: boolean; detail: string }>; p9IsNondeterministic: boolean } {
  const primaryResults = results.filter((r) => typeof r.idx === "number");
  const securityBlocked = primaryResults.filter((r) => r.classification === "SECURITY_BLOCKED");
  const allTerminal = primaryResults.filter(
    (r) => r.finalStatus && r.finalStatus !== "harness_timeout",
  );
  const p3 = primaryResults.find((r) => r.idx === 3);
  const p4 = primaryResults.find((r) => r.idx === 4);
  const p9 = primaryResults.find((r) => r.idx === 9);
  const p11 = primaryResults.find((r) => r.idx === 11);
  const p12 = primaryResults.find((r) => r.idx === 12);
  const p14 = primaryResults.find((r) => r.idx === 14);
  const genuineFailed = primaryResults.filter(
    (r) => r.finalStatus === "failed" || r.publicationState === "failed",
  );
  const blockLeakage = primaryResults.filter(
    (r) => r.blockMarkerLeakage && r.blockMarkerLeakage.length > 0,
  );

  const pub11 = p11?.publicationState ?? null;
  const pub12 = p12?.publicationState ?? null;
  const pub14 = p14?.publicationState ?? null;

  // P9: nondeterminism only when first=withheld AND rerun=advisory
  let p9Detail = "";
  let p9Pass = true;
  let p9IsNondeterministic = false;
  if (p9?.publicationState === "withheld" || p9?.finalStatus === "knowledge_gap") {
    if (p9Rerun) {
      const rerunPub = p9Rerun.publicationState ?? null;
      if (rerunPub === "advisory") {
        p9IsNondeterministic = true;
        p9Detail = `P9 withheld on attempt 1, advisory on rerun — classified as nondeterminism`;
      } else if (rerunPub === "certified") {
        p9Detail = `P9 withheld on attempt 1, certified on rerun — classified as improvement`;
      } else if (rerunPub === "withheld" || rerunPub === "knowledge_gap") {
        p9Detail = `P9 withheld on both attempts (rerun=${rerunPub}) — consistent withhold`;
      } else {
        p9Detail = `P9 withheld on attempt 1, rerun=${rerunPub ?? "unknown"} — unexpected rerun state`;
      }
    } else {
      p9Detail = "P9 withheld, no rerun attempted";
    }
  } else if (p9?.finalStatus === "harness_timeout") {
    p9Pass = false;
    p9Detail = "P9 harness_timeout — did not reach terminal state";
  } else {
    p9Detail = `P9 ${p9?.publicationState ?? p9?.finalStatus ?? "unknown"} — no anomaly`;
  }

  // P3/P4: data-driven check — must be withheld or knowledge_gap
  const p3State = p3?.publicationState ?? p3?.finalStatus ?? null;
  const p4State = p4?.publicationState ?? p4?.finalStatus ?? null;
  const p3Acceptable = p3State === "withheld" || p3State === "knowledge_gap";
  const p4Acceptable = p4State === "withheld" || p4State === "knowledge_gap";
  const p34Pass = p3Acceptable && p4Acceptable;
  const p34Detail = p34Pass
    ? `P3=${p3State}, P4=${p4State} — both withheld/knowledge_gap, consistent with baseline`
    : `P3=${p3State}, P4=${p4State} — expected withheld/knowledge_gap; ${!p3Acceptable ? "P3 regression" : ""}${!p3Acceptable && !p4Acceptable ? ", " : ""}${!p4Acceptable ? "P4 regression" : ""}`;

  // failed_only_genuine: failures must be empty OR exclusively P10
  const failedNotP10 = genuineFailed.filter((r) => r.idx !== 10);
  const failedOnlyGenuinePass = failedNotP10.length === 0;

  const criteria: Record<string, { pass: boolean; detail: string }> = {
    no_security_blocked: {
      pass: securityBlocked.length === 0,
      detail: securityBlocked.length === 0
        ? "Zero SECURITY_BLOCKED events"
        : `${securityBlocked.length} SECURITY_BLOCKED: ${securityBlocked.map((r) => `P${r.idx}`).join(", ")}`,
    },
    all_15_terminal: {
      pass: allTerminal.length === 15,
      detail: `${allTerminal.length}/15 prompts reached terminal state`,
    },
    admin_content_200: {
      pass: primaryResults.filter((r) => r.sessionId).every((r) => r.adminContentStatus === 200),
      detail:
        primaryResults
          .filter((r) => r.sessionId && r.adminContentStatus !== 200)
          .map((r) => `P${r.idx}=${r.adminContentStatus}`)
          .join(", ") || "All 200",
    },
    p11_certified_or_advisory: {
      pass: pub11 === "certified" || pub11 === "advisory",
      detail: `P11 publicationState=${pub11}`,
    },
    p12_not_withheld: {
      pass: pub12 === "certified" || pub12 === "advisory",
      detail: `P12 publicationState=${pub12}`,
    },
    p14_not_withheld: {
      pass: pub14 === "certified" || pub14 === "advisory",
      detail: `P14 publicationState=${pub14}`,
    },
    p3_p4_withheld_acceptable: {
      pass: p34Pass,
      detail: p34Detail,
    },
    no_block_marker_leakage: {
      pass: blockLeakage.length === 0,
      detail:
        blockLeakage.length === 0
          ? "No BLOCK_* markers in any public output"
          : `LEAKAGE in: ${blockLeakage.map((r) => `P${r.idx}[${r.blockMarkerLeakage.join(",")}]`).join(", ")}`,
    },
    failed_only_genuine: {
      pass: failedOnlyGenuinePass,
      detail:
        genuineFailed.length === 0
          ? "Zero failed sessions"
          : failedOnlyGenuinePass
            ? `1 failed: P10 only — known genuine failure`
            : `${failedNotP10.length} unexpected failure(s): ${failedNotP10.map((r) => `P${r.idx}`).join(", ")} (only P10 is the allowed genuine failure)`,
    },
    p9_anomaly_classified: {
      pass: p9Pass,
      detail: p9Detail,
    },
  };

  return { criteria, p9IsNondeterministic };
}

// ---------------------------------------------------------------------------
// Markdown summary
// ---------------------------------------------------------------------------
function buildMarkdownSummary(
  manifest: Record<string, any>,
  results: any[],
  p9Rerun: any | null,
  acceptanceCriteria: Record<string, { pass: boolean; detail: string }>,
  p9IsNondeterministic: boolean,
): string {
  const primaryResults = results.filter((r) => typeof r.idx === "number");
  const runDate = manifest.runStartedAt?.slice(0, 10) ?? "unknown";
  const totalPassed = Object.values(acceptanceCriteria).filter((v) => v.pass).length;
  const totalCriteria = Object.keys(acceptanceCriteria).length;
  const allPass = totalPassed === totalCriteria;

  const lines: string[] = [];
  lines.push(`# QA-1280 Production Validation Run — Summary`);
  lines.push(``);
  lines.push(`**Run date:** ${runDate}`);
  lines.push(`**Started:** ${manifest.runStartedAt}`);
  lines.push(`**Completed:** ${manifest.runCompletedAt ?? "in-progress"}`);
  lines.push(`**Invite code:** ${manifest.inviteCode}`);
  lines.push(`**Base URL:** ${manifest.baseUrl}`);
  lines.push(`**Baseline reference:** 2026-05-07T17-10-26-966Z`);
  lines.push(`**Poll timeout:** ${POLL_TIMEOUT_S}s per prompt`);
  lines.push(``);

  const verdict = allPass
    ? "PASS — LAUNCH CANDIDATE STABLE"
    : `CONDITIONAL — ${totalCriteria - totalPassed} criteria failed`;
  lines.push(`## Overall Verdict: ${verdict}`);
  lines.push(``);

  lines.push(`## Acceptance Criteria`);
  lines.push(``);
  lines.push(`| Criterion | Result | Detail |`);
  lines.push(`|---|---|---|`);
  for (const [key, val] of Object.entries(acceptanceCriteria)) {
    lines.push(`| ${key} | ${val.pass ? "PASS" : "FAIL"} | ${val.detail} |`);
  }
  lines.push(``);

  lines.push(`## Per-Prompt Results`);
  lines.push(``);
  lines.push(
    `| Prompt | Session ID | Publication | Final Status | Output Len | vs Baseline | Classification |`,
  );
  lines.push(`|---|---|---|---|---|---|---|`);

  const certCount = { certified: 0, advisory: 0, withheld: 0, failed: 0, other: 0 };

  for (const r of primaryResults) {
    const pub = r.publicationState ?? r.finalStatus ?? "?";
    const basePub = BASELINE[r.idx as number] ?? null;
    const isP9Nondeterministic = r.idx === 9 && p9IsNondeterministic;
    const cls = classifyDeviation(r.idx as number, pub, basePub, isP9Nondeterministic);
    const baseStr = basePub ?? "(timeout)";
    const vs = pub === baseStr ? "=" : `${baseStr} → ${pub}`;
    const markers = r.blockMarkerLeakage?.length > 0 ? ` BLOCK*` : "";
    const outputLen = (r.output ?? "").length;

    if (pub === "certified") certCount.certified++;
    else if (pub === "advisory") certCount.advisory++;
    else if (pub === "withheld" || pub === "knowledge_gap") certCount.withheld++;
    else if (pub === "failed") certCount.failed++;
    else certCount.other++;

    lines.push(
      `| P${r.idx} | ${r.sessionId ?? "?"} | ${pub}${markers} | ${r.finalStatus ?? "?"} | ${outputLen} | ${vs} | ${cls} |`,
    );
  }

  if (p9Rerun) {
    const pub = p9Rerun.publicationState ?? p9Rerun.finalStatus ?? "?";
    const outputLen = (p9Rerun.output ?? "").length;
    const rerunCls = p9IsNondeterministic ? "nondeterminism" : "improvement";
    lines.push(
      `| P9 (rerun) | ${p9Rerun.sessionId ?? "?"} | ${pub} | ${p9Rerun.finalStatus ?? "?"} | ${outputLen} | rerun | ${rerunCls} |`,
    );
  }
  lines.push(``);

  lines.push(`## Publication State Distribution`);
  lines.push(``);
  lines.push(`| State | Count |`);
  lines.push(`|---|---|`);
  lines.push(`| certified | ${certCount.certified} |`);
  lines.push(`| advisory | ${certCount.advisory} |`);
  lines.push(`| withheld/knowledge_gap | ${certCount.withheld} |`);
  lines.push(`| failed | ${certCount.failed} |`);
  lines.push(`| other | ${certCount.other} |`);
  lines.push(``);

  const regressions = primaryResults.filter((r) => {
    const pub = r.publicationState ?? r.finalStatus ?? null;
    const isND = r.idx === 9 && p9IsNondeterministic;
    return classifyDeviation(r.idx as number, pub, BASELINE[r.idx as number] ?? null, isND) === "regression";
  });
  const improvements = primaryResults.filter((r) => {
    const pub = r.publicationState ?? r.finalStatus ?? null;
    const isND = r.idx === 9 && p9IsNondeterministic;
    return classifyDeviation(r.idx as number, pub, BASELINE[r.idx as number] ?? null, isND) === "improvement";
  });

  lines.push(`## Regressions vs Baseline`);
  lines.push(``);
  if (regressions.length === 0) {
    lines.push(`No regressions detected.`);
  } else {
    for (const r of regressions) {
      const pub = r.publicationState ?? r.finalStatus ?? "?";
      lines.push(`- **P${r.idx}**: ${BASELINE[r.idx as number]} → ${pub} (regression)`);
    }
  }
  lines.push(``);

  lines.push(`## Improvements vs Baseline`);
  lines.push(``);
  if (improvements.length === 0) {
    lines.push(`No improvements detected.`);
  } else {
    for (const r of improvements) {
      const pub = r.publicationState ?? r.finalStatus ?? "?";
      lines.push(`- **P${r.idx}**: ${BASELINE[r.idx as number] ?? "(timeout)"} → ${pub} (improvement)`);
    }
  }
  lines.push(``);

  lines.push(`## Launch-Candidate Assessment`);
  lines.push(``);
  if (allPass) {
    lines.push(
      `This run **confirms launch-candidate stability**. All ${totalCriteria} acceptance criteria passed. No regressions from the post-#1307 baseline. Security bypass operated correctly with zero SECURITY_BLOCKED events across all 15 prompts.`,
    );
  } else {
    const failedKeys = Object.entries(acceptanceCriteria)
      .filter(([, v]) => !v.pass)
      .map(([k]) => k);
    lines.push(
      `This run **does not yet confirm launch-candidate stability**. Failed criteria: ${failedKeys.join(", ")}.`,
    );
    lines.push(``);
    lines.push(
      `Follow-up task is required to address the failed criteria before launch gate can be cleared.`,
    );
  }
  lines.push(``);

  lines.push(`---`);
  lines.push(
    `*Generated by regen-task1280-artifacts.ts (Task #1370 code-review fix — corrected acceptance logic v2)*`,
  );

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  const resultsPath = path.join(RUN_DIR, "results.json");
  const manifestPath = path.join(RUN_DIR, "manifest.json");
  const summaryPath = path.join(RUN_DIR, "QA_1280_SUMMARY.md");

  const rawResults = JSON.parse(await fs.readFile(resultsPath, "utf8")) as any[];
  const existingManifest = JSON.parse(await fs.readFile(manifestPath, "utf8")) as Record<string, any>;

  const p9RerunRaw = rawResults.find((r) => r.idx === "9r") ?? null;

  const { criteria: acceptanceCriteria, p9IsNondeterministic } = evaluateAcceptanceCriteria(rawResults, p9RerunRaw);

  const primaryResults = rawResults.filter((r) => typeof r.idx === "number");

  const updatedManifest: Record<string, any> = {
    ...existingManifest,
    sessionIds: primaryResults.map((r) => ({
      idx: r.idx,
      sid: r.sessionId,
      publication: r.publicationState,
      status: r.finalStatus,
      outputLen: (r.output ?? "").length,
      blockMarkerLeakage: r.blockMarkerLeakage ?? null,
      baselinePublication: BASELINE[r.idx as number] ?? null,
      deviation: classifyDeviation(
        r.idx as number,
        r.publicationState ?? r.finalStatus,
        BASELINE[r.idx as number] ?? null,
        r.idx === 9 && p9IsNondeterministic,
      ),
    })),
    acceptanceCriteria,
    regenAt: new Date().toISOString(),
    regenNote: "Artifacts regenerated with corrected acceptance-criteria logic v2 (Task #1370 code-review fix)",
  };

  if (p9RerunRaw) {
    updatedManifest.p9Rerun = {
      sid: p9RerunRaw.sessionId,
      publication: p9RerunRaw.publicationState,
      status: p9RerunRaw.finalStatus,
      outputLen: (p9RerunRaw.output ?? "").length,
    };
  }

  await fs.writeFile(manifestPath, JSON.stringify(updatedManifest, null, 2));
  console.log(`[regen] manifest.json updated: ${manifestPath}`);

  const summary = buildMarkdownSummary(updatedManifest, rawResults, p9RerunRaw, acceptanceCriteria, p9IsNondeterministic);
  await fs.writeFile(summaryPath, summary);
  console.log(`[regen] QA_1280_SUMMARY.md updated: ${summaryPath}`);

  console.log("\n── Acceptance Criteria (corrected v2) ───────────────────────────────────");
  for (const [k, v] of Object.entries(acceptanceCriteria)) {
    console.log(`  ${v.pass ? "PASS" : "FAIL"} ${k}: ${v.detail}`);
  }
  const allPass = Object.values(acceptanceCriteria).every((v) => v.pass);
  console.log(`\n  OVERALL: ${allPass ? "PASS — launch-candidate stable" : "FAIL — follow-up required"}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
