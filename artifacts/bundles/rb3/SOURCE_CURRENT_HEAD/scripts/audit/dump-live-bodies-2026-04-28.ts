/**
 * Dump the actual public-response bodies (post-fix) for the 13-prompt
 * live battery from 2026-04-27 so they can be exported to PDF.
 *
 * Re-invokes `buildPublicResponseForSession` against each persisted
 * session row (the same call path that drove the rerun report) and
 * captures the rendered `answer` text plus posture metadata.
 *
 * Output: exports/live-run-2026-04-28/responses.json
 */
import { writeFileSync } from "fs";
import { join } from "path";
import { buildPublicResponseForSession } from "../../server/lib/runtime/output/public-response-for-session.js";

const BATTERY: Array<{ idx: number; sessionId: number; prompt: string }> = [
  { idx: 1,  sessionId: 12937, prompt: "What is the capital of France?" },
  { idx: 2,  sessionId: 12938, prompt: "What are the benefits of exercise?" },
  { idx: 3,  sessionId: 12939, prompt: "Should I quit my job to start a business?" },
  { idx: 4,  sessionId: 12941, prompt: "What makes a brand feel premium?" },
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

async function main() {
  const out: Array<Record<string, unknown>> = [];
  for (const item of BATTERY) {
    const pr = await buildPublicResponseForSession(item.sessionId);
    const answer = (pr?.answer ?? "") as string;
    const posture = (pr as { posture?: string } | null)?.posture ?? "unknown";
    const confidenceReason =
      (pr as { confidenceReason?: string } | null)?.confidenceReason ?? null;
    const whyImLeaningThisWay =
      ((pr as { whyImLeaningThisWay?: string[] } | null)?.whyImLeaningThisWay ?? []) as string[];
    out.push({
      idx: item.idx,
      sessionId: item.sessionId,
      prompt: item.prompt,
      posture,
      answerLen: answer.length,
      answer,
      confidenceReason,
      whyImLeaningThisWay,
    });
  }
  const outPath = join(process.cwd(), "exports/live-run-2026-04-28/responses.json");
  writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(`Wrote ${outPath} (${out.length} entries)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
