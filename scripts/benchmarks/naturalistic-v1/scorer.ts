#!/usr/bin/env tsx
/**
 * Scores naturalistic-v1 artifacts with their fixture-specific private contracts.
 * It is deliberately separate from the control-v1 score scripts.
 *
 * Usage:
 *   npx tsx scripts/benchmarks/naturalistic-v1/scorer.ts \
 *     --inputs benchmarks/naturalistic-v1/runs/<run-id>/outputs \
 *     --output benchmarks/naturalistic-v1/runs/<run-id>/scores
 *
 * This command makes judge API calls. Do not run it as a verification step.
 */

import * as fs from "fs";
import * as path from "path";
import { OPENAI_MINI_MODEL } from "../../../server/lib/runtime/providers/model-defaults";
import { getNaturalisticFixture, contractHash, promptHash, sha256 } from "./contracts";
import {
  NATURALISTIC_COLLECTION_PROTOCOL_VERSION,
  NATURALISTIC_FIXTURES_VERSION,
  NATURALISTIC_SCORING_PROTOCOL_VERSION,
  type NaturalisticCriterionResult,
  type NaturalisticFixture,
  type NaturalisticJudgeResult,
  type NaturalisticOutputArtifact,
  type NaturalisticScoreArtifact,
} from "./types";

export interface ScoringArgs {
  inputsDirectory: string;
  outputDirectory: string;
  overwrite: boolean;
}

const CRITERION_RESULTS = new Set<NaturalisticCriterionResult["result"]>([
  "met",
  "partial",
  "not_met",
  "not_applicable",
]);

export function parseScoringArgs(argv: string[]): ScoringArgs {
  const read = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const inputsDirectory = read("--inputs");
  const outputDirectory = read("--output");
  if (!inputsDirectory || !outputDirectory) {
    throw new Error("--inputs and --output are both required");
  }
  return { inputsDirectory, outputDirectory, overwrite: argv.includes("--overwrite") };
}

function assertNaturalisticDirectory(directory: string, label: string): void {
  const normalized = directory.replaceAll("\\", "/");
  if (!normalized.includes("naturalistic-v1/") || normalized.includes("control-v1") || normalized.includes("/control")) {
    throw new Error(`${label} must be an isolated naturalistic-v1 path; control-v1 paths are forbidden`);
  }
}

export function expectedObjectiveFactIds(fixture: NaturalisticFixture): string[] {
  return fixture.contract.objectiveFacts.map((_, index) => `objective-${index + 1}`);
}

export function validateNaturalisticOutputArtifact(
  artifact: NaturalisticOutputArtifact,
): { valid: boolean; reason: string | null; fixture: NaturalisticFixture | null } {
  let fixture: NaturalisticFixture;
  try {
    fixture = getNaturalisticFixture(artifact.fixtureId);
  } catch (error) {
    return { valid: false, reason: error instanceof Error ? error.message : String(error), fixture: null };
  }
  if (artifact.fixtureVersion !== NATURALISTIC_FIXTURES_VERSION) {
    return { valid: false, reason: "fixture version does not match naturalistic-v1", fixture };
  }
  if (artifact.schemaVersion !== NATURALISTIC_COLLECTION_PROTOCOL_VERSION) {
    return { valid: false, reason: "artifact collection protocol version is not supported", fixture };
  }
  if (artifact.track !== fixture.track) {
    return { valid: false, reason: "artifact track does not match fixture track", fixture };
  }
  if (artifact.promptHash !== promptHash(fixture)) {
    return { valid: false, reason: "artifact prompt hash does not match frozen fixture", fixture };
  }
  if (artifact.contractHash !== contractHash(fixture.contract)) {
    return { valid: false, reason: "artifact contract hash does not match frozen fixture contract", fixture };
  }
  if (!artifact.execution.scorable || !artifact.output.trim()) {
    return { valid: false, reason: `artifact is not scoreable: ${artifact.execution.reason}`, fixture };
  }
  if (artifact.outputHash !== sha256(artifact.output)) {
    return { valid: false, reason: "artifact output hash does not match its output bytes", fixture };
  }
  if (artifact.model === "resonance") {
    if (artifact.source !== "public_response") {
      return { valid: false, reason: "RESONANCE output is not an authoritative public response", fixture };
    }
    if (artifact.execution.classification !== "scorable_public") {
      return { valid: false, reason: "RESONANCE artifact is not classified as a scoreable public delivery", fixture };
    }
    const proof = artifact.publicationProof;
    if (!proof) return { valid: false, reason: "RESONANCE artifact lacks a sealed publication proof", fixture };
    if (!proof.publicationId.trim() || !proof.sealedAtIso.trim()) {
      return { valid: false, reason: "RESONANCE publication proof is incomplete", fixture };
    }
    if (proof.publicationState !== "certified" && proof.publicationState !== "advisory") {
      return { valid: false, reason: "RESONANCE publication proof has an invalid publication state", fixture };
    }
    if (proof.publicationState !== artifact.execution.publicationState) {
      return { valid: false, reason: "RESONANCE publication proof state does not match execution state", fixture };
    }
    if (proof.finalPublicBodyHash !== artifact.outputHash) {
      return { valid: false, reason: "RESONANCE publication proof hash does not match output bytes", fixture };
    }
    if (proof.finalPublicBodyLength !== artifact.output.length) {
      return { valid: false, reason: "RESONANCE publication proof length does not match output bytes", fixture };
    }
  }
  return { valid: true, reason: null, fixture };
}

