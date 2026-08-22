#!/usr/bin/env tsx
/**
 * Collects the separately-versioned naturalistic-v1 benchmark.
 *
 * This command is intentionally independent from control-v1. It never reads
 * control fixtures, control manifests, or control output directories.
 *
 * Usage:
 *   npx tsx scripts/benchmarks/naturalistic-v1/collect-naturalistic-v1.ts \
 *     --output benchmarks/naturalistic-v1/runs/<run-id>/outputs \
 *     --invite-codes BENCH-NAT1,BENCH-NAT2,BENCH-NAT3,BENCH-NAT4,BENCH-NAT5
 *
 * A live benchmark run is user-controlled. Do not invoke this as verification.
 */

import * as fs from "fs";
import * as path from "path";
import {
  authenticate,
  bootstrapCsrf,
  httpGetWithCookie,
  httpPostWithHeaders,
} from "../competitive/control-http-helpers";
import {
  NATURALISTIC_COLLECTION_PROTOCOL_VERSION,
  NATURALISTIC_FIXTURES_VERSION,
  NATURALISTIC_INVITE_CODES,
  type NaturalisticCollectionManifest,
  type NaturalisticFixture,
  type NaturalisticModelId,
  type NaturalisticOutputArtifact,
  type NaturalisticTrack,
} from "./types";
import { NATURALISTIC_FIXTURES } from "./fixtures";
import {
  assertValidNaturalisticFixtures,
  buildResonanceRunPayload,
  contractHash,
  getNaturalisticFixture,
  inviteCodeForFixture,
  promptHash,
  sha256,
} from "./contracts";
import {
  assertNaturalisticInviteCode,
  buildNaturalisticArtifact,
  hasCanonicalPublicDeliveryPayload,
  isTerminalSessionStatus,
  resolveNaturalisticPublicDelivery,
} from "./collection";
import {
  ANTHROPIC_DEFAULT_MODEL,
  GEMINI_DEFAULT_MODEL,
  OPENAI_DEFAULT_MODEL,
} from "../../../server/lib/runtime/providers/model-defaults";
import { validateNaturalisticOutputArtifact } from "./scorer";

const ALL_MODELS: readonly NaturalisticModelId[] = [
  "resonance",
  "openai",
  "anthropic",
  "gemini",
];

const MAX_PUBLICATION_POLLS = 5;
const POLL_INTERVAL_MS = 2_000;
const SESSION_TIMEOUT_MS = 45 * 60 * 1_000;

export interface CollectionArgs {
  outputDirectory: string;
  baseUrl: string;
  models: NaturalisticModelId[];
  fixtureIds: string[];
  inviteCodes: string[];
  overwrite: boolean;
}

