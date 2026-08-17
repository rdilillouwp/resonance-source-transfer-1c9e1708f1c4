/**
 * Task #855 — Live Provider Receipt Verification (end-to-end)
 *
 * For each provider (OpenAI, Anthropic, Gemini), this suite:
 *   1. Creates a real session in the integration DB.
 *   2. Runs a phase through the REAL pipeline (`executePhase` →
 *      `executeWithRetry` → live provider → `logPhaseExecution`).
 *   3. Asserts the returned `PhaseExecutionResult.providerReceipts` is
 *      non-empty and the first receipt carries the expected provider tag
 *      (`openai:*`, `anthropic:*`, `gemini:req:*` / `gemini:resp-sha256:*`).
 *   4. Reads the audit log row written by `logPhaseExecution` and
 *      asserts `details.providerReceipts` matches the result.
 *   5. Calls `buildRealCallAttestation(sessionId)` (the validation harness
 *      surfacer) and asserts `real_call === true`,
 *      `provider_receipts.length > 0`, and the receipt list matches.
 *
 * Tests SKIP (not fail) when the provider's credentials are absent.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";
import { executePhase } from "../../server/lib/runtime/executors/phase-executor";
import { resolveServerApiKey } from "../../server/lib/runtime/providers";
import { buildRealCallAttestation } from "../../server/lib/validation/campaign-runner";
import type { PhaseDefinition, PhaseExecutionContext } from "../../server/lib/runtime/types";

const HAS_OPENAI =
  !!process.env.AI_INTEGRATIONS_OPENAI_API_KEY ||
  !!process.env.OpenAI ||
  !!process.env.OPENAI_API_KEY;
const HAS_ANTHROPIC = !!resolveServerApiKey("anthropic");
const HAS_GEMINI = !!resolveServerApiKey("gemini");

const PROVIDER_PROBE_PHASE_ID = "phase_test_855_receipt_probe";

function buildProbePhase(): PhaseDefinition {
  // Deliberately permissive phase definition: no required headings, no
  // forbidden patterns, no hardlock triggers, retryLimit=0 — so the
  // execution finishes after a single live model call regardless of the
  // exact text the provider returns. Receipt collection is the only
  // invariant under test.
  return {
    id: PROVIDER_PROBE_PHASE_ID,
    name: "Receipt Probe",
    order: 1,
    description: "Live receipt verification probe",
    requiredInputs: [],
    requiredOutputs: [],
    requiredHeadings: [],
    forbiddenPatterns: [],
    repassTriggers: [],
    retryLimit: 0,
    retryStrategy: "repair_only",
    moduleType: "cognition",
    moduleOwner: "model",
    retryPolicy: { maxAttempts: 1, strategy: "repair_only" },
    hardlockTriggers: [],
    validators: [],
    nextPhaseIds: [],
    phaseFamily: "literal_observation",
  };
}

const PROBE_USER_INPUT =
  "Briefly describe (in at least 120 words of plain prose) the four seasons " +
  "of a temperate climate, focusing on weather, plant life, and typical " +
  "human activities. Use complete sentences and ordinary vocabulary.";

async function setupSession(provider: string, protocolId: number): Promise<number> {
  const session = await storage.createSession({
    protocolId,
    provider,
    status: "in_progress",
  });
  return session.id;
}

async function runProbe(
  provider: "openai" | "anthropic" | "gemini",
  protocolId: number,
): Promise<{ sessionId: number; result: Awaited<ReturnType<typeof executePhase>> }> {
  const sessionId = await setupSession(provider, protocolId);
  const ctx: PhaseExecutionContext = {
    sessionId,
    phaseDefinition: buildProbePhase(),
    phaseIndex: 0,
    provider,
    userInput: PROBE_USER_INPUT,
    priorOutputs: {},
    inputContentType: "factual",
  };
  const result = await executePhase(ctx);
  return { sessionId, result };
}

async function assertReceiptsEverywhere(
  sessionId: number,
  result: Awaited<ReturnType<typeof executePhase>>,
  providerPrefix: string,
): Promise<void> {
  // (1) Result-level: PhaseExecutionResult.providerReceipts is the
  //     observable contract retry-manager hands back to phase-executor.
  expect(Array.isArray(result.providerReceipts)).toBe(true);
  expect(result.providerReceipts.length).toBeGreaterThan(0);
  for (const r of result.providerReceipts) {
    expect(typeof r).toBe("string");
    expect(r.startsWith(providerPrefix + ":")).toBe(true);
  }

  // (2) Audit-log persistence: logPhaseExecution must have written the
  //     receipts into the phase audit row's details. Real-call
  //     attestation gates on this exact field.
  const auditLogs = await storage.getAuditLogs(sessionId);
  // Acceptance criteria specifies `phase_passed`. The probe phase has no
  // forbidden patterns and no hardlock triggers, so a successful upstream
  // call must produce a phase_passed audit row carrying the receipts.
  const phaseResultEntry = auditLogs.find(l =>
    l.action === "phase_passed" &&
    (l.details as Record<string, unknown> | null)?.phaseId === PROVIDER_PROBE_PHASE_ID,
  );
  expect(phaseResultEntry).toBeDefined();
  expect(result.status).toBe("passed");
  const persistedReceipts = (phaseResultEntry!.details as Record<string, unknown>)
    .providerReceipts;
  expect(Array.isArray(persistedReceipts)).toBe(true);
  expect((persistedReceipts as string[]).length).toBeGreaterThan(0);
  expect(persistedReceipts).toEqual(result.providerReceipts);

  // (3) Validation-harness surfacing: buildRealCallAttestation must
  //     report real_call=true when receipts are present in the audit log.
  const attestation = await buildRealCallAttestation(sessionId);
  expect(attestation.real_call).toBe(true);
  expect(attestation.provider_receipts.length).toBeGreaterThan(0);
  expect(attestation.provider_receipts).toEqual(result.providerReceipts);
  expect(attestation.request_count).toBe(result.providerReceipts.length);
  expect(attestation.attestation_source).toContain("provider_receipts(count=");
}

describe("Task #855 — live provider receipts end-to-end", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task855 Live Receipt Probe Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: PROVIDER_PROBE_PHASE_ID, name: "Receipt Probe" }] },
    });
    protocolId = protocol.id;
  });

  it.skipIf(!HAS_OPENAI)(
    "openai: receipt populates PhaseExecutionResult, persists into phase audit row, and surfaces in real_call attestation",
    async () => {
      const { sessionId, result } = await runProbe("openai", protocolId);
      await assertReceiptsEverywhere(sessionId, result, "openai");
    },
    120_000,
  );

  it.skipIf(!HAS_ANTHROPIC)(
    "anthropic: receipt populates PhaseExecutionResult, persists into phase audit row, and surfaces in real_call attestation",
    async () => {
      const { sessionId, result } = await runProbe("anthropic", protocolId);
      await assertReceiptsEverywhere(sessionId, result, "anthropic");
    },
    120_000,
  );

  it.skipIf(!HAS_GEMINI)(
    "gemini: receipt populates PhaseExecutionResult, persists into phase audit row, and surfaces in real_call attestation",
    async () => {
      const { sessionId, result } = await runProbe("gemini", protocolId);
      await assertReceiptsEverywhere(sessionId, result, "gemini");
      // Gemini specifically: receipt must be either a header request id or
      // the content-bound sha256 form. Both are verifiable.
      for (const r of result.providerReceipts) {
        expect(
          r.startsWith("gemini:req:") ||
            /^gemini:resp-sha256:[0-9a-f]{64}$/.test(r),
        ).toBe(true);
      }
    },
    120_000,
  );

  it("smoke: announces missing credentials so skipped tests are not silent", () => {
    if (!HAS_OPENAI && !HAS_ANTHROPIC && !HAS_GEMINI) {
      console.warn(
        "[Task #855] No provider credentials present — all live receipt assertions skipped.",
      );
    }
    expect(true).toBe(true);
  });
});
