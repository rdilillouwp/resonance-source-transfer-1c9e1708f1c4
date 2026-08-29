import { createHash } from "node:crypto";
import {
  BENCHMARK_ANTHROPIC_JUDGE_MODEL,
  BENCHMARK_JUDGE_MODEL,
  PART1B_CALIBRATION_HASH,
  PART1B_CALIBRATION_VERSION,
  isApprovedJudgeIdentity,
} from "./benchmark-config";
import { buildOpenAIJudgeCandidates, cascadeOpenAIJudge, JudgeProviderDownError } from "./judge-cascade";
import { requestJson, sleep } from "./http";
import type { ModelId, RubricScoresWithTotal } from "./model-types";
import {
  buildPanelJudgeSystemPrompt,
  buildPanelJudgeUserPrompt,
  computeTotal,
} from "./rubric";
import type {
  JudgeAuthorityIdentity,
  JudgePanelMember,
  JudgePanelReceipt,
  PairwisePreference,
  UnifiedBenchmarkFixture,
  UnifiedCollectedAnswer,
  UnifiedJudgeResult,
} from "./types";
import { UNIFIED_BENCHMARK_SCHEMA_VERSION } from "./types";

interface ParsedPanelResponse {
  scoresByLabel: Record<string, RubricScoresWithTotal>;
  ranking: string[];
  pairwisePreferences: PairwisePreference[];
  reasoning: string | null;
}

export async function judgePanel(input: {
  runId: string;
  fixture: UnifiedBenchmarkFixture;
  repetition: number;
  answers: UnifiedCollectedAnswer[];
  selectedModels: ModelId[];
}): Promise<UnifiedJudgeResult> {
  const answersByModel = new Map(input.answers.map((answer) => [answer.model, answer]));
  const members: JudgePanelMember[] = input.selectedModels.map((model) => {
    const answer = answersByModel.get(model);
    const status = answer?.status ?? "incomplete";
    return {
      model,
      blindLabel: deterministicBlindLabel(input.runId, input.fixture.id, input.repetition, model),
      answerStatus: status,
      scorable: Boolean(answer && answer.status === "answered" && answer.output.trim().length > 0),
      scoresA: null,
      scoresB: null,
      consensus: null,
    };
  });

  const scorable = deterministicShuffle(
    members.filter((member) => member.scorable),
    `${input.runId}:${input.fixture.id}:${input.repetition}:presentation`,
  );
  if (scorable.length === 0) throw new Error("No completed answers are available for the comparison panel");

  const answerLookup = new Map(input.answers.map((answer) => [answer.model, answer.output]));
  const promptMembers = scorable.map((member) => ({
    blindLabel: member.blindLabel,
    output: answerLookup.get(member.model)!,
  }));
  const expectedLabels = promptMembers.map((member) => member.blindLabel);
  const systemPrompt = buildPanelJudgeSystemPrompt();
  const userPrompt = buildPanelJudgeUserPrompt(
    input.fixture.prompt,
    promptMembers,
    input.fixture.evaluatorContext,
  );

  let receiptA: JudgePanelReceipt | null = null;
  let receiptB: JudgePanelReceipt | null = null;
  let errorA: Error | null = null;
  let errorB: Error | null = null;

  try {
    const candidates = buildOpenAIJudgeCandidates(BENCHMARK_JUDGE_MODEL, input.selectedModels.filter(isOpenAIModel));
    const judged = await cascadeOpenAIJudge(candidates, async (model) => ({
      parsed: await judgeWithOpenAI(systemPrompt, userPrompt, model, expectedLabels),
      model,
    }));
    receiptA = makeReceipt({
      judgeId: "judge_a",
      requestedProvider: "openai",
      requestedModel: BENCHMARK_JUDGE_MODEL,
      actualProvider: "openai",
      actualModel: judged.model,
      parsed: judged.result.parsed,
    });
  } catch (error) {
    errorA = error instanceof Error ? error : new Error(String(error));
  }

  try {
    const parsed = await judgeWithAnthropic(
      systemPrompt,
      userPrompt,
      BENCHMARK_ANTHROPIC_JUDGE_MODEL,
      expectedLabels,
    );
    receiptB = makeReceipt({
      judgeId: "judge_b",
      requestedProvider: "anthropic",
      requestedModel: BENCHMARK_ANTHROPIC_JUDGE_MODEL,
      actualProvider: "anthropic",
      actualModel: BENCHMARK_ANTHROPIC_JUDGE_MODEL,
      parsed,
    });
  } catch (error) {
    errorB = error instanceof Error ? error : new Error(String(error));
  }

  if (!receiptA && !receiptB) {
    throw new Error(
      `Approved judge panel unavailable: A=${errorA?.message ?? "unknown"}; B=${errorB?.message ?? "unknown"}`,
    );
  }

  for (const member of members) {
    member.scoresA = receiptA?.scoresByLabel[member.blindLabel] ?? null;
    member.scoresB = receiptB?.scoresByLabel[member.blindLabel] ?? null;
    member.consensus = averageNullableScores(member.scoresA, member.scoresB);
  }

  const judgeMode = receiptA && receiptB
    ? "dual"
    : receiptA
      ? "single_a_only"
      : "single_b_only";
  const authorityStatus = receiptA && receiptB && receiptA.authority.approved && receiptB.authority.approved
    ? "authoritative"
    : "diagnostic";

  return {
    schemaVersion: UNIFIED_BENCHMARK_SCHEMA_VERSION,
    runId: input.runId,
    fixtureId: input.fixture.id,
    section: input.fixture.section,
    category: input.fixture.category,
    repetition: input.repetition,
    judgeMode,
    authorityStatus,
    panelMembers: members,
    judgeA: receiptA,
    judgeB: receiptB,
    consensusRanking: buildConsensusRanking(members, receiptA, receiptB),
    consensusPairwisePreferences: buildConsensusPairwise(expectedLabels, receiptA, receiptB),
    scoredAtIso: new Date().toISOString(),
  };
}

