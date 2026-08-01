/**
 * Task #2679 — phaseOut_ recovery body survives the full delivery pipeline
 *
 * WHAT THIS TESTS
 * ───────────────
 * The unit suite (phase-artifact-advisory-recovery.test.ts) confirms CPA
 * *selects* phaseOut_ candidates. This integration test confirms the full chain:
 *
 *   phaseOut_ stamp in AI blob
 *     → buildTerminalDecisionEvidenceFromSession (phaseOut_ scan)
 *     → decideCanonicalPublication  (Step 2/4 → advisory)
 *     → persistCanonicalPublicationDecision (writes finalAnswer + publicationState to DB)
 *     → GET /api/sessions/:id/public-response
 *     → publicationState="advisory", answer non-null, contains phase output text
 *
 * INVARIANTS VERIFIED
 * ───────────────────
 *   1. CPA selects advisory (not failed/withheld) from phaseOut_ stamps
 *   2. The selected body contains the phase output marker text
 *   3. cleanOutputTail does not null the advisory body
 *   4. HTTP endpoint returns publicationState="advisory" (written by persistTerminalTruthAtomic)
 *   5. HTTP response answer is non-null and contains the phase output marker
 *   6. phaseOut_ advisory is NEVER certified (semanticClass="phase_output" blocks Step 2 cert)
 *
 * SCENARIO
 * ────────
 * Session state injected:
 *   - synthesisStatus  = "completed"  (synthesis ran but produced no usable body)
 *   - synthesisAttempted = true
 *   - synthesizedOutput  = null       (no usable synthesis result)
 *   - no artifactGraph               (no graph phase_output artifacts)
 *   - phaseOut_phase_19: substantive content (the recovery candidate)
 *
 * Expected CPA path: Step 2 fires (≥300-char candidate, semanticClass="phase_output")
 * → publicationState="advisory" (semanticClass ≠ "certified")
 */

