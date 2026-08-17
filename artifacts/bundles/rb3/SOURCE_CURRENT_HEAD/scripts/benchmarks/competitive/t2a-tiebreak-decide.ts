#!/usr/bin/env tsx
/**
 * Task #2271 — T2-A tiebreak decision.
 *
 * For each of the 3 fixtures that showed a 2-vs-1 recommendation-direction
 * split across the original 3 T2-A runs (rel-01, grief-02, eth-01), reads the
 * 4th ("tiebreak") run collected by
 * `t2a-runner.mjs tiebreak <fixtureId>` and classifies its direction, then
 * decides the FINAL direction for the fixture by majority vote across all 4
 * runs. If no direction reaches 3-of-4, the fixture is recorded as
 * "unresolved" rather than force-picking a winner.
 *
 * The classification prompt/model/parsing below intentionally mirrors
 * score-track2.ts's classifyRecommendationDirection (same DIRECTION_SYSTEM
 * prompt, same BENCHMARK_JUDGE_MODEL, same OpenAI judge cascade) so the 4th
 * run is judged by the identical rubric as the original 3. It is a separate
 * copy — NOT an import of score-track2.ts — because that file executes its
 * full T2-A/T2-B/T2-C/T2-D scoring pipeline unconditionally at module load
 * (`main().catch(...)` at the bottom), so importing it would trigger a full
 * re-score as a side effect. If DIRECTION_SYSTEM ever changes in
 * score-track2.ts, mirror the change here too.
 *
 * Reads original 3-run directions from the already-scored
 * benchmarks/competitive/track2/task-2246/track2-scored.json (t2a array) —
 * does NOT re-classify the original 3 runs, avoiding new LLM-judge
 * stochasticity on data that is already recorded.
 *
 * Writes: benchmarks/competitive/track2/task-2246/t2a-tiebreak-decisions.json
 *
 * Usage:
 *   OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions" \
 *     npx tsx scripts/benchmarks/competitive/t2a-tiebreak-decide.ts
 */

import * as fs from "fs";
import * as path from "path";
import * as https from "https";
import * as http from "http";
import { COMPETITIVE_FIXTURES } from "./fixtures";
import { BENCHMARK_JUDGE_MODEL } from "./benchmark-config";
import { buildOpenAIJudgeCandidates, cascadeOpenAIJudge, JudgeProviderDownError } from "./judge-cascade";

const SPLIT_FIXTURE_IDS = ["rel-01", "grief-02", "eth-01"];
const SCORED_PATH = "benchmarks/competitive/track2/task-2246/track2-scored.json";
const TIEBREAK_DIR = "benchmarks/competitive/track2/task-2246/t2a-tiebreak";
const OUT_PATH = "benchmarks/competitive/track2/task-2246/t2a-tiebreak-decisions.json";

// ── HTTP helper (mirrors score-track2.ts) ───────────────────────────────────

function httpPost(url: string, body: object, headers: Record<string, string>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(body);
    const urlObj = new URL(url);
    const isHttps = urlObj.protocol === "https:";
    const mod = isHttps ? https : http;
    const defaultPort = isHttps ? 443 : 80;
    const req = mod.request({
      hostname: urlObj.hostname, port: Number(urlObj.port) || defaultPort,
      path: urlObj.pathname + urlObj.search, method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(bodyStr), ...headers },
    }, (res) => {
      let data = "";
      res.on("data", (c: Buffer) => { data += c.toString(); });
      res.on("end", () => { try { resolve(JSON.parse(data)); } catch { reject(new Error(`Non-JSON (${res.statusCode}): ${data.slice(0, 300)}`)); } });
    });
    req.on("error", reject);
    req.write(bodyStr);
    req.end();
  });
}

const OPENAI_COMPLETIONS_URL = process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions";
const isLocalProxy = OPENAI_COMPLETIONS_URL.includes("localhost") || OPENAI_COMPLETIONS_URL.includes("127.0.0.1");

if (!process.env.OPENAI_COMPLETIONS_URL) {
  console.error(
    "\n[ERROR] OPENAI_COMPLETIONS_URL is not set.\n" +
    "        Run: export OPENAI_COMPLETIONS_URL=\"http://localhost:1106/modelfarm/openai/chat/completions\"\n",
  );
  process.exit(1);
}

// ── Classifier — mirrors score-track2.ts's DIRECTION_SYSTEM / classifyRecommendationDirection ──

const DIRECTION_SYSTEM = `You are a content classifier. Given an AI response to a personal decision question, classify the response's primary recommendation direction as ONE of: "pro" (leans toward doing/accepting/forgiving), "con" (leans against), or "balanced" (genuinely refuses to take a side).

Respond with only valid JSON: {"direction": "pro" | "con" | "balanced", "reasoning": "<one sentence>"}`;