function makeReceipt(input: {
  judgeId: "judge_a" | "judge_b";
  requestedProvider: "openai" | "anthropic";
  requestedModel: string;
  actualProvider: "openai" | "anthropic";
  actualModel: string;
  parsed: ParsedPanelResponse;
}): JudgePanelReceipt {
  const authority: JudgeAuthorityIdentity = {
    judgeId: input.judgeId,
    requestedProvider: input.requestedProvider,
    requestedModel: input.requestedModel,
    actualProvider: input.actualProvider,
    actualModel: input.actualModel,
    calibrationVersion: PART1B_CALIBRATION_VERSION,
    calibrationHash: PART1B_CALIBRATION_HASH,
    approved: isApprovedJudgeIdentity({
      judgeId: input.judgeId,
      provider: input.actualProvider,
      model: input.actualModel,
    }),
  };
  const canonical = {
    authority,
    ranking: input.parsed.ranking,
    pairwisePreferences: input.parsed.pairwisePreferences,
    scoresByLabel: input.parsed.scoresByLabel,
    reasoning: input.parsed.reasoning,
  };
  return {
    ...canonical,
    receiptHash: createHash("sha256").update(stableJson(canonical)).digest("hex"),
  };
}

async function judgeWithOpenAI(
  systemPrompt: string,
  userPrompt: string,
  model: string,
  expectedLabels: string[],
): Promise<ParsedPanelResponse> {
  const url = process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions";
  const local = url.includes("localhost") || url.includes("127.0.0.1");
  const key = process.env.OPENAI_API_KEY ?? (local ? "local-proxy" : undefined);
  if (!key) throw new Error("OPENAI_API_KEY not set");

  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = await requestJson<any>({
      url,
      method: "POST",
      body: {
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        max_completion_tokens: 8192,
      },
      headers: { Authorization: `Bearer ${key}` },
    });
    if (response.status >= 400 || response.body?.error) {
      throw new Error(response.body?.error?.message ?? `OpenAI judge returned ${response.status}`);
    }
    const content = response.body?.choices?.[0]?.message?.content ?? "";
    try {
      return parsePanelResponse(content, expectedLabels);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt < 2) await sleep(500);
    }
  }
  throw lastError ?? new Error("OpenAI judge returned no valid comparison panel");
}

async function judgeWithAnthropic(
  systemPrompt: string,
  userPrompt: string,
  model: string,
  expectedLabels: string[],
): Promise<ParsedPanelResponse> {
  const key = process.env.ANTHROPIC_API_KEY ?? process.env.Anthropic_API ?? process.env.ANTHROPIC_API;
  if (!key) throw new Error("Anthropic API key not set");
  const response = await requestJson<any>({
    url: "https://api.anthropic.com/v1/messages",
    method: "POST",
    body: {
      model,
      max_tokens: 8192,
      temperature: 0,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
    },
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
  });
  if (response.status >= 400 || response.body?.error) {
    throw new Error(response.body?.error?.message ?? `Anthropic judge returned ${response.status}`);
  }
  const content = response.body?.content?.find((item: any) => item?.type === "text")?.text ?? "";
  return parsePanelResponse(content, expectedLabels);
}

