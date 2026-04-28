/**
 * Task #1140 — post-fix synthetic rerun against persisted live-battery
 * sessions from 2026-04-27.
 *
 * Why a synthetic rerun (not a live re-call against OpenAI):
 * - The bugs were ALL in the synthesis → public-response output path.
 * - The underlying answers were already in the DB. Fixes were assembler-
 *   level. Re-invoking buildPublicResponseForSession against the same
 *   persisted rows isolates the contract change from generation noise.
 * - This avoids burning budget on a cohort whose post-generation state
 *   is fully captured.
 *
 * Output: exports/live-run-2026-04-28/rerun.json + console summary.
 */

import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { buildPublicResponseForSession } from "../../server/lib/runtime/output/public-response-for-session.js";
import { storage } from "../../server/storage.js";

// The 13-prompt battery from 2026-04-27. Session IDs and prompts are
// taken verbatim from exports/live-run-2026-04-27/REPORT.md.
const BATTERY: Array<{ idx: number; sessionId: number; prompt: string }> = [
  { idx: 1,  sessionId: 12937, prompt: "What is the capital of France?" },
  { idx: 2,  sessionId: 12939, prompt: "What are the benefits of exercise?" },
  { idx: 3,  sessionId: 12941, prompt: "Should I quit my job to start a business?" },
  { idx: 4,  sessionId: 12943, prompt: "What makes a brand feel premium?" },
  { idx: 5,  sessionId: 12946, prompt: "What is consciousness?" },
  { idx: 6,  sessionId: 12947, prompt: "Should I move across the country for a relationship?" },
  { idx: 7,  sessionId: 12948, prompt: "Why do I keep sabotaging things that matter to me?" },
  { idx: 8,  sessionId: 12949, prompt: "Is taste in music a real indicator of personality?" },
  { idx: 9,  sessionId: 12950, prompt: "What makes people trust a founder?" },
  { idx: 10, sessionId: 12951, prompt: "What is love?" },
  { idx: 11, sessionId: 12953, prompt: "How many continents are there?" },
  { idx: 12, sessionId: 12954, prompt: "What is the best approach to entering a new market?" },
  { idx: 13, sessionId: 12955, prompt: "What is the nature of reality?" },
];

// Pre-fix postures captured from 2026-04-27 REPORT.md. Used to compute
// per-prompt deltas in the rerun report.
const PREFIX_POSTURES: Record<number, string> = {
  12937: "useful_but_conditional",
  12939: "useful_but_conditional",
  12941: "withheld",
  12943: "useful_but_conditional",
  12946: "useful_but_conditional",
  12947: "useful_but_conditional",
  12948: "not_enough_signal",
  12949: "useful_but_conditional",
  12950: "useful_but_conditional",
  12951: "useful_but_conditional",
  12953: "useful_but_conditional",
  12954: "not_enough_signal",
  12955: "useful_but_conditional",
};

const PREFIX_ANSWER_LEN: Record<number, number> = {
  12937: 2030, 12939: 3371, 12941: 201, 12943: 2922, 12946: 3508,
  12947: 1344, 12948: 0, 12949: 3388, 12950: 4805, 12951: 2641,
  12953: 3566, 12954: 0, 12955: 4587,
};

// Prompts the original task called out as broken.
const FAILING = new Set([12941 /* Q03 */, 12948 /* Q07 */, 12954 /* Q12 */, 12937 /* Q01 wrong posture */, 12953 /* Q11 wrong posture */]);

function classifyPosture(p: string | undefined): string {
  return p ?? "<missing>";
}

async function main() {
  process.env.PUBLIC_RESPONSE_V2 = process.env.PUBLIC_RESPONSE_V2 ?? "1";

  const rows = [];
  for (const item of BATTERY) {
    const session = await storage.getSession(item.sessionId);
    if (!session) {
      rows.push({
        idx: item.idx,
        sessionId: item.sessionId,
        prompt: item.prompt,
        prefixPosture: PREFIX_POSTURES[item.sessionId] ?? null,
        prefixAnswerLen: PREFIX_ANSWER_LEN[item.sessionId] ?? 0,
        postfixPosture: "<session_missing>",
        postfixAnswerLen: 0,
        confidenceReason: null,
        delta: "session_missing",
      });
      continue;
    }
    const pr = await buildPublicResponseForSession(item.sessionId);
    const postfixPosture = classifyPosture(pr?.confidencePosture);
    const postfixAnswerLen = (pr?.answer ?? "").length;
    const prefixPosture = PREFIX_POSTURES[item.sessionId] ?? "<unknown>";
    const prefixLen = PREFIX_ANSWER_LEN[item.sessionId] ?? 0;

    let delta = "unchanged";
    if (postfixPosture !== prefixPosture) delta = `posture_changed:${prefixPosture}->${postfixPosture}`;
    if (prefixLen === 0 && postfixAnswerLen > 0) delta = `recovered_answer:${postfixAnswerLen}_chars`;
    if (prefixLen > 0 && postfixAnswerLen === 0) delta = `lost_answer`;
    if (FAILING.has(item.sessionId) && delta === "unchanged") delta = "still_broken";

    rows.push({
      idx: item.idx,
      sessionId: item.sessionId,
      prompt: item.prompt,
      prefixPosture,
      prefixAnswerLen: prefixLen,
      postfixPosture,
      postfixAnswerLen,
      confidenceReason: pr?.confidenceReason ?? null,
      whyImLeaningThisWay: pr?.whyImLeaningThisWay ?? null,
      delta,
    });
  }

  const outDir = path.resolve("exports/live-run-2026-04-28");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "rerun.json"), JSON.stringify(rows, null, 2));

  // Console summary.
  console.log("idx | session | posture(pre → post)              | len(pre → post) | delta");
  console.log("----|---------|-----------------------------------|------------------|------");
  for (const r of rows) {
    console.log(
      `${String(r.idx).padStart(3)} | ${r.sessionId} | ${r.prefixPosture.padEnd(22)} → ${r.postfixPosture.padEnd(22)} | ${String(r.prefixAnswerLen).padStart(5)} → ${String(r.postfixAnswerLen).padStart(5)} | ${r.delta}`,
    );
  }
  console.log(`\nWrote ${path.join(outDir, "rerun.json")}`);
  process.exit(0);
}

main().catch((err) => {
  console.error("[rerun] failed:", err);
  process.exit(1);
});