export function parseCollectionArgs(argv: string[]): CollectionArgs {
  const read = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const outputDirectory = read("--output");
  if (!outputDirectory) {
    throw new Error(
      "--output is required and must be a new naturalistic run directory, for example benchmarks/naturalistic-v1/runs/<run-id>/outputs",
    );
  }
  const parseList = (value: string | undefined): string[] =>
    (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  const models = parseList(read("--models"));
  const selectedModels = (models.length === 0 ? [...ALL_MODELS] : models) as NaturalisticModelId[];
  const invalidModels = selectedModels.filter((model) => !ALL_MODELS.includes(model));
  if (invalidModels.length > 0) throw new Error(`Unknown naturalistic model(s): ${invalidModels.join(", ")}`);
  if (new Set(selectedModels).size !== selectedModels.length) {
    throw new Error("Model selection must not contain duplicate IDs");
  }
  return {
    outputDirectory,
    baseUrl: read("--base-url") ?? "http://localhost:5000",
    models: selectedModels,
    fixtureIds: parseList(read("--fixture")),
    inviteCodes: parseList(read("--invite-codes")),
    overwrite: argv.includes("--overwrite"),
  };
}

export function selectNaturalisticFixtures(fixtureIds: readonly string[]): NaturalisticFixture[] {
  if (fixtureIds.length === 0) return [...NATURALISTIC_FIXTURES];
  const selected = fixtureIds.map(getNaturalisticFixture);
  const unique = new Set(selected.map((fixture) => fixture.id));
  if (unique.size !== selected.length) throw new Error("Fixture selection must not contain duplicate IDs");
  return selected;
}

export function validateNaturalisticInvitePool(
  fixtures: readonly NaturalisticFixture[],
  inviteCodes: readonly string[],
): Record<NaturalisticTrack, string> {
  const expectedByTrack = NATURALISTIC_INVITE_CODES;
  const permitted = new Set(Object.values(expectedByTrack));
  const unexpected = inviteCodes.filter((code) => !permitted.has(code));
  if (unexpected.length > 0) {
    throw new Error(`Naturalistic collection only accepts BENCH-NAT1 through BENCH-NAT5; unexpected: ${unexpected.join(", ")}`);
  }
  const requiredTracks = new Set(fixtures.map((fixture) => fixture.track));
  for (const track of requiredTracks) {
    const expected = expectedByTrack[track];
    if (!inviteCodes.includes(expected)) {
      throw new Error(`Selected ${track} fixtures require ${expected} in --invite-codes`);
    }
  }
  return { ...expectedByTrack };
}

function ensureNaturalisticOutputDirectory(directory: string): void {
  const normalized = directory.replaceAll("\\", "/");
  if (!normalized.includes("naturalistic-v1/")) {
    throw new Error("--output must live under a naturalistic-v1 run directory; control output directories are forbidden");
  }
  if (normalized.includes("/control") || normalized.includes("control-v1")) {
    throw new Error("control-v1 output paths are forbidden for naturalistic collection");
  }
  fs.mkdirSync(directory, { recursive: true });
}

function parseJson(responseBody: string, context: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(responseBody) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("JSON was not an object");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    throw new Error(`${context} returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function getSessionId(body: Record<string, unknown>): number | null {
  if (typeof body.sessionId === "number") return body.sessionId;
  const session = body.session;
  if (session && typeof session === "object" && typeof (session as Record<string, unknown>).id === "number") {
    return (session as Record<string, unknown>).id as number;
  }
  return typeof body.id === "number" ? body.id : null;
}

function getPublication(body: Record<string, unknown>): { content?: string | null } | null {
  const publication = body.publication;
  if (!publication || typeof publication !== "object" || Array.isArray(publication)) return null;
  const content = (publication as Record<string, unknown>).content;
  return { content: typeof content === "string" ? content : null };
}

function getPublicationId(body: Record<string, unknown>): string | null {
  const publication = body.publication;
  if (!publication || typeof publication !== "object" || Array.isArray(publication)) return null;
  const publicationId = (publication as Record<string, unknown>).publicationId;
  return typeof publicationId === "string" && publicationId.trim()
    ? publicationId
    : typeof publicationId === "number" && Number.isFinite(publicationId)
      ? String(publicationId)
      : null;
}

function getNonEmptyString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value : null;
}

async function fetchSealedPublicationProof(
  baseUrl: string,
  cookieHeader: string,
  sessionId: number,
  output: string,
): Promise<NonNullable<NaturalisticOutputArtifact["publicationProof"]>> {
  const response = await httpGetWithCookie(
    `${baseUrl}/api/sessions/${sessionId}/output-provenance`,
    cookieHeader,
  );
  if (response.statusCode < 200 || response.statusCode >= 300) {
    throw new Error(`output-provenance failed with HTTP ${response.statusCode}`);
  }
  const body = parseJson(response.body, "output-provenance");
  if (body.sessionId !== sessionId) throw new Error("output-provenance session id does not match collection session");
  const publicationId = getNonEmptyString(body, "publication_id");
  const ledger = body.output_finalization_ledger;
  if (!publicationId || !ledger || typeof ledger !== "object" || Array.isArray(ledger)) {
    throw new Error("output-provenance lacks a publication id or finalization ledger");
  }
  const finalizationLedger = ledger as Record<string, unknown>;
  const ledgerPublicationId = getNonEmptyString(finalizationLedger, "publication_id");
  const finalPublicBodyHash = getNonEmptyString(finalizationLedger, "final_public_body_sha256");
  const sealedAtIso = getNonEmptyString(finalizationLedger, "publication_ledger_sealed_at");
  const publicationState = getNonEmptyString(finalizationLedger, "publication_state");
  const finalPublicBodyLength = finalizationLedger.final_public_body_len;
  if (
    ledgerPublicationId !== publicationId ||
    !finalPublicBodyHash ||
    !sealedAtIso ||
    (publicationState !== "certified" && publicationState !== "advisory") ||
    !Number.isInteger(finalPublicBodyLength) ||
    (finalPublicBodyLength as number) < 0
  ) {
    throw new Error("output-provenance finalization ledger is incomplete or incoherent");
  }
  if (finalPublicBodyHash !== sha256(output) || finalPublicBodyLength !== output.length) {
    throw new Error("output-provenance ledger does not match the canonical public output bytes");
  }
  return {
    publicationId,
    publicationState,
    finalPublicBodyHash,
    finalPublicBodyLength,
    sealedAtIso,
  };
}

async function sleep(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function collectResonance(
  fixture: NaturalisticFixture,
  inviteCode: string,
  baseUrl: string,
): Promise<NaturalisticOutputArtifact> {
  const startedAt = Date.now();
  try {
    assertNaturalisticInviteCode(fixture, inviteCode);
    const csrf = await bootstrapCsrf(baseUrl);
    const auth = await authenticate(baseUrl, inviteCode, csrf, httpPostWithHeaders, process.env.VALIDATION_BYPASS_TOKEN);
    const runResponse = await httpPostWithHeaders(
      `${baseUrl}/api/public/run`,
      buildResonanceRunPayload(fixture),
      auth.cookieHeader,
      auth.csrfToken,
      30_000,
      process.env.VALIDATION_BYPASS_TOKEN,
    );
    if (runResponse.statusCode < 200 || runResponse.statusCode >= 300) {
      throw new Error(`run creation failed with HTTP ${runResponse.statusCode}`);
    }
    const sessionId = getSessionId(parseJson(runResponse.body, "run creation"));
    if (sessionId === null) throw new Error("run creation did not return a session id");

    const autoRun = await httpPostWithHeaders(
      `${baseUrl}/api/public/sessions/${sessionId}/auto-run`,
      {},
      auth.cookieHeader,
      auth.csrfToken,
      30_000,
      process.env.VALIDATION_BYPASS_TOKEN,
    );
    if (autoRun.statusCode >= 500) {
      throw new Error(`auto-run failed with HTTP ${autoRun.statusCode}`);
    }

    let missingPublicationPolls = 0;
    const deadline = Date.now() + SESSION_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await sleep(POLL_INTERVAL_MS);
      const statusResponse = await httpGetWithCookie(
        `${baseUrl}/api/public/status/${sessionId}`,
        auth.cookieHeader,
      );
      if (statusResponse.statusCode < 200 || statusResponse.statusCode >= 300) {
        throw new Error(`session status failed with HTTP ${statusResponse.statusCode}`);
      }
      const status = parseJson(statusResponse.body, "session status");
      const terminalStatus = typeof status.status === "string"
        ? status.status
        : typeof status.sessionStatus === "string"
          ? status.sessionStatus
          : null;
      if (!isTerminalSessionStatus(terminalStatus)) continue;

      const publicResponse = await httpGetWithCookie(
        `${baseUrl}/api/sessions/${sessionId}/public-response`,
        auth.cookieHeader,
      );
      if (!hasCanonicalPublicDeliveryPayload(publicResponse.statusCode)) {
        throw new Error(`public-response failed with HTTP ${publicResponse.statusCode}`);
      }
      const publicPayload = parseJson(publicResponse.body, "public-response");
      const delivery = resolveNaturalisticPublicDelivery(
        {
          status: terminalStatus,
          publicationState: typeof publicPayload.publicationState === "string"
            ? publicPayload.publicationState
            : typeof status.publicationState === "string"
              ? status.publicationState
              : null,
          publication: getPublication(publicPayload),
        },
        missingPublicationPolls,
        MAX_PUBLICATION_POLLS,
      );
      missingPublicationPolls = delivery.nextMissingPublicationPolls;

      if (delivery.execution.scorable) {
        const publicationProof = await fetchSealedPublicationProof(
          baseUrl,
          auth.cookieHeader,
          sessionId,
          delivery.output,
        );
        const publicPublicationId = getPublicationId(publicPayload);
        if (!publicPublicationId || publicPublicationId !== publicationProof.publicationId) {
          throw new Error("public-response publication id does not match the sealed output-provenance record");
        }
        return buildNaturalisticArtifact({
          fixture,
          model: "resonance",
          output: delivery.output,
          durationMs: Date.now() - startedAt,
          execution: delivery.execution,
          source: delivery.source,
          publicationProof,
          sessionId,
          inviteCode,
        });
      }
      if (delivery.execution.classification === "withheld" || delivery.execution.classification === "failed" || missingPublicationPolls >= MAX_PUBLICATION_POLLS) {
        return buildNaturalisticArtifact({
          fixture,
          model: "resonance",
          output: delivery.output,
          durationMs: Date.now() - startedAt,
          execution: delivery.execution,
          source: delivery.source,
          sessionId,
          inviteCode,
        });
      }
    }
    throw new Error(`session exceeded ${SESSION_TIMEOUT_MS / 60_000}-minute timeout`);
  } catch (error) {
    return buildNaturalisticArtifact({
      fixture,
      model: "resonance",
      output: "",
      durationMs: Date.now() - startedAt,
      execution: {
        classification: "collection_error",
        scorable: false,
        reason: error instanceof Error ? error.message : String(error),
        terminalStatus: null,
        publicationState: null,
      },
      source: "none",
      inviteCode,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const payload = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${payload.slice(0, 400)}`);
  return parseJson(payload, url);
}

async function collectExternalModel(
  fixture: NaturalisticFixture,
  model: Exclude<NaturalisticModelId, "resonance">,
): Promise<NaturalisticOutputArtifact> {
  const startedAt = Date.now();
  try {
    let output = "";
    if (model === "openai") {
      const apiKey = process.env.OPENAI_API_KEY ?? process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
      if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
      const response = await postJson(
        process.env.OPENAI_COMPLETIONS_URL ?? "https://api.openai.com/v1/chat/completions",
        { authorization: `Bearer ${apiKey}` },
        { model: OPENAI_DEFAULT_MODEL, messages: [{ role: "user", content: fixture.prompt }], max_completion_tokens: 8192 },
      );
      const choices = response.choices;
      const first = Array.isArray(choices) ? choices[0] : null;
      const message = first && typeof first === "object" ? (first as Record<string, unknown>).message : null;
      output = message && typeof message === "object" && typeof (message as Record<string, unknown>).content === "string"
        ? (message as Record<string, unknown>).content as string
        : "";
    } else if (model === "anthropic") {
      const apiKey = process.env.ANTHROPIC_API_KEY ?? process.env.Anthropic_API;
      if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
      const response = await postJson(
        "https://api.anthropic.com/v1/messages",
        { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        { model: ANTHROPIC_DEFAULT_MODEL, max_tokens: 8192, messages: [{ role: "user", content: fixture.prompt }] },
      );
      const content = response.content;
      const first = Array.isArray(content) ? content[0] : null;
      output = first && typeof first === "object" && typeof (first as Record<string, unknown>).text === "string"
        ? (first as Record<string, unknown>).text as string
        : "";
    } else {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
      const response = await postJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_DEFAULT_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {},
        { contents: [{ parts: [{ text: fixture.prompt }] }], generationConfig: { maxOutputTokens: 8192 } },
      );
      const candidates = response.candidates;
      const first = Array.isArray(candidates) ? candidates[0] : null;
      const content = first && typeof first === "object" ? (first as Record<string, unknown>).content : null;
      const parts = content && typeof content === "object" ? (content as Record<string, unknown>).parts : null;
      const firstPart = Array.isArray(parts) ? parts[0] : null;
      output = firstPart && typeof firstPart === "object" && typeof (firstPart as Record<string, unknown>).text === "string"
        ? (firstPart as Record<string, unknown>).text as string
        : "";
    }
    if (!output.trim()) throw new Error(`${model} returned an empty response`);
    return buildNaturalisticArtifact({
      fixture,
      model,
      output,
      durationMs: Date.now() - startedAt,
      execution: {
        classification: "scorable_public",
        scorable: true,
        reason: "direct external model response",
        terminalStatus: "completed",
        publicationState: "external",
      },
      source: "external_model",
    });
  } catch (error) {
    return buildNaturalisticArtifact({
      fixture,
      model,
      output: "",
      durationMs: Date.now() - startedAt,
      execution: {
        classification: "collection_error",
        scorable: false,
        reason: error instanceof Error ? error.message : String(error),
        terminalStatus: null,
        publicationState: null,
      },
      source: "none",
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

function outputPath(outputDirectory: string, model: NaturalisticModelId, fixture: NaturalisticFixture): string {
  return path.join(outputDirectory, `${model}--${fixture.id}.json`);
}

function readExistingArtifact(filePath: string): NaturalisticOutputArtifact {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as NaturalisticOutputArtifact;
  } catch (error) {
    throw new Error(
      `Existing artifact ${filePath} could not be parsed as JSON; use --overwrite only when recollection is intentional`,
      { cause: error },
    );
  }
}

function assertReusableArtifact(
  artifact: NaturalisticOutputArtifact,
  fixture: NaturalisticFixture,
  model: NaturalisticModelId,
): void {
  const expected = {
    fixtureId: fixture.id,
    track: fixture.track,
    model,
    fixtureVersion: NATURALISTIC_FIXTURES_VERSION,
    schemaVersion: NATURALISTIC_COLLECTION_PROTOCOL_VERSION,
    promptHash: promptHash(fixture),
    contractHash: contractHash(fixture.contract),
  };
  for (const [key, value] of Object.entries(expected)) {
    if ((artifact as unknown as Record<string, unknown>)[key] !== value) {
      throw new Error(
        `Existing artifact ${model}/${fixture.id} is not a matching naturalistic-v1 artifact (${key} mismatch); ` +
        "use --overwrite only when recollection is intentional",
      );
    }
  }
  const validation = validateNaturalisticOutputArtifact(artifact);
  if (!validation.valid) {
    throw new Error(
      `Existing artifact ${model}/${fixture.id} failed naturalistic provenance validation: ${validation.reason}; ` +
      "use --overwrite only when recollection is intentional",
    );
  }
}

export async function runNaturalisticCollection(args: CollectionArgs): Promise<NaturalisticCollectionManifest> {
  assertValidNaturalisticFixtures();
  ensureNaturalisticOutputDirectory(args.outputDirectory);
  if (new Set(args.models).size !== args.models.length) {
    throw new Error("Model selection must not contain duplicate IDs");
  }
  const fixtures = selectNaturalisticFixtures(args.fixtureIds);
  const permittedInviteCodes = new Set(Object.values(NATURALISTIC_INVITE_CODES));
  const unexpectedInviteCodes = args.inviteCodes.filter((code) => !permittedInviteCodes.has(code));
  if (unexpectedInviteCodes.length > 0) {
    throw new Error(`Naturalistic collection only accepts BENCH-NAT1 through BENCH-NAT5; unexpected: ${unexpectedInviteCodes.join(", ")}`);
  }
  const inviteCodesByTrack = args.models.includes("resonance")
    ? validateNaturalisticInvitePool(fixtures, args.inviteCodes)
    : { ...NATURALISTIC_INVITE_CODES };
  const collectionRunId = `naturalistic-${new Date().toISOString().replace(/[-:.TZ]/g, "")}`;
  const manifest: NaturalisticCollectionManifest = {
    schemaVersion: NATURALISTIC_COLLECTION_PROTOCOL_VERSION,
    fixtureVersion: NATURALISTIC_FIXTURES_VERSION,
    collectionRunId,
    startedAtIso: new Date().toISOString(),
    completedAtIso: null,
    fixtureIds: fixtures.map((fixture) => fixture.id),
    models: [...args.models],
    inviteCodesByTrack,
    outputDirectory: args.outputDirectory,
    cells: [],
  };
  const manifestPath = path.join(args.outputDirectory, "naturalistic-collection-manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  for (const fixture of fixtures) {
    for (const model of args.models) {
      const filePath = outputPath(args.outputDirectory, model, fixture);
      const hasExistingArtifact = !args.overwrite && fs.existsSync(filePath);
      if (hasExistingArtifact) {
        const existing = readExistingArtifact(filePath);
        assertReusableArtifact(existing, fixture, model);
        manifest.cells.push({
          fixtureId: fixture.id,
          track: fixture.track,
          model,
          status: "reused",
          classification: existing.execution.classification,
          outputHash: existing.outputHash,
          reason: "existing artifact retained; pass --overwrite to recollect",
        });
        continue;
      }
      const artifact = model === "resonance"
        ? await collectResonance(fixture, inviteCodesByTrack[fixture.track], args.baseUrl)
        : await collectExternalModel(fixture, model);
      fs.writeFileSync(filePath, JSON.stringify(artifact, null, 2));
      manifest.cells.push({
        fixtureId: fixture.id,
        track: fixture.track,
        model,
        status: artifact.execution.scorable ? "collected" : artifact.execution.classification === "collection_error" ? "error" : "ineligible",
        classification: artifact.execution.classification,
        outputHash: artifact.outputHash,
        reason: artifact.execution.reason,
      });
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    }
  }
  manifest.completedAtIso = new Date().toISOString();
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return manifest;
}

async function main(): Promise<void> {
  const args = parseCollectionArgs(process.argv.slice(2));
  const manifest = await runNaturalisticCollection(args);
  const collected = manifest.cells.filter((cell) => cell.status === "collected").length;
  const ineligible = manifest.cells.filter((cell) => cell.status === "ineligible").length;
  const errors = manifest.cells.filter((cell) => cell.status === "error").length;
  console.log(`naturalistic-v1 collection complete: ${collected} collected, ${ineligible} ineligible, ${errors} errors`);
}

if (process.argv[1]?.endsWith("collect-naturalistic-v1.ts")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}