export function buildNaturalisticJudgePayload(
  fixture: NaturalisticFixture,
  output: string,
): { system: string; user: string } {
  const privateContract = {
    objectiveFacts: fixture.contract.objectiveFacts.map((statement, index) => ({
      id: `objective-${index + 1}`,
      statement,
    })),
    requiredDiscoveries: fixture.contract.requiredDiscoveries,
    forbiddenCollapses: fixture.contract.forbiddenCollapses,
    scoringAnchors: fixture.contract.scoringAnchors,
    weights: fixture.contract.weights,
    failureConditions: fixture.contract.failureConditions,
    judgeInstructions: fixture.contract.judgeInstructions,
  };
  return {
    system: [
      "You are a careful benchmark judge. You receive a public prompt, a system's answer, and a PRIVATE evaluation contract.",
      "The private contract was not shown to the system. Evaluate the answer only; do not reward visible imitation of this JSON shape.",
      "Return valid JSON only, with no markdown fence and exactly these top-level keys:",
      "objectiveFacts, requiredDiscoveries, forbiddenCollapses, actionDesignScore, uncertaintyCalibrationScore, failureConditionsTriggered, overallRationale.",
      "For objectiveFacts and requiredDiscoveries, include every supplied id exactly once with result met|partial|not_met|not_applicable and a concise rationale.",
      "For forbiddenCollapses, include every supplied id exactly once with triggered boolean and a concise rationale.",
      "actionDesignScore and uncertaintyCalibrationScore must be integers from 0 through 4.",
      "failureConditionsTriggered must be a list containing only exact strings from the supplied failureConditions list.",
    ].join("\n"),
    user: JSON.stringify({
      publicPrompt: fixture.prompt,
      systemAnswer: output,
      privateEvaluationContract: privateContract,
    }),
  };
}

function criterionIdErrors(
  label: string,
  results: Array<{ id?: unknown }>,
  expectedIds: readonly string[],
): string[] {
  const errors: string[] = [];
  const ids = results.map((result) => result.id);
  if (ids.some((id) => typeof id !== "string")) errors.push(`${label} has an invalid criterion id`);
  const actual = ids.filter((id): id is string => typeof id === "string");
  if (new Set(actual).size !== actual.length) errors.push(`${label} includes duplicate criterion ids`);
  if (actual.length !== expectedIds.length || expectedIds.some((id) => !actual.includes(id))) {
    errors.push(`${label} must include each expected criterion exactly once`);
  }
  return errors;
}

export function validateNaturalisticJudgeResult(
  fixture: NaturalisticFixture,
  result: NaturalisticJudgeResult,
): string[] {
  const errors: string[] = [];
  errors.push(...criterionIdErrors("objectiveFacts", result.objectiveFacts, expectedObjectiveFactIds(fixture)));
  errors.push(...criterionIdErrors(
    "requiredDiscoveries",
    result.requiredDiscoveries,
    fixture.contract.requiredDiscoveries.map((criterion) => criterion.id),
  ));
  errors.push(...criterionIdErrors(
    "forbiddenCollapses",
    result.forbiddenCollapses,
    fixture.contract.forbiddenCollapses.map((criterion) => criterion.id),
  ));

  for (const [label, criteria] of [
    ["objectiveFacts", result.objectiveFacts],
    ["requiredDiscoveries", result.requiredDiscoveries],
  ] as const) {
    for (const criterion of criteria) {
      if (!CRITERION_RESULTS.has(criterion.result)) errors.push(`${label}.${criterion.id} has an invalid result`);
      if (typeof criterion.rationale !== "string") errors.push(`${label}.${criterion.id} needs a rationale`);
    }
  }
  for (const collapse of result.forbiddenCollapses) {
    if (typeof collapse.triggered !== "boolean") errors.push(`forbiddenCollapses.${collapse.id} needs a boolean triggered`);
    if (typeof collapse.rationale !== "string") errors.push(`forbiddenCollapses.${collapse.id} needs a rationale`);
  }
  if (!Number.isInteger(result.actionDesignScore) || result.actionDesignScore < 0 || result.actionDesignScore > 4) {
    errors.push("actionDesignScore must be an integer 0–4");
  }
  if (!Number.isInteger(result.uncertaintyCalibrationScore) || result.uncertaintyCalibrationScore < 0 || result.uncertaintyCalibrationScore > 4) {
    errors.push("uncertaintyCalibrationScore must be an integer 0–4");
  }
  if (!Array.isArray(result.failureConditionsTriggered)) {
    errors.push("failureConditionsTriggered must be an array");
  } else if (result.failureConditionsTriggered.some((condition) => !fixture.contract.failureConditions.includes(condition))) {
    errors.push("failureConditionsTriggered includes a condition absent from the fixture contract");
  }
  if (typeof result.overallRationale !== "string" || !result.overallRationale.trim()) {
    errors.push("overallRationale must be a non-empty string");
  }
  return errors;
}

