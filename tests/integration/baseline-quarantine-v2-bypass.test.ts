// ═══════════════════════════════════════════════════════════════════════════
// Task #1066 — INTEGRATION tests for the V2 terminal-outcome bypass on the
// public viewer + status routes. These are the live HTTP guards introduced
// in Task #754 ("baseline-truth quarantine"). The Task #754 guard was
// authored before Task #1048's TerminalOutcome V2 contract; it now
// over-rejects valid V2 sessions whose `standardOutput` column is empty
// because the V2 path produces an authoritative terminal record without
// requiring a one-sided baseline.
//
// What we are pinning:
//   • A V2 session (V2 flag on + persisted lock marker + V2
//     publicationState) with `standardOutput=NULL` SERVES through both
//     `/api/public/status/:id` and `/api/public/session/:id/view` — no
//     409 quarantine — and surfaces a `proof.baselineMissing` advisory.
//   • A V2 session with non-null `standardOutput` is unaffected (no
//     `baselineMissing` block — the comparison panel works normally).
//   • A legacy/V1 session with `standardOutput=NULL` and NO V2 lock marker
//     STILL receives the 409 quarantine, even when publication_state is
//     set on the row. publication_state alone is intentionally NOT enough.
//   • A session with the V2 flag on but no persisted lock marker STILL
//     receives the 409. The bypass requires all three signals.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { randomBytes, randomUUID } from "crypto";
import { sql, eq } from "drizzle-orm";

import { storage } from "../../server/storage";
import { db } from "../../server/db";
import { sessions } from "../../shared/schema";
import { registerRoutes } from "../../server/routes";
import {
  __resetTerminalOutcomeV2FlagForTests,
  __setTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";

let server: Server;
let adminCookie: string;
/** Public session-token cookie used to satisfy /status's ownership check
 *  (which has no admin bypass — even admins must own via resonance_session). */
let publicSessionCookie: string;
let publicInviteCodeId: number;
let protocolId: number;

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

  // Admin auth — public view/status endpoints honor admin cookie for
  // ownership bypass; we want to assert the GUARD behavior, not the
  // ownership branch.
  const adminAccount = await storage.createAccount({
    email: `task1066-admin-${Date.now()}-${randomBytes(4).toString("hex")}@test.example.com`,
    passwordHash: null,
    displayName: "Task1066 Admin",
    role: "admin",
    emailVerified: true,
  } as Parameters<typeof storage.createAccount>[0]);
  const authToken = randomUUID();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await db.execute(
    sql`INSERT INTO auth_sessions (token, account_id, expires_at) VALUES (${authToken}, ${adminAccount.id}, ${expiresAt})`,
  );
  adminCookie = `resonance_auth=${authToken}`;

  const protocol = await storage.createProtocol({
    name: "Task1066 Quarantine Bypass Protocol",
    version: "1.0",
    description: "fixture",
    definition: { phases: [{ id: "phase_1", name: "p1" }] },
  });
  protocolId = protocol.id;

  // The /status endpoint requires a public session-token cookie + ownership
  // of the row (no admin bypass). Build an invite + user-session pair so
  // every fixture session can be bound to that invite, satisfying ownership
  // via the inviteCodeId path.
  const invite = await storage.createInviteCode(
    `Task1066-${randomBytes(4).toString("hex")}`,
    100,
  );
  publicInviteCodeId = invite.id;
  const publicToken = randomUUID();
  await db.execute(
    sql`INSERT INTO user_sessions (invite_code_id, session_token, terms_accepted_at) VALUES (${publicInviteCodeId}, ${publicToken}, NOW())`,
  );
  publicSessionCookie = `resonance_session=${publicToken}`;

  // V2 must be ON for the bypass code path to be exercised.
  __setTerminalOutcomeV2FlagForTests(true);
}, 60_000);

