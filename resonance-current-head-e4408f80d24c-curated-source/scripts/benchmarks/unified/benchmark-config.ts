import { createHash } from "node:crypto";
import {
  BENCHMARK_ANTHROPIC_JUDGE_MODEL,
  BENCHMARK_JUDGE_MODEL,
  OPENAI_JUDGE_MODEL_PRIORITY,
} from "../competitive/benchmark-config";
import {
  PART1B_CALIBRATION_HASH,
  PART1B_CALIBRATION_VERSION,
} from "../competitive/calibration-part1b";

export { BENCHMARK_JUDGE_MODEL, BENCHMARK_ANTHROPIC_JUDGE_MODEL, OPENAI_JUDGE_MODEL_PRIORITY };
export { PART1B_CALIBRATION_HASH, PART1B_CALIBRATION_VERSION };

export const BENCHMARK_JUDGE_PANEL_VERSION = "approved-dual-panel-v1";
export const BENCHMARK_JUDGE_PANEL_IDENTITY = createHash("sha256")
  .update(JSON.stringify({
    version: BENCHMARK_JUDGE_PANEL_VERSION,
    judgeA: { provider: "openai", model: BENCHMARK_JUDGE_MODEL },
    judgeB: { provider: "anthropic", model: BENCHMARK_ANTHROPIC_JUDGE_MODEL },
    calibrationVersion: PART1B_CALIBRATION_VERSION,
    calibrationHash: PART1B_CALIBRATION_HASH,
  }))
  .digest("hex");

export function isApprovedJudgeIdentity(input: {
  judgeId: "judge_a" | "judge_b";
  provider: string | null;
  model: string | null;
}): boolean {
  if (input.judgeId === "judge_a") {
    return input.provider === "openai" && input.model === BENCHMARK_JUDGE_MODEL;
  }
  return input.provider === "anthropic" && input.model === BENCHMARK_ANTHROPIC_JUDGE_MODEL;
}