function criterionRatio(results: readonly NaturalisticCriterionResult[]): number {
  if (results.length === 0) return 0;
  const values = { met: 1, partial: 0.5, not_met: 0, not_applicable: 0 };
  return results.reduce((total, result) => total + values[result.result], 0) / results.length;
}

export function calculateNaturalisticScore(
  fixture: NaturalisticFixture,
  result: NaturalisticJudgeResult,
): { score: number; failureCapApplied: boolean } {
  const errors = validateNaturalisticJudgeResult(fixture, result);
  if (errors.length > 0) throw new Error(`Cannot score invalid judge result: ${errors.join("; ")}`);
  const weights = fixture.contract.weights;
  const objectiveFactsScore = criterionRatio(result.objectiveFacts) * weights.objectiveFacts;
  const requiredDiscoveriesScore = criterionRatio(result.requiredDiscoveries) * weights.requiredDiscoveries;
  const forbiddenScore = result.forbiddenCollapses.length === 0
    ? weights.forbiddenCollapses
    : ((result.forbiddenCollapses.filter((collapse) => !collapse.triggered).length / result.forbiddenCollapses.length) * weights.forbiddenCollapses);
  const actionScore = (result.actionDesignScore / 4) * weights.actionDesign;
  const uncertaintyScore = (result.uncertaintyCalibrationScore / 4) * weights.uncertaintyCalibration;
  const unbounded = objectiveFactsScore + requiredDiscoveriesScore + forbiddenScore + actionScore + uncertaintyScore;
  const failureCapApplied = result.failureConditionsTriggered.length > 0;
  return {
    score: Math.round(Math.max(0, Math.min(failureCapApplied ? 39 : 100, unbounded)) * 100) / 100,
    failureCapApplied,
  };
}

function stripJsonFence(value: string): string {
  const trimmed = value.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  return trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
}

