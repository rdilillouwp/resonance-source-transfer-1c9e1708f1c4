/**
 * Contract (Task #820): the HTTP surface of `/api/sessions/:id/public-response`
 * must return a clean `{ publicResponse: PublicResponse }` envelope whose
 * shape (mode, posture, no banned content) matches what the live
 * orchestrator + assembler stack produces from the same persisted
 * session row.
 *
 * The orchestrator + assembler are already unit-tested and end-to-end
 * tested at the helper layer (tasks #773 / #816 / #817). What was missing
 * was a contracts-suite test that pinned the *route handler* itself —
 * the auth guard, ownership check, the
 * `session.adaptiveIntelligence` -> `buildPublicResponseForSession`
 * field mapping, and the final `{ publicResponse }` response wrapping.
 * Without this guard, a refactor of the route handler could silently
 * regress the new path while every orchestrator/unit test stays green.
 *
 * This test invokes the *real* registered route via `registerRoutes` +
 * supertest — no in-test handler mirror — and seeds real DB rows so the
 * production code path under test is exactly the one a live request
 * traverses. It runs against the dev/test database (the same DB the
 * integration suites use).
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import { createServer, type Server } from "http";
import supertest from "supertest";
import { inArray } from "drizzle-orm";

import { registerRoutes, seedDatabase } from "../../server/routes";
import { db } from "../../server/db";
import { storage } from "../../server/storage";
import {
  sessions,
  userSessions,
  inviteCodes,
  auditLogs,
  protocols,
} from "@shared/schema";
import { __resetFeatureFlagCacheForTests } from "../../server/lib/runtime/feature-flags";
import {
  buildInternalAssessment,
} from "../../server/lib/runtime/output/assessment-orchestrator";
import {
  assemblePublicResponseUnflagged,
  makePublicationAuthority,
} from "../../server/lib/runtime/output/public-response-assembler";
import { truthIntegrityGate } from "@shared/truth-integrity";
import { CANNED_NO_USABLE_ANSWER_LEAD } from "@shared/source-precedence";
import { buildWithheldFinalAnswer } from "@shared/terminal-outcome";
import {
  containsBannedLanguage,
  containsNakedEstimate,
  repairNakedEstimates,
} from "../../server/lib/runtime/output/banned-language-filter";
import { BANNED_PUBLIC_LANGUAGE } from "../../client/src/lib/banned-public-language";
import type { PublicResponse } from "@shared/canonical-types";

// ── Seed bookkeeping ────────────────────────────────────────────────────────
// We track every row we insert so afterAll can clean them up even if the
// test suite is re-run repeatedly against the dev DB.
let server: Server;

const inviteCodeIds: number[] = [];
const ownedSessionIds: number[] = [];
const userSessionIds: number[] = [];

let ownerToken = "";
let nonOwnerToken = "";
let honestSessionId = 0;
let qualifiedSessionId = 0;

const HONEST_PROMPT = "Help me decide.";
const HONEST_AI = {
  groundingCoverageRatio: 0.0,
  strongGroundingRatio: 0.0,
  verificationFailures: 0,
  criticalUnverified: 0,
  contradictionSeverity: "none" as const,
  missingCriticalInputs: [
    "the decision you are asking about",
    "the options under consideration",
    "the criteria you would use to choose",
  ],
  conclusionStability: "unstable" as const,
};

const QUALIFIED_PROMPT =
  "Maximize growth without hiring anyone or any marketing spend — give me the plan.";
const QUALIFIED_AI = {
  groundingCoverageRatio: 0.5,
  strongGroundingRatio: 0.3,
  verificationFailures: 0,
  criticalUnverified: 1,
  contradictionSeverity: "minor" as const,
  missingCriticalInputs: ["current revenue base", "channels already running"],
  conclusionStability: "stable" as const,
};
// stripInternalCritique enforces a >=100 char floor on synthesizedOutput
// updates via storage; we write directly with drizzle so the exact draft
// string we want is what lands in the row.
const QUALIFIED_DRAFT =
  "A plausible draft answer the orchestrator would route through the qualified band for end-to-end contract verification of the public-response envelope.";

beforeAll(async () => {
  process.env.PUBLIC_RESPONSE_V2 = "1";
  __resetFeatureFlagCacheForTests();

  // Stand up the production app.
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "15mb" }));
  app.use(express.urlencoded({ extended: false }));
  const httpServer = createServer(app);
  await registerRoutes(httpServer, app);

  // Make sure a base protocol row exists — registerRoutes does NOT seed
  // it (boot hygiene moved that to server/index.ts), but sessions.protocolId
  // is NOT NULL so we need a real id to attach to.
  await seedDatabase();
  const [protocol] = await db.select().from(protocols).limit(1);
  if (!protocol) throw new Error("seedDatabase did not produce a protocol row");
  const protocolId = protocol.id;

  await new Promise<void>((resolve) => {
    server = httpServer.listen(0, () => resolve());
  });

  // ── Seed: two invites + two user-session tokens (owner + non-owner). ────
  // Two distinct invites because redeeming the same invite twice returns
  // the existing un-run user session (i.e. the same token).
  const stamp = Date.now();
  const ownerInvite = await storage.createInviteCode(`task-820-owner-${stamp}`, 1);
  inviteCodeIds.push(ownerInvite.id);
  const nonOwnerInvite = await storage.createInviteCode(`task-820-other-${stamp}`, 1);
  inviteCodeIds.push(nonOwnerInvite.id);

  const ownerRedeem = await storage.redeemInviteCode(ownerInvite.code);
  if (!ownerRedeem || !ownerRedeem.token) {
    throw new Error("Failed to redeem invite code for owner token");
  }
  ownerToken = ownerRedeem.token;

  const nonOwnerRedeem = await storage.redeemInviteCode(nonOwnerInvite.code);
  if (!nonOwnerRedeem || !nonOwnerRedeem.token) {
    throw new Error("Failed to redeem invite code for non-owner token");
  }
  nonOwnerToken = nonOwnerRedeem.token;
  if (ownerToken === nonOwnerToken) {
    throw new Error("Owner and non-owner tokens must differ");
  }

  const ownerUserSession = await storage.getUserSessionByToken(ownerToken);
  const nonOwnerUserSession = await storage.getUserSessionByToken(nonOwnerToken);
  if (!ownerUserSession || !nonOwnerUserSession) {
    throw new Error("User session rows missing after redeem");
  }
  userSessionIds.push(ownerUserSession.id, nonOwnerUserSession.id);

  // ── Seed: two persisted sessions linked to the OWNER user-session row. ──
  const [honest] = await db
    .insert(sessions)
    .values({
      protocolId,
      provider: "openai",
      status: "completed",
      // Migration 0057: terminal sessions must have non-null publication_state.
      // This fixture is a knowledge-gap / withheld outcome.
      publicationState: "withheld",
      currentPhaseIndex: 0,
      userSessionId: ownerUserSession.id,
      adaptiveIntelligence: HONEST_AI,
      synthesizedOutput: null, // honest_failure path passes null draft
      hasUserInput: true,
      verificationId: `t820-honest-${Date.now()}`,
      finalStatus: "knowledge_gap",
      outputStatus: "withheld",
    })
    .returning();
  honestSessionId = honest.id;
  ownedSessionIds.push(honest.id);

  await db.insert(auditLogs).values({
    sessionId: honest.id,
    action: "session_input",
    prompt: HONEST_PROMPT,
    details: { prompt: HONEST_PROMPT },
  });

  const [qualified] = await db
    .insert(sessions)
    .values({
      protocolId,
      provider: "openai",
      status: "completed",
      // Migration 0057: terminal sessions must have non-null publication_state.
      // This fixture is a qualified / delivered outcome.
      publicationState: "certified",
      currentPhaseIndex: 0,
      userSessionId: ownerUserSession.id,
      adaptiveIntelligence: QUALIFIED_AI,
      synthesizedOutput: QUALIFIED_DRAFT,
      standardOutput: QUALIFIED_DRAFT,
      hasUserInput: true,
      verificationId: `t820-qualified-${Date.now()}`,
      // Task #1140: leave finalStatus as a non-canonical value so that
      // extractCanonicalPublicationState returns null → modeState:null →
      // assessment-driven mode ("qualified" → "useful_but_conditional").
      // BUG-004: authority is now built from session.publicationState ("certified")
      // → bodyPermission:"full", so the answer is not suppressed even though
      // modeState is null. Mode and body-permission are separated via modeState.
      finalStatus: "in_progress",
      outputStatus: "delivered",
    })
    .returning();
  qualifiedSessionId = qualified.id;
  ownedSessionIds.push(qualified.id);

  await db.insert(auditLogs).values({
    sessionId: qualified.id,
    action: "session_input",
    prompt: QUALIFIED_PROMPT,
    details: { prompt: QUALIFIED_PROMPT },
  });
}, 60000);

afterAll(async () => {
  delete process.env.PUBLIC_RESPONSE_V2;
  __resetFeatureFlagCacheForTests();

  // Best-effort cleanup. Order matters: audit logs -> sessions -> user
  // sessions -> invite. Each guarded so a partial failure still tries the
  // rest.
  try {
    if (ownedSessionIds.length > 0) {
      await db.delete(auditLogs).where(inArray(auditLogs.sessionId, ownedSessionIds));
      await db.delete(sessions).where(inArray(sessions.id, ownedSessionIds));
    }
    if (userSessionIds.length > 0) {
      await db.delete(userSessions).where(inArray(userSessions.id, userSessionIds));
    }
    if (inviteCodeIds.length > 0) {
      await db.delete(inviteCodes).where(inArray(inviteCodes.id, inviteCodeIds));
    }
  } catch (err) {
    // surfaced as console output but not allowed to fail teardown
    console.error("[task-820 cleanup] failed:", err);
  }

  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  // Intentionally do NOT close the shared `pool` here — other suites in
  // the same worker still need it.
}, 30000);

// ── Helpers ─────────────────────────────────────────────────────────────────

function expectedPublicResponse(
  prompt: string,
  ai: Record<string, unknown>,
  draft: string | null,
  /** BUG-004: authority must match what the route will pass to the assembler.
   *  Defaults to advisory for backwards compat; callers should pass the
   *  exact authority the route constructs from the session's publicationState. */
  authority: ReturnType<typeof makePublicationAuthority> = makePublicationAuthority("advisory", null),
): PublicResponse {
  const assessment = buildInternalAssessment({
    prompt,
    adaptiveIntelligence: ai,
  });
  // Mirror the route's truth-integrity gate (Task #1149 / Task #1153)
  // so the contract test compares apples-to-apples. The gate is now
  // called directly (Task #1153 deleted the legacy
  // `truthIntegrityGateWithLegacySource` wrapper) and the WITHHOLD
  // body emerges via normal assembler serialization — the
  // `honest-failure-generator` honors the synthesized-answer slot,
  // so no post-assembly overlay is required here either.
  // Task #1215 (F-002 — Baseline Authority Lock): the gate's input
  // shape no longer accepts a `baseline` slot. The contract harness
  // mirrors the production call site (`public-response-for-session.ts`)
  // which now feeds the gate only `synth` + `advisoryRecovery`.
  const gateResult = truthIntegrityGate({
    synth: draft,
    advisoryRecovery: null,
    validatorOptions: {
      bannedLanguagePredicate: containsBannedLanguage,
      nakedEstimateRepair: (s: string) => repairNakedEstimates(s).text,
      nakedEstimatePredicate: containsNakedEstimate,
    },
  });
  const tiMeta = gateResult.metadata;
  const chosenBody = gateResult.body;
  // Task #1253 — mirror the route's confidence-resolution wiring so
  // the contract drift guard compares apples-to-apples. The route
  // (public-response-for-session.ts) prefers ai.finalPublicAnswer as
  // the canonical authority and falls back to chosenBody.
  const lockedFinalPublicAnswer =
    typeof ai.finalPublicAnswer === "string" && (ai.finalPublicAnswer as string).length > 0
      ? (ai.finalPublicAnswer as string)
      : (chosenBody ?? null);
  const response = assemblePublicResponseUnflagged(assessment, chosenBody, authority, {
    truthIntegrity: {
      postureCeiling: gateResult.posture,
      confidenceTier: gateResult.confidence,
      metadata: tiMeta,
    },
    confidenceResolution: {
      canonicalFinalAnswer: lockedFinalPublicAnswer,
      publicationState: null,
      publicationReasonCode: null,
      finalPublicAnswerSource: tiMeta.chosenSource,
      confidenceScore:
        typeof tiMeta.consensusScore === "number" ? tiMeta.consensusScore : null,
      confidenceTier: gateResult.confidence ?? null,
      validationResult: null,
      contradictionBlocked: false,
      refereeBlocking: false,
      certificateFields: null,
      synthesizedOutput: draft,
      protocolOutput: null,
    },
  });
  return response;
}