afterAll(async () => {
  __resetTerminalOutcomeV2FlagForTests();
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

// ───────────────────────────────────────────────────────────────────────────
// Fixture builder. Constructs a session row directly via raw UPDATE so we
// can put it into the exact state the live V2 paths produce — including
// `standard_output=NULL` with `status=knowledge_gap`, which the storage
// write-path invariants would otherwise refuse to construct. The DB CHECK
// constraint `sessions_completed_requires_standard_output` permits this
// shape (`status='knowledge_gap'` is not in the constrained set).
// ───────────────────────────────────────────────────────────────────────────
interface FixtureOptions {
  publicationState: "certified" | "advisory" | "withheld" | "failed" | null;
  /** When true, we stamp adaptive_intelligence.terminalStateLocked = true. */
  withV2LockMarker: boolean;
  /** When provided, we write this into standard_output. NULL otherwise. */
  standardOutput: string | null;
  /** Status to put the row into. Defaults to knowledge_gap (viewable + no
   *  CHECK constraint requirement on standard_output). */
  status?: string;
  /** Optional override for baseline_source_type. When set to one of the
   *  acknowledged-absence markers ("unavailable" / "fallback" /
   *  "recovered_partial" / "summary" / "formatted") the route's quarantine
   *  guard treats the missing standard_output as deliberate, and the V2
   *  bypass-audit log MUST NOT fire for that request. */
  baselineSourceType?: string | null;
}

async function buildFixture(opts: FixtureOptions): Promise<number> {
  const session = await storage.createSession({
    protocolId,
    provider: "openai",
    status: "in_progress",
    inviteCodeId: publicInviteCodeId,
  } as Parameters<typeof storage.createSession>[0]);
  // Optional baseline. Length must be substantial enough that the
  // route's compression step preserves it as non-null in the response.
  if (opts.standardOutput && opts.standardOutput.length > 0) {
    await storage.updateSessionStandardOutput(
      session.id,
      opts.standardOutput,
      "raw",
    );
  }
  // Build the AI envelope with (or without) the V2 lock marker. Mirror the
  // publicationState in the envelope only when the column is also set —
  // matches what the V2 writer does in production.
  const aiMirror: Record<string, unknown> = {
    confidenceLevel: "HIGH",
  };
  if (opts.withV2LockMarker) {
    aiMirror.terminalStateLocked = true;
  }
  if (opts.publicationState) {
    aiMirror.publicationState = opts.publicationState;
  }
  // Direct UPDATE — bypass the storage layer's transition + invariant
  // guards so we can assemble the exact production-like row described
  // in the task. This is the standard pattern integration tests use
  // when constructing pathological-but-real terminal states.
  //
  // When publicationState=null, use status='in_progress' instead of the
  // 'knowledge_gap' default: the DB constraint sessions_terminal_publication_state_not_null
  // prevents terminal-status rows with null publication_state. The quarantine
  // guard fires based on standardOutput=null + no V2 lock marker regardless
  // of which non-terminal status is used, so the behavioral assertion is
  // unaffected by this status choice.
  const targetStatus =
    opts.status ?? (opts.publicationState === null ? "in_progress" : "knowledge_gap");
  await db
    .update(sessions)
    .set({
      status: targetStatus,
      finalStatus: opts.publicationState === "certified" ? "certified" : null,
      outputStatus: opts.publicationState === "certified" ? "delivered" : null,
      publicationState: opts.publicationState,
      adaptiveIntelligence: aiMirror,
      ...(opts.baselineSourceType !== undefined
        ? { baselineSourceType: opts.baselineSourceType }
        : {}),
    })
    .where(eq(sessions.id, session.id));
  return session.id;
}

/** Convenience: count `baseline_quarantine_v2_bypass` audit rows for a
 *  session, optionally filtered by endpoint ("view" | "status"). The
 *  storage helper returns rows ordered desc by createdAt — we just count
 *  them so each test can assert exactly-once or exactly-zero emission. */
async function countBypassAuditRows(
  sessionId: number,
  endpoint?: "view" | "status",
): Promise<number> {
  const rows = await storage.getAuditLogs(sessionId);
  return rows.filter((r) => {
    if (r.action !== "baseline_quarantine_v2_bypass") return false;
    if (!endpoint) return true;
    const details = (r.details ?? {}) as { endpoint?: unknown };
    return details.endpoint === endpoint;
  }).length;
}

// Long enough to survive any compression/stripping step and remain non-null
// in the rendered response.
const VALID_BASELINE =
  "Standard-side baseline text used to verify that, when present, " +
  "the comparison panel is not annotated with the bypass advisory. " +
  "This must be at least a few hundred bytes so any downstream " +
  "compression step retains it as non-null content for the public " +
  "view payload. Padding padding padding padding padding padding.";

describe("Task #1066 — baseline-quarantine V2 bypass (HTTP guards)", () => {
  // ─────────────────────────────────────────────────────────────────────
  // /api/public/session/:id/view
  // ─────────────────────────────────────────────────────────────────────
  describe("GET /api/public/session/:id/view", () => {
    it("(a) V2 session with standardOutput=NULL → 200 + proof.baselineMissing surfaced", async () => {
      const sessionId = await buildFixture({
        publicationState: "certified",
        withV2LockMarker: true,
        standardOutput: null,
      });

      const res = await supertest(server)
        .get(`/api/public/session/${sessionId}/view`)
        .set("Cookie", adminCookie);

      expect(
        res.status,
        `view returned non-200: body=${JSON.stringify(res.body).slice(0, 400)}`,
      ).toBe(200);

      const proof = (res.body as { proof?: Record<string, unknown> }).proof;
      expect(proof, "publicProof block missing on response").toBeTruthy();
      const baselineMissing = proof?.baselineMissing as
        | Record<string, unknown>
        | undefined;
      expect(
        baselineMissing,
        "proof.baselineMissing not surfaced when bypass fired",
      ).toBeTruthy();
      expect(baselineMissing?.publicationState).toBe("certified");
      expect(typeof baselineMissing?.reason).toBe("string");
    });

    it("(b) V2 session with non-null standardOutput → 200 + NO proof.baselineMissing", async () => {
      const sessionId = await buildFixture({
        publicationState: "certified",
        withV2LockMarker: true,
        standardOutput: VALID_BASELINE,
      });

      const res = await supertest(server)
        .get(`/api/public/session/${sessionId}/view`)
        .set("Cookie", adminCookie);

      expect(res.status).toBe(200);
      const proof = (res.body as { proof?: Record<string, unknown> }).proof;
      expect(proof?.baselineMissing).toBeUndefined();
    });

    it("(c) Legacy session (no V2 lock marker, no publicationState) with standardOutput=NULL → 409 quarantine still fires", async () => {
      const sessionId = await buildFixture({
        publicationState: null,
        withV2LockMarker: false,
        standardOutput: null,
      });

      const res = await supertest(server)
        .get(`/api/public/session/${sessionId}/view`)
        .set("Cookie", adminCookie);

      expect(res.status).toBe(409);
      expect((res.body as { quarantineReason?: string }).quarantineReason).toBe(
        "baseline_missing_unclassified",
      );
    });

    it("(d) publicationState='certified' but NO V2 lock marker → 409 (publicationState alone is NOT enough)", async () => {
      // This is the central non-regression. A row with publication_state
      // set but without the persisted V2 lock marker MUST remain
      // quarantined under the original Task #754 rules.
      const sessionId = await buildFixture({
        publicationState: "certified",
        withV2LockMarker: false,
        standardOutput: null,
      });

      const res = await supertest(server)
        .get(`/api/public/session/${sessionId}/view`)
        .set("Cookie", adminCookie);

      expect(
        res.status,
        `publicationState alone should NOT trigger the bypass; got ${res.status} body=${JSON.stringify(res.body).slice(0, 300)}`,
      ).toBe(409);
      expect((res.body as { quarantineReason?: string }).quarantineReason).toBe(
        "baseline_missing_unclassified",
      );
    });

    it("(e) V2 lock marker present but publicationState=NULL → 409 (lock marker alone is NOT enough)", async () => {
      const sessionId = await buildFixture({
        publicationState: null,
        withV2LockMarker: true,
        standardOutput: null,
      });

      const res = await supertest(server)
        .get(`/api/public/session/${sessionId}/view`)
        .set("Cookie", adminCookie);

      expect(res.status).toBe(409);
      expect((res.body as { quarantineReason?: string }).quarantineReason).toBe(
        "baseline_missing_unclassified",
      );
    });

    it("(f) advisory publicationState + V2 lock marker + null baseline → 200 (advisory cases also bypass)", async () => {
      // knowledge_gap is in viewableStatuses and outside the
      // sessions_completed_requires_standard_output CHECK constraint,
      // which lets us pin the advisory branch without fighting fixtures.
      const sessionId = await buildFixture({
        publicationState: "advisory",
        withV2LockMarker: true,
        standardOutput: null,
        status: "knowledge_gap",
      });

      const res = await supertest(server)
        .get(`/api/public/session/${sessionId}/view`)
        .set("Cookie", adminCookie);

      expect(res.status).toBe(200);
      const proof = (res.body as { proof?: Record<string, unknown> }).proof;
      expect(proof?.baselineMissing).toBeTruthy();
      expect(
        (proof?.baselineMissing as Record<string, unknown>)?.publicationState,
      ).toBe("advisory");
    });

    // NOTE: a /view-side withheld case would also be valuable, but the
    // current /view handler at routes.ts:15824 uses a dynamic
    // `require("@shared/publication-contract")` inside the withheld
    // formatting branch that does not resolve under the integration
    // vitest CJS-shim. That is a pre-existing issue in untouched code and
    // outside Task #1066's scope. Withheld bypass semantics are pinned
    // in two other places: (1) the unit suite covers the strict-AND
    // helper for all four V2 publication states including withheld; and
    // (2) the /status withheld integration case below pins the live
    // bypass at the route layer.
  });

  // ─────────────────────────────────────────────────────────────────────
  // /api/public/status/:id  — same bypass semantics, but the status
  // endpoint has no proof block to surface advisories on, so we only
  // assert that the 409 quarantine no longer fires.
  // ─────────────────────────────────────────────────────────────────────
  describe("GET /api/public/status/:id", () => {
    it("V2 session with standardOutput=NULL → 200 (not 409)", async () => {
      const sessionId = await buildFixture({
        publicationState: "certified",
        withV2LockMarker: true,
        standardOutput: null,
      });

      const res = await supertest(server)
        .get(`/api/public/status/${sessionId}`)
        .set("Cookie", publicSessionCookie);

      expect(
        res.status,
        `status returned non-200: body=${JSON.stringify(res.body).slice(0, 400)}`,
      ).toBe(200);
      // Sanity: the response should NOT carry the quarantine envelope.
      expect((res.body as { quarantineReason?: string }).quarantineReason).toBeUndefined();
    });

    it("Legacy session with standardOutput=NULL + no V2 marker → 409 quarantine still fires", async () => {
      const sessionId = await buildFixture({
        publicationState: null,
        withV2LockMarker: false,
        standardOutput: null,
      });

      const res = await supertest(server)
        .get(`/api/public/status/${sessionId}`)
        .set("Cookie", publicSessionCookie);

      expect(res.status).toBe(409);
      expect((res.body as { quarantineReason?: string }).quarantineReason).toBe(
        "baseline_missing_unclassified",
      );
    });

    it("publicationState='certified' but NO V2 lock marker → 409 (publicationState alone NOT enough)", async () => {
      const sessionId = await buildFixture({
        publicationState: "certified",
        withV2LockMarker: false,
        standardOutput: null,
      });

      const res = await supertest(server)
        .get(`/api/public/status/${sessionId}`)
        .set("Cookie", publicSessionCookie);

      expect(res.status).toBe(409);
      expect((res.body as { quarantineReason?: string }).quarantineReason).toBe(
        "baseline_missing_unclassified",
      );
    });

    it("publicationState='withheld' + V2 lock marker → 200 (withheld is a V2 terminal state)", async () => {
      const sessionId = await buildFixture({
        publicationState: "withheld",
        withV2LockMarker: true,
        standardOutput: null,
      });

      const res = await supertest(server)
        .get(`/api/public/status/${sessionId}`)
        .set("Cookie", publicSessionCookie);

      expect(res.status).toBe(200);
      expect((res.body as { quarantineReason?: string }).quarantineReason).toBeUndefined();
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // V2 flag OFF — mutual-exclusion invariant pinned end-to-end. Even if
  // a row carries the V2 lock marker AND a V2 publicationState (which
  // would normally bypass), the quarantine MUST still fire when the
  // runtime flag is off. This protects the legacy/V2 mutual-exclusion
  // contract from a future regression where someone "softens" the
  // bypass to ignore the flag.
  // ─────────────────────────────────────────────────────────────────────
  describe("V2 flag OFF (mutual-exclusion invariant)", () => {
    it("/view: lock+publicationState present but V2 flag OFF → 409 still fires", async () => {
      const sessionId = await buildFixture({
        publicationState: "certified",
        withV2LockMarker: true,
        standardOutput: null,
      });

      __setTerminalOutcomeV2FlagForTests(false);
      try {
        const res = await supertest(server)
          .get(`/api/public/session/${sessionId}/view`)
          .set("Cookie", adminCookie);

        expect(res.status).toBe(409);
        expect(
          (res.body as { quarantineReason?: string }).quarantineReason,
        ).toBe("baseline_missing_unclassified");
      } finally {
        __setTerminalOutcomeV2FlagForTests(true);
      }
    });

    it("/status: lock+publicationState present but V2 flag OFF → 409 still fires", async () => {
      const sessionId = await buildFixture({
        publicationState: "certified",
        withV2LockMarker: true,
        standardOutput: null,
      });

      __setTerminalOutcomeV2FlagForTests(false);
      try {
        const res = await supertest(server)
          .get(`/api/public/status/${sessionId}`)
          .set("Cookie", publicSessionCookie);

        expect(res.status).toBe(409);
        expect(
          (res.body as { quarantineReason?: string }).quarantineReason,
        ).toBe("baseline_missing_unclassified");
      } finally {
        __setTerminalOutcomeV2FlagForTests(true);
      }
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Audit-log emission contract — locks the symmetric predicate that
  // BOTH /view and /status emit the `baseline_quarantine_v2_bypass`
  // observability row exactly when the bypass prevented a Task #754
  // quarantine on a genuinely unclassified missing baseline. A row with
  // an acknowledged-absence baselineSourceType (e.g. "unavailable") is
  // NOT a bypass-prevented event — the original guard's acknowledged-
  // absence exclusion handles it — so neither endpoint must log there.
  // This sub-suite is the regression for an earlier predicate drift
  // where /status used `!persistedBaselineSourceType` while /view used
  // the acknowledged-absence Set check.
  // ─────────────────────────────────────────────────────────────────────
  describe("audit-log emission (baseline_quarantine_v2_bypass)", () => {
    it("/view: bypass + missing baseline + no acknowledged absence → emits exactly one audit row", async () => {
      const sessionId = await buildFixture({
        publicationState: "certified",
        withV2LockMarker: true,
        standardOutput: null,
      });

      const res = await supertest(server)
        .get(`/api/public/session/${sessionId}/view`)
        .set("Cookie", adminCookie);

      expect(res.status).toBe(200);
      expect(await countBypassAuditRows(sessionId, "view")).toBe(1);
    });

    it("/view: bypass + standardOutput present → does NOT emit an audit row", async () => {
      const sessionId = await buildFixture({
        publicationState: "certified",
        withV2LockMarker: true,
        standardOutput: VALID_BASELINE,
      });

      const res = await supertest(server)
        .get(`/api/public/session/${sessionId}/view`)
        .set("Cookie", adminCookie);

      expect(res.status).toBe(200);
      expect(await countBypassAuditRows(sessionId, "view")).toBe(0);
    });

    it("/view: bypass + missing baseline + acknowledged absence (unavailable) → does NOT emit an audit row", async () => {
      const sessionId = await buildFixture({
        publicationState: "certified",
        withV2LockMarker: true,
        standardOutput: null,
        baselineSourceType: "unavailable",
      });

      const res = await supertest(server)
        .get(`/api/public/session/${sessionId}/view`)
        .set("Cookie", adminCookie);

      expect(res.status).toBe(200);
      expect(await countBypassAuditRows(sessionId, "view")).toBe(0);
    });

    it("/status: bypass + missing baseline + no acknowledged absence → emits exactly one audit row", async () => {
      const sessionId = await buildFixture({
        publicationState: "certified",
        withV2LockMarker: true,
        standardOutput: null,
      });

      const res = await supertest(server)
        .get(`/api/public/status/${sessionId}`)
        .set("Cookie", publicSessionCookie);

      expect(res.status).toBe(200);
      expect(await countBypassAuditRows(sessionId, "status")).toBe(1);
    });

    it("/status: bypass + missing baseline + acknowledged absence (unavailable) → does NOT emit an audit row", async () => {
      // This is the central /status ↔ /view symmetry assertion. Before
      // the predicate alignment, /status used `!persistedBaselineSourceType`
      // and would (incorrectly) emit an audit row even when the original
      // Task #754 guard's acknowledged-absence exclusion would have let
      // the request through without a bypass at all.
      const sessionId = await buildFixture({
        publicationState: "certified",
        withV2LockMarker: true,
        standardOutput: null,
        baselineSourceType: "unavailable",
      });

      const res = await supertest(server)
        .get(`/api/public/status/${sessionId}`)
        .set("Cookie", publicSessionCookie);

      expect(res.status).toBe(200);
      expect(await countBypassAuditRows(sessionId, "status")).toBe(0);
    });
  });
});