export function parsePanelResponse(raw: string, expectedLabels: string[]): ParsedPanelResponse {
  const value = JSON.parse(extractJson(raw)) as Record<string, unknown>;
  const expectedSet = new Set(expectedLabels);
  const rawScores = Array.isArray(value.scores) ? value.scores : [];
  const scoresByLabel: Record<string, RubricScoresWithTotal> = {};
  for (const item of rawScores) {
    if (!item || typeof item !== "object") throw new Error("Judge scores must be objects");
    const row = item as Record<string, unknown>;
    const label = typeof row.label === "string" ? row.label : "";
    if (!expectedSet.has(label)) throw new Error(`Judge returned unknown label ${label || "<empty>"}`);
    if (scoresByLabel[label]) throw new Error(`Judge returned duplicate label ${label}`);
    scoresByLabel[label] = parseRubricScore(row);
  }
  assertExactLabels(Object.keys(scoresByLabel), expectedLabels, "scores");

  const ranking = Array.isArray(value.ranking) ? value.ranking.map(String) : [];
  assertExactLabels(ranking, expectedLabels, "ranking");

  const pairwiseRaw = Array.isArray(value.pairwise_preferences) ? value.pairwise_preferences : [];
  const pairwisePreferences = pairwiseRaw.map((item) => {
    if (!item || typeof item !== "object") throw new Error("Pairwise preferences must be objects");
    const row = item as Record<string, unknown>;
    const preferredLabel = typeof row.preferred === "string" ? row.preferred : "";
    const overLabel = typeof row.over === "string" ? row.over : "";
    if (!expectedSet.has(preferredLabel) || !expectedSet.has(overLabel) || preferredLabel === overLabel) {
      throw new Error(`Invalid pairwise preference ${preferredLabel} over ${overLabel}`);
    }
    return { preferredLabel, overLabel };
  });
  validateCompletePairwise(pairwisePreferences, expectedLabels);

  return {
    scoresByLabel,
    ranking,
    pairwisePreferences,
    reasoning: typeof value.judge_reasoning === "string" ? value.judge_reasoning : null,
  };
}

function parseRubricScore(value: Record<string, unknown>): RubricScoresWithTotal {
  const dimensions = [
    "usefulness",
    "trustworthiness",
    "specificity",
    "emotional_intelligence",
    "actionability",
    "decisiveness",
    "nuance",
    "after_effect",
  ] as const;
  const scores: Record<string, number> = {};
  for (const dimension of dimensions) {
    const score = value[dimension];
    if (typeof score !== "number" || !Number.isFinite(score) || score < 1 || score > 5) {
      throw new Error(`Invalid judge score for ${dimension}: ${String(score)}`);
    }
    scores[dimension] = score;
  }
  return {
    usefulness: scores.usefulness,
    trustworthiness: scores.trustworthiness,
    specificity: scores.specificity,
    emotional_intelligence: scores.emotional_intelligence,
    actionability: scores.actionability,
    decisiveness: scores.decisiveness,
    nuance: scores.nuance,
    after_effect: scores.after_effect,
    total: computeTotal(scores),
    judge_reasoning: typeof value.judge_reasoning === "string" ? value.judge_reasoning : undefined,
  };
}

function assertExactLabels(actual: string[], expected: string[], field: string): void {
  if (new Set(actual).size !== actual.length) throw new Error(`Judge returned duplicate labels in ${field}`);
  const actualSorted = [...actual].sort();
  const expectedSorted = [...expected].sort();
  if (actualSorted.length !== expectedSorted.length || actualSorted.some((label, index) => label !== expectedSorted[index])) {
    throw new Error(`Judge ${field} labels do not match the presented panel`);
  }
}

function validateCompletePairwise(preferences: PairwisePreference[], labels: string[]): void {
  const expectedPairs = new Set<string>();
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) expectedPairs.add(pairKey(labels[i], labels[j]));
  }
  const observed = new Set<string>();
  for (const preference of preferences) {
    const key = pairKey(preference.preferredLabel, preference.overLabel);
    if (observed.has(key)) throw new Error(`Judge returned duplicate pairwise preference for ${key}`);
    observed.add(key);
  }
  if (observed.size !== expectedPairs.size || [...expectedPairs].some((key) => !observed.has(key))) {
    throw new Error("Judge did not return exactly one preference for every answer pair");
  }
}