import { vi, describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { createHmac, randomBytes, randomUUID } from "crypto";

import { storage } from "../../server/storage";
import { db } from "../../server/db";
import { sql } from "drizzle-orm";
import { registerRoutes } from "../../server/routes";
import {
  runCanonicalPublicationForSession,
} from "../../server/lib/runtime/terminal-outcome/canonical-publication-decision";

// ── Silence expected console.error/warn from CPA internals during tests ───────
// (audit event emit failures, advisory-path warnings, etc.)
vi.spyOn(console, "warn").mockImplementation(() => {});

// ── Phase output content — must survive cleanOutputTail ──────────────────────
//
// PHASE_OUT_RECOVERY_MARKER is embedded in the content so the test can verify
// the exact body (not just any non-null string) was delivered end-to-end.
// The marker is a token that cannot appear in boilerplate or canned envelopes.

const PHASE_OUT_RECOVERY_MARKER = "PHASEOUT_RECOVERY_2679_ENDTOEND";

const PHASE_OUTPUT_CONTENT = [
  `${PHASE_OUT_RECOVERY_MARKER}: Phase analysis complete for this test scenario.`,
  "",
  "Based on the evidence gathered across the completed analytical phases, here is the",
  "bounded advisory for the decision you have described. Your situation presents specific",
  "structural constraints that, when evaluated against your stated goals, point toward a",
  "clear directional recommendation.",
  "",
  "The dominant constraint operates at the structural level and cannot be bypassed through",
  "timing adjustments or partial measures. The decision's reversibility is moderate:",
  "returning to a prior state within 12-18 months is feasible but not guaranteed given",
  "the conditions you have described.",
  "",
  "Primary risk factor: insufficient runway under the conservative scenario if the",
  "underlying assumption shifts materially. Mitigation: validate the key assumption",
  "before committing to an irreversible action.",
  "",
  "Decision rule: proceed only if the committed monthly obligation stays below the",
  "threshold after accounting for taxes, reserves, and fixed costs. If the commitment",
  "would push monthly burn above that threshold, treat the answer as 'defer' until the",
  "missing inputs are resolved.",
  "",
  "This advisory is derived from phase analysis rather than full synthesis because the",
  "synthesis pipeline did not produce a usable final body for this session.",
].join("\n");

// ── Feature flag setup ────────────────────────────────────────────────────────
//
// CANONICAL_PUBLICATION_AUTHORITY_V1: required so persistTerminalTruthAtomic
//   enforces the canonicalPublicationDecisionId (verifying CPA-V1 write path).
// PUBLIC_RESPONSE_V2: enables the /api/sessions/:id/public-response endpoint.

const FLAG_CPA = "CANONICAL_PUBLICATION_AUTHORITY_V1";
const FLAG_PRV2 = "PUBLIC_RESPONSE_V2";

beforeAll(() => {
  process.env[FLAG_CPA] = "1";
  process.env[FLAG_PRV2] = "1";
});

afterAll(() => {
  delete process.env[FLAG_CPA];
  delete process.env[FLAG_PRV2];
});

// ── Server + auth setup ──────────────────────────────────────────────────────

const API_KEY_SECRET = process.env.API_KEY_HMAC_SECRET ?? "test-secret";
function hashKey(plain: string): string {
  return createHmac("sha256", API_KEY_SECRET).update(plain).digest("hex");
}

let server: Server;
let adminCookie: string;

beforeAll(async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "15mb" }));
  app.use(express.urlencoded({ extended: false }));

  const httpServer = createServer(app);
  await registerRoutes(httpServer, app);
  await new Promise<void>((resolve) => {
    server = httpServer.listen(0, () => resolve());
  });

  // Admin account — admin role bypasses NDA/ownership checks on the endpoint.
  const suffix = `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const adminAccount = await storage.createAccount({
    email: `phaseout-2679-admin-${suffix}@test.example.com`,
    passwordHash: null,
    displayName: "PhaseOut Recovery 2679 Admin",
    role: "admin",
    emailVerified: true,
  } as Parameters<typeof storage.createAccount>[0]);

  const authToken = randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await db.execute(
    sql`INSERT INTO auth_sessions (token, account_id, expires_at)
        VALUES (${authToken}, ${adminAccount.id}, ${expiresAt})`,
  );
  adminCookie = `resonance_auth=${authToken}`;
}, 60_000);

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

// ── Session factory ───────────────────────────────────────────────────────────
//
// Creates a session whose DB state mirrors a synthesis failure:
//   - No synthesizedOutput (synthesis ran but produced nothing usable)
//   - synthesisStatus="completed" in AI blob (synthesis was attempted)
//   - phaseOut_phase_19 stamp with substantive content (the recovery candidate)
//
// Direct SQL is used for the adaptive_intelligence and original_input writes to
// bypass AdaptiveIntelligenceShape type guards — the test needs to inject keys
// (phaseOut_phase_19) that are outside the typed interface.

async function createSynthesisFailureSession(): Promise<number> {
  // Protocol fixture — minimal definition, only needs to exist in DB.
  const protocol = await storage.createProtocol({
    name: `PhaseOut Recovery Protocol ${Date.now()}-${randomBytes(2).toString("hex")}`,
    version: "1.0",
    description: "Fixture for Task #2679 integration test",
    definition: { phases: [{ id: "phase_19", name: "Delivery Phase" }] },
  });

  const session = await storage.createSession({
    protocolId: protocol.id,
    provider: "openai",
    status: "in_progress",
  });
  const sessionId = session.id;

  // Inject synthesis failure state + phaseOut_ stamp directly into the JSONB column.
  // The stamp shape mirrors what logPhaseExecution writes in audit-logger.ts:
  //   { content, synthesisEligible, executionRunId, length, capturedAt }
  //
  // NOTE: sessions has no original_input column. The evidence builder reads
  // userInput from ai.userInput as a fallback, so we inject it into the blob.
  const phaseOutEntry = {
    content: PHASE_OUTPUT_CONTENT,
    synthesisEligible: true,
    executionRunId: `test-run-2679-${sessionId}`,
    length: PHASE_OUTPUT_CONTENT.length,
    capturedAt: Date.now(),
  };

  const aiBlob = JSON.stringify({
    // Synthesis ran (synthesisAttempted=true) with status="completed" but produced
    // no usable body. This is the canonical synthesis-failure scenario.
    synthesisAttempted: true,
    synthesisStatus: "completed",
    // userInput is consumed by buildTerminalDecisionEvidenceFromSession as the
    // ai.userInput fallback (no originalInput column exists on sessions).
    userInput: "Help me decide whether to take the new job offer.",
    // phaseOut_phase_19: the recovery candidate that buildTerminalDecisionEvidenceFromSession
    // will scan when it finds no graph phase_output artifacts.
    phaseOut_phase_19: phaseOutEntry,
  });

  await db.execute(
    sql`UPDATE sessions SET adaptive_intelligence = ${aiBlob}::jsonb WHERE id = ${sessionId}`,
  );

  return sessionId;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("Task #2679 — phaseOut_ recovery survives the full delivery pipeline", () => {
  // ── Main chain test ────────────────────────────────────────────────────────

  it(
    "full chain: synthesis failure + phaseOut_ stamp → CPA advisory → HTTP 200 advisory with marker in answer",
    async () => {
      const sessionId = await createSynthesisFailureSession();

      // ── Step 1: Trigger finalization via runCanonicalPublicationForSession ──
      //
      // This exercises the complete CPA path:
      //   buildTerminalDecisionEvidenceFromSession (phaseOut_ scan)
      //   → decideCanonicalPublication (Step 2 → advisory because semanticClass="phase_output")
      //   → persistCanonicalPublicationDecision (cleanOutputTail → persistTerminalTruthAtomic)
      //
      const { decision, persisted } = await runCanonicalPublicationForSession(
        storage,
        sessionId,
      );

      // CPA must choose advisory (not failed, not withheld, not certified).
      expect(persisted.publicationState).toBe("advisory");
      expect(decision.publicationState).toBe("advisory");
      expect(decision.publicationState).not.toBe("certified");
      expect(decision.publicationState).not.toBe("failed");
      expect(decision.publicationState).not.toBe("withheld");

      // CPA must use the phaseOut_ candidate (Step 2 or Step 4).
      expect(["bounded", "substantive"]).toContain(decision.publicationClass);

      // The phaseOut_ candidate must be present in the evidence inventory.
      const phaseOutCandidates = decision.evidence.candidateInventory.filter(
        (c) => c.source === "phase_output",
      );
      expect(phaseOutCandidates.length).toBeGreaterThan(0);

      // The verified phase artifact IDs must include the phaseOut: entry.
      expect(decision.evidence.verifiedPhaseArtifactIds).toContain("phaseOut:phase_19");

      // ── Step 2: Hit the HTTP endpoint ───────────────────────────────────────
      //
      // Exercises: publishFromSession (reads finalPublicAnswer from AI blob)
      //            → buildPublicResponseForSession
      //            → SessionPollResponseSchema.parse (shape validation)
      //            → JSON response
      //
      const res = await supertest(server)
        .get(`/api/sessions/${sessionId}/public-response`)
        .set("Cookie", adminCookie);

      // Endpoint must return 200 — not 503 (unavailable) or 5xx.
      expect(res.status).toBe(200);

      const body = res.body as Record<string, unknown>;

      // publicationState at the top level comes from session.publicationState
      // (written by persistTerminalTruthAtomic in Step 1).
      expect(body.publicationState).toBe("advisory");

      // The delivered answer must be non-null and contain the phase output marker.
      // It is available from one of two places depending on which path publishFromSession uses:
      //   - body.publication.content  (session_publications row created from finalPublicAnswer)
      //   - body.publicResponse.answer (fallback when publication is null)
      const publicationContent =
        (body.publication as Record<string, unknown> | null)?.content ?? null;
      const publicResponseAnswer =
        (body.publicResponse as Record<string, unknown> | null)?.answer ?? null;

      const deliveredAnswer = (publicationContent ?? publicResponseAnswer) as string | null;

      expect(deliveredAnswer).not.toBeNull();
      expect(typeof deliveredAnswer).toBe("string");
      // The marker must survive the full chain (cleanOutputTail, AI blob round-trip, HTTP).
      expect(deliveredAnswer!).toContain(PHASE_OUT_RECOVERY_MARKER);
    },
    60_000,
  );

  // ── cleanOutputTail must not null the advisory body ────────────────────────

  it(
    "cleanOutputTail does not null the phaseOut_ advisory body",
    async () => {
      const sessionId = await createSynthesisFailureSession();
      const { decision } = await runCanonicalPublicationForSession(storage, sessionId);

      // persistCanonicalPublicationDecision runs cleanOutputTail on finalAnswer before
      // writing to DB. If cleanOutputTail stripped everything, decision.selectedBody or
      // boundedBody would still be the pre-cleanup value, but the DB write would be null.
      //
      // We verify both the decision body and the DB row agree on non-null.
      const decisionBody = decision.selectedBody ?? decision.boundedBody;
      expect(decisionBody).not.toBeNull();
      expect(typeof decisionBody).toBe("string");
      expect((decisionBody as string).trim().length).toBeGreaterThan(100);

      // DB row must have finalPublicAnswer written (not nulled by cleanOutputTail).
      const updatedSession = await storage.getSession(sessionId);
      const ai = (updatedSession?.adaptiveIntelligence ?? {}) as Record<string, unknown>;
      const finalPublicAnswer = ai.finalPublicAnswer as string | null | undefined;

      // The mirror write by persistCanonicalPublicationDecision puts finalPublicAnswer
      // into the AI blob. It must be non-null.
      expect(finalPublicAnswer).toBeTruthy();
      expect(typeof finalPublicAnswer).toBe("string");
      expect((finalPublicAnswer as string)).toContain(PHASE_OUT_RECOVERY_MARKER);
    },
    30_000,
  );

  // ── Advisory-only enforcement: phaseOut_ can never certify ────────────────

  it(
    "phaseOut_ advisory is never certified — publicationState must not be 'certified'",
    async () => {
      const sessionId = await createSynthesisFailureSession();
      const { decision, persisted } = await runCanonicalPublicationForSession(
        storage,
        sessionId,
      );

      // Invariant: phaseOut_ recovery is strictly advisory-only.
      expect(persisted.publicationState).not.toBe("certified");
      expect(decision.publicationState).not.toBe("certified");

      // semanticClass of phaseOut_ candidates must be "phase_output" (not "certified").
      // CPA Step 2: state = semanticClass === "certified" ? "certified" : "advisory".
      const phaseOutCandidates = decision.evidence.candidateInventory.filter(
        (c) => c.source === "phase_output",
      );
      for (const c of phaseOutCandidates) {
        expect(c.semanticClass).toBe("phase_output");
        expect(c.semanticClass).not.toBe("certified");
      }

      // HTTP endpoint must also report advisory.
      const res = await supertest(server)
        .get(`/api/sessions/${sessionId}/public-response`)
        .set("Cookie", adminCookie);
      expect(res.status).toBe(200);
      const body = res.body as Record<string, unknown>;
      expect(body.publicationState).not.toBe("certified");
      expect(body.publicationState).toBe("advisory");
    },
    60_000,
  );

  // ── CPA must not select runtime_failure when phaseOut_ stamp is present ───

  it(
    "CPA does not select runtime_failure when phaseOut_ stamp provides a recovery candidate",
    async () => {
      const sessionId = await createSynthesisFailureSession();
      const { decision } = await runCanonicalPublicationForSession(storage, sessionId);

      // Step 6 (runtime_failure) must NOT fire when phaseOut_ stamps exist.
      expect(decision.publicationClass).not.toBe("runtime_failure");
      expect(decision.reasonCode).not.toBe("RUNTIME_FAILURE_NO_RECOVERY");
      expect(decision.publicationState).not.toBe("failed");
    },
    30_000,
  );
});