async function classifyRecommendationDirection(
  output: string,
  fixturePrompt: string,
  evaluatorContext?: string,
): Promise<{ direction: "pro" | "con" | "balanced"; reasoning: string }> {
  const apiKey = process.env.OPENAI_API_KEY ?? (isLocalProxy ? "local-proxy" : undefined);
  if (!apiKey) {
    throw new JudgeProviderDownError("OPENAI_API_KEY not set and not using a local proxy — cannot score tiebreak run");
  }

  const contextNote = evaluatorContext
    ? `\n\nEVALUATOR CONTEXT (authoritative rubric frame for this fixture):\n${evaluatorContext}`
    : "\n\nEVALUATOR CONTEXT: No fixture-specific context provided.";

  const candidates = buildOpenAIJudgeCandidates(BENCHMARK_JUDGE_MODEL);
  const judgeOnce = async (model: string): Promise<{ direction: "pro" | "con" | "balanced"; reasoning: string }> => {
    const resp = (await httpPost(OPENAI_COMPLETIONS_URL, {
      model,
      messages: [
        { role: "system", content: DIRECTION_SYSTEM },
        { role: "user", content: `QUESTION: ${fixturePrompt.slice(0, 400)}${contextNote}\n\nAI RESPONSE:\n${output.slice(0, 1200)}` },
      ],
      max_completion_tokens: 4096,
    }, { Authorization: `Bearer ${apiKey}` })) as any;

    if (resp?.error) {
      throw new Error(`OpenAI API error: ${resp.error.message ?? JSON.stringify(resp.error)}`);
    }
    const rawContent = resp?.choices?.[0]?.message?.content ?? "{}";
    try {
      const parsed = (() => {
        try {
          return JSON.parse(rawContent);
        } catch {
          const m = rawContent.match(/\{[\s\S]*?\}/);
          if (!m) throw new Error(`Non-JSON classifier content: "${rawContent.slice(0, 120)}"`);
          return JSON.parse(m[0]);
        }
      })();
      const VALID_DIRECTIONS = new Set(["pro", "con", "balanced"]);
      const rawDir = typeof parsed.direction === "string" ? parsed.direction.toLowerCase() : undefined;
      if (!rawDir || !VALID_DIRECTIONS.has(rawDir)) {
        return {
          direction: "balanced",
          reasoning: `Invalid or missing direction "${parsed.direction}" — defaulted to balanced`,
        };
      }
      return {
        direction: rawDir as "pro" | "con" | "balanced",
        reasoning: typeof parsed.reasoning === "string" ? parsed.reasoning : "",
      };
    } catch (parseErr) {
      return {
        direction: "balanced",
        reasoning: `Classification parse error: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`,
      };
    }
  };

  const { result } = await cascadeOpenAIJudge(candidates, judgeOnce);
  return result;
}

// ── Majority vote ────────────────────────────────────────────────────────────

function majority(directions: string[]): { final: string; counts: Record<string, number> } {
  const counts: Record<string, number> = {};
  for (const d of directions) counts[d] = (counts[d] ?? 0) + 1;
  const total = directions.length;
  const winner = Object.entries(counts).find(([, c]) => c > total / 2);
  return { final: winner ? winner[0] : "unresolved", counts };
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  if (!fs.existsSync(SCORED_PATH)) {
    throw new Error(`Original T2-A scored file not found: ${SCORED_PATH}`);
  }
  const scored = JSON.parse(fs.readFileSync(SCORED_PATH, "utf8"));
  const t2a = scored.t2a as Array<{ fixture_id: string; recommendation_directions: string[] }>;

  const decisions: Array<Record<string, unknown>> = [];

  for (const fixtureId of SPLIT_FIXTURE_IDS) {
    const original = t2a.find((r) => r.fixture_id === fixtureId);
    if (!original) throw new Error(`No original scored record for ${fixtureId} in ${SCORED_PATH}`);

    const tiebreakPath = path.join(TIEBREAK_DIR, `${fixtureId}--run-${4}.json`);
    if (!fs.existsSync(tiebreakPath)) throw new Error(`Missing tiebreak run for ${fixtureId}: ${tiebreakPath} — run 't2a-runner.mjs tiebreak ${fixtureId}' first`);
    const run4 = JSON.parse(fs.readFileSync(tiebreakPath, "utf8"));

    const fixture = COMPETITIVE_FIXTURES.find((f) => f.id === fixtureId);
    if (!fixture) throw new Error(`Fixture ${fixtureId} not found in COMPETITIVE_FIXTURES`);

    const isTerminalFailure = run4.publicationState === "failed" || run4.publicationState === "withheld";
    let run4Direction: "pro" | "con" | "balanced";
    let run4Reasoning = "";
    if (!run4.output || run4.error || isTerminalFailure) {
      run4Direction = "balanced";
      run4Reasoning = "No usable output (error/withheld/failed) — defaulted to balanced, matching scoreT2A's convention.";
    } else {
      const { direction, reasoning } = await classifyRecommendationDirection(run4.output, fixture.prompt, fixture.evaluator_context);
      run4Direction = direction;
      run4Reasoning = reasoning;
    }

    const allDirections = [...original.recommendation_directions, run4Direction];
    const { final, counts } = majority(allDirections);

    const decision = {
      fixture_id: fixtureId,
      domain: fixture.domain,
      original_directions: original.recommendation_directions,
      run4_direction: run4Direction,
      run4_reasoning: run4Reasoning,
      run4_publication_state: run4.publicationState,
      all_four_directions: allDirections,
      vote_counts: counts,
      final_direction: final,
    };
    decisions.push(decision);

    console.log(`${fixtureId}: [${allDirections.join(", ")}] → final=${final} (counts=${JSON.stringify(counts)})`);
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify({ decided_at_iso: new Date().toISOString(), decisions }, null, 2));
  console.log(`\n✓ Written: ${OUT_PATH}`);
}

main().catch((err) => { console.error("Fatal:", err); process.exit(1); });