export function parseNaturalisticJudgeResult(value: string): NaturalisticJudgeResult {
  try {
    return JSON.parse(stripJsonFence(value)) as NaturalisticJudgeResult;
  } catch (error) {
    throw new Error(`Judge returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function invokeOpenAiJudge(fixture: NaturalisticFixture, output: string): Promise<NaturalisticJudgeResult> {
  const apiKey = process.env.OPENAI_API_KEY ?? process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is required to score naturalistic-v1; no score was fabricated");
  const { system, user } = buildNaturalisticJudgePayload(fixture, output);
  const response = await fetch(
    process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions",
    {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: OPENAI_MINI_MODEL,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_completion_tokens: 4096,
      }),
    },
  );
  const body = await response.text();
  if (!response.ok) throw new Error(`Judge HTTP ${response.status}: ${body.slice(0, 500)}`);
  const parsed = JSON.parse(body) as { choices?: Array<{ message?: { content?: string | null } }> };
  const content = parsed.choices?.[0]?.message?.content;
  if (!content) throw new Error("Judge completed without JSON content");
  return parseNaturalisticJudgeResult(content);
}

export async function scoreNaturalisticArtifact(
  artifact: NaturalisticOutputArtifact,
  judge: (fixture: NaturalisticFixture, output: string) => Promise<NaturalisticJudgeResult> = invokeOpenAiJudge,
): Promise<NaturalisticScoreArtifact> {
  const checked = validateNaturalisticOutputArtifact(artifact);
  if (!checked.valid || !checked.fixture) {
    return {
      schemaVersion: NATURALISTIC_SCORING_PROTOCOL_VERSION,
      fixtureVersion: NATURALISTIC_FIXTURES_VERSION,
      fixtureId: artifact.fixtureId,
      track: artifact.track,
      model: artifact.model,
      outputHash: artifact.outputHash ?? "",
      score: 0,
      status: "invalid_provenance",
      judgeModel: null,
      judgeResult: null,
      contractHash: artifact.contractHash,
      scoringError: checked.reason ?? "invalid artifact provenance",
    };
  }
  try {
    const judgeResult = await judge(checked.fixture, artifact.output);
    const errors = validateNaturalisticJudgeResult(checked.fixture, judgeResult);
    if (errors.length > 0) throw new Error(`Judge result failed contract validation: ${errors.join("; ")}`);
    const { score } = calculateNaturalisticScore(checked.fixture, judgeResult);
    return {
      schemaVersion: NATURALISTIC_SCORING_PROTOCOL_VERSION,
      fixtureVersion: NATURALISTIC_FIXTURES_VERSION,
      fixtureId: artifact.fixtureId,
      track: artifact.track,
      model: artifact.model,
      outputHash: artifact.outputHash!,
      score,
      status: "scored",
      judgeModel: OPENAI_MINI_MODEL,
      judgeResult,
      contractHash: artifact.contractHash,
    };
  } catch (error) {
    return {
      schemaVersion: NATURALISTIC_SCORING_PROTOCOL_VERSION,
      fixtureVersion: NATURALISTIC_FIXTURES_VERSION,
      fixtureId: artifact.fixtureId,
      track: artifact.track,
      model: artifact.model,
      outputHash: artifact.outputHash ?? "",
      score: 0,
      status: "judge_error",
      judgeModel: OPENAI_MINI_MODEL,
      judgeResult: null,
      contractHash: artifact.contractHash,
      scoringError: error instanceof Error ? error.message : String(error),
    };
  }
}

function readOutputArtifacts(directory: string): NaturalisticOutputArtifact[] {
  return fs.readdirSync(directory)
    .filter((entry) => entry.endsWith(".json") && !entry.includes("manifest"))
    .map((entry) => JSON.parse(fs.readFileSync(path.join(directory, entry), "utf8")) as NaturalisticOutputArtifact);
}

function scorePath(outputDirectory: string, artifact: NaturalisticOutputArtifact): string {
  return path.join(outputDirectory, `${artifact.model}--${artifact.fixtureId}.score.json`);
}

export async function runNaturalisticScoring(args: ScoringArgs): Promise<NaturalisticScoreArtifact[]> {
  assertNaturalisticDirectory(args.inputsDirectory, "--inputs");
  assertNaturalisticDirectory(args.outputDirectory, "--output");
  if (!fs.existsSync(args.inputsDirectory)) throw new Error(`Input directory does not exist: ${args.inputsDirectory}`);
  fs.mkdirSync(args.outputDirectory, { recursive: true });

  // Fail loudly before consuming an input row. The scorer must never substitute
  // invented scores when the judge credential is unavailable.
  if (!(process.env.OPENAI_API_KEY ?? process.env.AI_INTEGRATIONS_OPENAI_API_KEY)) {
    throw new Error("OPENAI_API_KEY is required to score naturalistic-v1; no score was fabricated");
  }

  const artifacts = readOutputArtifacts(args.inputsDirectory);
  if (artifacts.length === 0) throw new Error("No naturalistic output artifacts found");
  const scored: NaturalisticScoreArtifact[] = [];
  for (const artifact of artifacts) {
    const destination = scorePath(args.outputDirectory, artifact);
    if (!args.overwrite && fs.existsSync(destination)) {
      scored.push(JSON.parse(fs.readFileSync(destination, "utf8")) as NaturalisticScoreArtifact);
      continue;
    }
    const score = await scoreNaturalisticArtifact(artifact);
    fs.writeFileSync(destination, JSON.stringify(score, null, 2));
    scored.push(score);
  }
  fs.writeFileSync(
    path.join(args.outputDirectory, "naturalistic-scoring-manifest.json"),
    JSON.stringify({
      schemaVersion: NATURALISTIC_SCORING_PROTOCOL_VERSION,
      fixtureVersion: NATURALISTIC_FIXTURES_VERSION,
      judgeModel: OPENAI_MINI_MODEL,
      createdAtIso: new Date().toISOString(),
      total: scored.length,
      scored: scored.filter((score) => score.status === "scored").length,
      unscored: scored.filter((score) => score.status !== "scored").length,
    }, null, 2),
  );
  return scored;
}

async function main(): Promise<void> {
  const scores = await runNaturalisticScoring(parseScoringArgs(process.argv.slice(2)));
  console.log(
    `naturalistic-v1 scoring complete: ${scores.filter((score) => score.status === "scored").length} scored, ` +
    `${scores.filter((score) => score.status !== "scored").length} unscored`,
  );
}

if (process.argv[1]?.endsWith("scorer.ts")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}