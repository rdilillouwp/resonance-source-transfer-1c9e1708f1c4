/**
 * Task #834 — finalize → publish end-to-end with Confidence Seal visibility.
 *
 * Drives a session that is stuck in `finalizing` through the watchdog rescue
 * path (atomicFinalizeSession) and asserts that the user-facing public view
 * endpoint actually surfaces the Confidence Seal once the session is
 * published. This is the real contract under test:
 *
 *   1. The watchdog predicate `decideStuckFinalizationAction` correctly
 *      classifies a stuck `finalizing` session — rescue when synth is
 *      present (atomic_finalize), and force_failed past the hard cutoff
 *      when synth is absent. Stuck sessions cannot hang indefinitely.
 *
 *   2. After `atomicFinalizeSession` runs, the session lands in the
 *      canonical published state (status='completed',
 *      outputStatus='delivered', finalStatus='certified').
 *
 *   3. `GET /api/public/session/:id/view` returns 200 with a non-null
 *      `certificationTier` (the Confidence Seal field) AND the synthesized
 *      output is reachable through the public response. The seal-bearing
 *      fields (certificationDepth/Label/Detail) are also non-null.
 *
 *   4. The `partialOutput` signal added in this task survives both public
 *      serializers (view + status allowlists).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { randomBytes, randomUUID } from "crypto";
import { sql } from "drizzle-orm";

import { storage } from "../../server/storage";
import { db } from "../../server/db";
import { registerRoutes } from "../../server/routes";
import {
  serializeSessionViewForPublic,
  serializeSessionStatusForPublic,
} from "../../server/lib/admin-access-control/public-serializers";
import { decideStuckFinalizationAction } from "../../server/lib/runtime/output-tail-cleanup";
import { runFinalizationRescueTick } from "../../server/lib/runtime/finalization-rescue";

let server: Server;
let adminCookie: string;
let protocolId: number;

beforeAll(async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "15mb" }));
  app.use(express.urlencoded({ extended: false }));
  const httpServer = createServer(app);
  await registerRoutes(httpServer, app);
  await new Promise<void>((resolve) => { server = httpServer.listen(0, () => resolve()); });

  // Admin auth — the public view endpoint bypasses ownership checks for admins.
  const adminAccount = await storage.createAccount({
    email: `task834-admin-${Date.now()}-${randomBytes(4).toString("hex")}@test.example.com`,
    passwordHash: null,
    displayName: "Task834 Admin",
    role: "admin",
    emailVerified: true,
  } as Parameters<typeof storage.createAccount>[0]);
  const authToken = randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await db.execute(sql`INSERT INTO auth_sessions (token, account_id, expires_at) VALUES (${authToken}, ${adminAccount.id}, ${expiresAt})`);
  adminCookie = `resonance_auth=${authToken}`;

  const protocol = await storage.createProtocol({
    name: "Task834 Finalize Publish Protocol",
    version: "1.0",
    description: "fixture",
    definition: { phases: [{ id: "phase_1", name: "p1" }] },
  });
  protocolId = protocol.id;
}, 60_000);

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function makeFinalizingSession(): Promise<number> {
  const session = await storage.createSession({
    protocolId,
    provider: "openai",
    status: "in_progress",
  });
  // Mark legacy-compatible so CPA-V1 guard allows atomicFinalizeSession and
  // other legacy terminal writers this test exercises via the watchdog rescue path.
  await storage.updateSessionAdaptiveIntelligence(session.id, {
    canonicalPublicationCompatibility: "legacy_or_resumed_session",
  });
  await storage.updateSessionStandardOutput(
    session.id,
    "Baseline standard output for the Task #834 finalize→publish integration test. " +
      "This text is long enough to satisfy the baseline-on-completion invariant the storage " +
      "layer enforces when transitioning a session to the 'completed' status.",
  );
  // Canonical shell — required for the v2 final-public-answer resolver to
  // accept the synthesized output as the published deliverable. Without
  // valid block markers the resolver falls back to the withhold path,
  // which is the legitimate behavior but not what this test exercises.
  const synthesizedShell = `<!-- BLOCK_EXECUTIVE_BRIEF -->
The Task #834 integration analysis is complete. Based on the binding constraints, a clear directional recommendation has been reached and is ready for delivery to the user.
<!-- /BLOCK_EXECUTIVE_BRIEF -->
<!-- BLOCK_CORE_READ -->
BOTTOM LINE: Proceed with the published path. The watchdog rescue successfully transitioned this session to the certified terminal state.
WHAT MATTERS MOST: The synthesized output is reachable through the public view endpoint with the Confidence Seal applied.
WHERE THIS GETS UNSTABLE: Reverses only if the canonical state machine breaks the certified→delivered transition.
WHEN THE ANSWER CHANGES: Holds unless the finalization gate or atomic finalize contract changes shape.
<!-- /BLOCK_CORE_READ -->
<!-- BLOCK_FULL_ANALYSIS -->
The full analysis confirms the watchdog rescue path is the correct response to a stuck finalizing session when synthesized output is already present at the boundary. Atomic finalize then assembles the canonical published payload.
<!-- /BLOCK_FULL_ANALYSIS -->
<!-- BLOCK_CONFIDENCE -->
High confidence in the rescue → publish path under the conditions exercised by this test.
<!-- /BLOCK_CONFIDENCE -->
<!-- BLOCK_DEEP_VIEW -->
Deep structural confirmation: the seal-bearing fields surface on the public view payload after the rescue completes.
<!-- /BLOCK_DEEP_VIEW -->`;
  await storage.updateSessionSynthesizedOutput(session.id, synthesizedShell);
  await storage.updateSessionStatus(session.id, "finalizing", 0);
  return session.id;
}

describe("Task #834 — finalize → publish + Confidence Seal", () => {
  describe("watchdog predicate", () => {
    it("rescues with atomic_finalize when synth present + over soft threshold", () => {
      const decision = decideStuckFinalizationAction({
        status: "finalizing",
        synthesizedOutputPresent: true,
        msSinceLastActivity: 6 * 60_000,
      });
      expect(decision.rescue).toBe(true);
      expect(decision.action).toBe("atomic_finalize");
    });

    it("force_failed past the hard cutoff when no synth (no indefinite hang)", () => {
      const decision = decideStuckFinalizationAction({
        status: "finalizing",
        synthesizedOutputPresent: false,
        msSinceLastActivity: 16 * 60_000,
      });
      expect(decision.rescue).toBe(true);
      expect(decision.action).toBe("force_failed");
    });

    it("waits inside the soft window (no premature rescue)", () => {
      const decision = decideStuckFinalizationAction({
        status: "finalizing",
        synthesizedOutputPresent: true,
        msSinceLastActivity: 60_000,
      });
      expect(decision.rescue).toBe(false);
      expect(decision.action).toBe("wait");
    });
  });

  describe("rescue → publish lands in canonical published state", () => {
    it("status='completed', outputStatus='delivered', finalStatus='certified'", async () => {
      const sessionId = await makeFinalizingSession();
      const result = await storage.atomicFinalizeSession(sessionId, 0, ["phase_1"]);
      expect(result.success).toBe(true);
      const after = await storage.getSession(sessionId);
      expect(after?.status).toBe("completed");
      expect(after?.outputStatus).toBe("delivered");
      expect(after?.finalStatus).toBe("certified");
    });
  });

  describe("watchdog worker tick rescues stuck finalizing sessions end-to-end", () => {
    it("runFinalizationRescueTick → public view 200 with Confidence Seal", async () => {
      const sessionId = await makeFinalizingSession();

      // Drive the actual periodic worker tick — same code path the
      // background scheduler invokes every 60s in production. Use a 0ms
      // stale threshold so the freshly created session is eligible
      // immediately (test isolation; production uses 5min).
      const tick = await runFinalizationRescueTick({ staleThresholdMs: 0 });
      expect(tick.rescued).toBeGreaterThanOrEqual(1);

      // After the worker rescues the session, the public view endpoint
      // must return 200 with the Confidence Seal.
      const res = await supertest(server)
        .get(`/api/public/session/${sessionId}/view`)
        .set("Cookie", adminCookie);
      expect(res.status, `view returned non-200 after worker rescue: ${JSON.stringify(res.body).slice(0, 400)}`).toBe(200);
      const body = res.body as Record<string, unknown>;
      expect(body.certificationTier).toBeTruthy();
      expect(body.certificationTier).not.toBe("not_certified");
      expect(body.outputStatus).toBe("delivered");
    }, 30_000);

    it("worker tick skips fresh sessions inside the stale window (no premature rescue)", async () => {
      const sessionId = await makeFinalizingSession();
      // Large stale threshold means the just-created session is fresh.
      const tick = await runFinalizationRescueTick({ staleThresholdMs: 60 * 60 * 1000 });
      // The fresh session should be counted as skippedFresh, not rescued.
      expect(tick.skippedFresh).toBeGreaterThanOrEqual(1);
      const after = await storage.getSession(sessionId);
      expect(after?.status).toBe("finalizing");
    }, 15_000);
  });

  describe("public view endpoint exposes Confidence Seal after publish", () => {
    it("GET /api/public/session/:id/view returns 200 with certificationTier + synthesized output", async () => {
      const sessionId = await makeFinalizingSession();
      const fin = await storage.atomicFinalizeSession(sessionId, 0, ["phase_1"]);
      expect(fin.success).toBe(true);

      const res = await supertest(server)
        .get(`/api/public/session/${sessionId}/view`)
        .set("Cookie", adminCookie);

      expect(res.status, `view returned non-200: body=${JSON.stringify(res.body).slice(0, 400)}`).toBe(200);

      const body = res.body as Record<string, unknown>;

      // Confidence Seal — the user-visible badge that proves the session
      // was published cleanly. After watchdog rescue → atomic finalize,
      // tier MUST be a non-null user-facing label.
      expect(body.certificationTier, "Confidence Seal certificationTier missing on published session").toBeTruthy();
      expect(typeof body.certificationTier).toBe("string");
      expect(body.certificationTier).not.toBe("not_certified");

      // Companion seal fields surfaced by the same assembler — without
      // these, the badge UI cannot render its label/detail copy.
      expect(body.certificationStatusLabel).toBeTruthy();
      expect(typeof body.certificationStatusLabel).toBe("string");
      expect(body.certificationDepth).toBeTruthy();

      // Canonical terminal-state shape on the wire.
      expect(body.outputStatus).toBe("delivered");

      // The synthesized answer body (or compressed standard fallback) MUST
      // be reachable through the public payload — the whole point of
      // publish is that the user can read the answer.
      const protocolOutput = typeof body.protocolOutput === "string" ? body.protocolOutput : "";
      const standardOutput = typeof body.standardOutput === "string" ? body.standardOutput : "";
      expect(protocolOutput.length + standardOutput.length).toBeGreaterThan(0);
    }, 30_000);
  });

  describe("partialOutput round-trips through public serializers", () => {
    it("survives both view and status serializer allowlists (added in this task)", () => {
      const partialOutput = {
        partial_output: true,
        reason: "required_sections_missing",
        missing_sections: ["Risk Analysis"],
        present_sections: ["Executive Summary", "Recommendations"],
        total_required: 3,
      };
      const viewPayload = {
        sessionId: 1,
        status: "completed",
        certificationTier: "verified",
        partialOutput,
      };
      const view = serializeSessionViewForPublic(viewPayload);
      expect(view.partialOutput).toEqual(partialOutput);

      const statusPayload = {
        sessionId: 1,
        status: "completed",
        certificationTier: "verified",
        partialOutput,
      };
      const status = serializeSessionStatusForPublic(statusPayload);
      expect(status.partialOutput).toEqual(partialOutput);
    });
  });
});