function flatten(r: PublicResponse): string {
  const parts: string[] = [];
  if (r.answer) parts.push(r.answer);
  parts.push(r.confidenceReason);
  for (const arr of [
    r.whyImLeaningThisWay,
    r.whatWeakensThisAnswer,
    r.whatYouMayBeGettingWrong,
    r.whatWouldChangeThisAnswer,
    r.whatINeedFromYouNext,
  ]) {
    if (arr) parts.push(...arr);
  }
  return parts.join(" \n ");
}

function assertNoBannedLanguage(r: PublicResponse, label: string) {
  const flat = flatten(r);
  for (const re of BANNED_PUBLIC_LANGUAGE) {
    re.lastIndex = 0;
    const m = re.exec(flat);
    expect(
      m,
      `${label}: response contained banned language ${re}: "${m?.[0]}"`,
    ).toBeNull();
  }
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Contract: GET /api/sessions/:id/public-response (Task #820)", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const res = await supertest(server).get(
      `/api/sessions/${honestSessionId}/public-response`,
    );
    expect(res.status).toBe(401);
  });

  it("returns 404 when a non-owner token requests another user's session", async () => {
    const res = await supertest(server)
      .get(`/api/sessions/${honestSessionId}/public-response`)
      .set("x-session-token", nonOwnerToken);
    expect(res.status).toBe(404);
  });

  it("returns 404 when the feature flag is OFF (even for the owner)", async () => {
    process.env.PUBLIC_RESPONSE_V2 = "0";
    __resetFeatureFlagCacheForTests();
    try {
      const res = await supertest(server)
        .get(`/api/sessions/${honestSessionId}/public-response`)
        .set("x-session-token", ownerToken);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ message: "Not enabled" });
    } finally {
      process.env.PUBLIC_RESPONSE_V2 = "1";
      __resetFeatureFlagCacheForTests();
    }
  });

  it("honest_failure (owner token): publicResponse matches the orchestrator output", async () => {
    const res = await supertest(server)
      .get(`/api/sessions/${honestSessionId}/public-response`)
      .set("x-session-token", ownerToken);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("publicResponse");
    const pr = res.body.publicResponse as PublicResponse;

    // BUG-004: session.publicationState="withheld", finalStatus="knowledge_gap" (terminal)
    // → extractCanonicalPublicationState returns "withheld" → route passes withheld authority.
    // Helper must use the same authority so the deep-equality check is apples-to-apples.
    const expected = expectedPublicResponse(HONEST_PROMPT, HONEST_AI, null, makePublicationAuthority("withheld", null));

    // Mode/posture contract: low band -> honest_failure -> not_enough_signal.
    expect(pr.confidencePosture).toBe("not_enough_signal");
    expect(expected.confidencePosture).toBe("not_enough_signal");

    // Task #1149 Block F: when the truth-integrity gate withholds,
    // the answer body MUST be exactly the canonical no-usable-answer
    // envelope produced by `buildWithheldFinalAnswer` — the gate is
    // the sole authority for externally visible withhold text. No
    // assembler-generated alternative envelope may be substituted.
    expect(pr.answer).toBeDefined();
    expect(pr.answer).toContain(CANNED_NO_USABLE_ANSWER_LEAD);
    expect(expected.answer).toBe(pr.answer);

    // Field-mapping drift guard: route envelope must equal what the
    // orchestrator + assembler produce directly from the same inputs.
    expect(pr).toEqual(expected);

    assertNoBannedLanguage(pr, "honest_failure response");
  });

  it("withhold path: serialized answer is exactly the gate's canonical envelope", async () => {
    // Block F enforcement (Task #1149) — direct assertion that the
    // exact bytes of the gate's `buildWithheldFinalAnswer` envelope
    // reach the route response. Asserting bytewise equality (not just
    // a "starts with the lead" check) closes the bypass that would
    // otherwise allow the assembler's `honest_failure` generator to
    // construct a different envelope from the assessment payload.
    const res = await supertest(server)
      .get(`/api/sessions/${honestSessionId}/public-response`)
      .set("x-session-token", ownerToken);
    expect(res.status).toBe(200);
    const pr = res.body.publicResponse as PublicResponse;
    // Task #1168 — single canonical withhold envelope. The gate now uses
    // PUBLIC_WITHHELD_ANSWER_PARTS for every withhold body; test against
    // that constant so a future wording change updates one place.
    const { PUBLIC_WITHHELD_ANSWER_PARTS } = await import(
      "@shared/terminal-outcome"
    );
    const canonicalEnvelope = buildWithheldFinalAnswer(
      PUBLIC_WITHHELD_ANSWER_PARTS,
    );
    expect(pr.answer).toBe(canonicalEnvelope);
  });

  it("qualified (owner token): publicResponse matches the orchestrator output", async () => {
    const res = await supertest(server)
      .get(`/api/sessions/${qualifiedSessionId}/public-response`)
      .set("x-session-token", ownerToken);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("publicResponse");
    const pr = res.body.publicResponse as PublicResponse;

    const expected = expectedPublicResponse(
      QUALIFIED_PROMPT,
      QUALIFIED_AI,
      QUALIFIED_DRAFT,
    );

    // Qualified band must NOT collapse to honest_failure when the
    // orchestrator says it shouldn't. Posture must be the qualified one.
    expect(expected.confidencePosture).toBe("useful_but_conditional");
    expect(pr.confidencePosture).toBe("useful_but_conditional");

    // Field-mapping drift guard: full envelope must match.
    expect(pr).toEqual(expected);

    // No banned/internal terminology may leak through the route.
    assertNoBannedLanguage(pr, "qualified response");
  });
});