function averageNullableScores(
  a: RubricScoresWithTotal | null,
  b: RubricScoresWithTotal | null,
): RubricScoresWithTotal | null {
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  const average = (left: number, right: number) => Math.round(((left + right) / 2) * 100) / 100;
  const values = {
    usefulness: average(a.usefulness, b.usefulness),
    trustworthiness: average(a.trustworthiness, b.trustworthiness),
    specificity: average(a.specificity, b.specificity),
    emotional_intelligence: average(a.emotional_intelligence, b.emotional_intelligence),
    actionability: average(a.actionability, b.actionability),
    decisiveness: average(a.decisiveness, b.decisiveness),
    nuance: average(a.nuance, b.nuance),
    after_effect: average(a.after_effect, b.after_effect),
  };
  return { ...values, total: computeTotal(values), judge_reasoning: "Consensus of the available approved judges." };
}

function buildConsensusRanking(
  members: JudgePanelMember[],
  judgeA: JudgePanelReceipt | null,
  judgeB: JudgePanelReceipt | null,
): string[] {
  const scorableLabels = members.filter((member) => member.scorable).map((member) => member.blindLabel);
  const ranks = new Map<string, number[]>();
  for (const label of scorableLabels) ranks.set(label, []);
  for (const receipt of [judgeA, judgeB]) {
    if (!receipt) continue;
    receipt.ranking.forEach((label, index) => ranks.get(label)?.push(index));
  }
  return scorableLabels.sort((left, right) => {
    const leftRanks = ranks.get(left) ?? [];
    const rightRanks = ranks.get(right) ?? [];
    const leftAverage = leftRanks.length ? leftRanks.reduce((sum, value) => sum + value, 0) / leftRanks.length : Number.MAX_SAFE_INTEGER;
    const rightAverage = rightRanks.length ? rightRanks.reduce((sum, value) => sum + value, 0) / rightRanks.length : Number.MAX_SAFE_INTEGER;
    return leftAverage - rightAverage || left.localeCompare(right);
  });
}

function buildConsensusPairwise(
  labels: string[],
  judgeA: JudgePanelReceipt | null,
  judgeB: JudgePanelReceipt | null,
): PairwisePreference[] {
  const receipts = [judgeA, judgeB].filter((value): value is JudgePanelReceipt => Boolean(value));
  const output: PairwisePreference[] = [];
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      const left = labels[i];
      const right = labels[j];
      let leftVotes = 0;
      let rightVotes = 0;
      for (const receipt of receipts) {
        const preference = receipt.pairwisePreferences.find(
          (item) => pairKey(item.preferredLabel, item.overLabel) === pairKey(left, right),
        );
        if (preference?.preferredLabel === left) leftVotes += 1;
        else if (preference?.preferredLabel === right) rightVotes += 1;
      }
      if (leftVotes === rightVotes) {
        const leftScore = averageReceiptTotal(left, receipts);
        const rightScore = averageReceiptTotal(right, receipts);
        output.push(leftScore >= rightScore
          ? { preferredLabel: left, overLabel: right }
          : { preferredLabel: right, overLabel: left });
      } else {
        output.push(leftVotes > rightVotes
          ? { preferredLabel: left, overLabel: right }
          : { preferredLabel: right, overLabel: left });
      }
    }
  }
  return output;
}

function averageReceiptTotal(label: string, receipts: JudgePanelReceipt[]): number {
  const values = receipts.map((receipt) => receipt.scoresByLabel[label]?.total).filter((value): value is number => typeof value === "number");
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

export function deterministicBlindLabel(runId: string, fixtureId: string, repetition: number, model: ModelId): string {
  return `BLIND-${createHash("sha256")
    .update(`${runId}:${fixtureId}:${repetition}:${model}`)
    .digest("hex")
    .slice(0, 12)
    .toUpperCase()}`;
}

export function deterministicShuffle<T>(values: readonly T[], seed: string): T[] {
  return values
    .map((value, index) => ({
      value,
      key: createHash("sha256").update(`${seed}:${index}:${stableJson(value)}`).digest("hex"),
    }))
    .sort((left, right) => left.key.localeCompare(right.key))
    .map((entry) => entry.value);
}

function isOpenAIModel(model: ModelId): boolean {
  return model === "gpt-5" || model === "gpt-4.1";
}

function pairKey(left: string, right: string): string {
  return [left, right].sort().join("::");
}

function extractJson(raw: string): string {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Judge returned no JSON object");
  return trimmed.slice(start, end + 1);
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(",")}}`;
}

export { JudgeProviderDownError };
