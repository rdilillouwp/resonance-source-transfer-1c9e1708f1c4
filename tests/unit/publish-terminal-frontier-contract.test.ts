/**
 * B-2 / B-3 structural contract tests — terminal execution frontier.
 *
 * These tests do NOT exercise runtime behaviour; they inspect the source text
 * of key runtime files to confirm that the publish-blocker repair patch landed
 * the required structural invariants in the correct positions and relationships.
 *
 * Each assertion is a proxy for a class of live-session misbehaviours that
 * were captured during the post-QA audit (task #2762).
 */

import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";

const root = path.resolve(__dirname, "../..");

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

const finalization = read("server/lib/runtime/finalization-gate.ts");
const routes = read("server/routes.ts");
const phaseController = read("server/lib/runtime/phase-controller.ts");
const transitions = read("server/lib/runtime/session-state-transitions.ts");
const phase9b = read("server/lib/runtime/executors/phase-9b-executor.ts");

// ─── Finalization gate ────────────────────────────────────────────────────────

describe("finalization-gate — acquireCanonicalTerminalLock helper", () => {
  it("helper exists before persistCanonicalTerminalState", () => {
    const helperStart = finalization.indexOf("async function acquireCanonicalTerminalLock");
    const exportStart = finalization.indexOf("export async function persistCanonicalTerminalState");
    expect(helperStart).toBeGreaterThanOrEqual(0);
    expect(exportStart).toBeGreaterThan(helperStart);
  });

  it("persists the terminal lock before signalling execution abort", () => {
    const helperStart = finalization.indexOf("async function acquireCanonicalTerminalLock");
    const helperEnd = finalization.indexOf(
      "export async function persistCanonicalTerminalState",
      helperStart,
    );
    const helper = finalization.slice(helperStart, helperEnd);

    const lockWrite = helper.indexOf("terminalStateLocked: true");
    const abortCall = helper.indexOf("abortSessionExecution(sessionId");
    const audit = helper.indexOf('action: "canonical_terminal_lock_acquired"');

    expect(lockWrite).toBeGreaterThanOrEqual(0);
    expect(abortCall).toBeGreaterThan(lockWrite);
    expect(audit).toBeGreaterThan(abortCall);
  });

  it("routes every canonical finalization lock path through the shared helper", () => {
    const matches = finalization.match(/await acquireCanonicalTerminalLock\(/g) ?? [];
    expect(matches).toHaveLength(3);
  });

  it("returns early when the terminal-write was skipped (race-lost)", () => {
    const skipped = finalization.indexOf("if (_persistResult.skipped === true)");
    const v2Lock = finalization.indexOf("await acquireCanonicalTerminalLock(", skipped);

    expect(skipped).toBeGreaterThanOrEqual(0);
    expect(v2Lock).toBeGreaterThan(skipped);

    const between = finalization.slice(skipped, v2Lock);
    expect(between).toContain("return {");
    expect(between).not.toContain("abortSessionExecution(");
  });
});

// ─── routes.ts — post-loop terminal-lock guard ────────────────────────────────

describe("routes.ts — terminalLockStoppedExecution guard", () => {
  it("declares terminalLockStoppedExecution flag", () => {
    expect(routes).toContain("terminalLockStoppedExecution = true");
  });

  it("checks isCanonicalTerminalLockAbort on the session signal reason", () => {
    expect(routes).toContain("isCanonicalTerminalLockAbort(sessionAbort.signal.reason)");
  });

  it("checks currentAI.terminalStateLocked before flagging", () => {
    expect(routes).toContain("currentAI.terminalStateLocked === true");
  });

  it("places post-loop guard before timedOutPhases summary", () => {
    const postLoopGuard = routes.indexOf("if (terminalLockStoppedExecution)");
    const timeoutSummary = routes.indexOf("if (timedOutPhases.length > 0)", postLoopGuard);

    expect(postLoopGuard).toBeGreaterThanOrEqual(0);
    expect(timeoutSummary).toBeGreaterThan(postLoopGuard);

    const between = routes.slice(postLoopGuard, timeoutSummary);
    expect(between).toContain("return;");
  });
});

// ─── routes.ts — ghost watchdog B-3 ownership ────────────────────────────────

describe("routes.ts — ghost watchdog ownership checks", () => {
  it("re-reads each candidate before mutation", () => {
    expect(routes).toContain("const freshSession = await storage.getSession(s.id)");
  });

  it("emits stale-skipped audit when candidate has terminal lock", () => {
    const freshRead = routes.indexOf("const freshSession = await storage.getSession(s.id)");
    expect(routes.indexOf('action: "ghost_candidate_stale_skipped"', freshRead)).toBeGreaterThan(
      freshRead,
    );
  });

  it("names ghost terminal transition ghostTransition for ownership check", () => {
    expect(routes).toContain("const ghostTransition = await failSession");
  });

  it("guards credit restoration behind ghostTransition.applied (two sites)", () => {
    const matches = routes.match(/if \(!ghostTransition\.applied\)/g) ?? [];
    expect(matches).toHaveLength(2);
  });
});

// ─── routes.ts — stuck-watchdog escalation B-2 ordering ───────────────────────

describe("routes.ts — stuck-watchdog escalation durability ordering (B-2)", () => {
  // Anchor: the escalation claim is atomically acquired via the shared helper,
  // which replaced the earlier ensureCanonicalTerminalClosure + abortSessionExecution
  // pattern. The helper encapsulates the durable write AND the abort broadcast in
  // the correct order so neither can be omitted or reordered.
  const claimMarker = "const _escalationClaim = await ensureStaleWatchdogTerminalClosure";
  const resultMarker = "_escalationClosureResult";
  const blockStart = routes.indexOf(claimMarker);

  // Upper bound: stuckEscalationEmailClaimed follows the terminalClosurePersisted
  // field inside the stuck_session_escalated_fail audit details. Using the email
  // const as the anchor captures the full details object (including the persisted field).
  const blockEnd = routes.indexOf("stuckEscalationEmailClaimed", blockStart);
  const escalationBlock =
    blockStart >= 0 && blockEnd > blockStart
      ? routes.slice(blockStart, blockEnd)
      : "";

  it("escalation claim uses ensureStaleWatchdogTerminalClosure (durable write + abort encapsulated)", () => {
    expect(
      blockStart,
      "escalation block must use ensureStaleWatchdogTerminalClosure for the atomic closure",
    ).toBeGreaterThanOrEqual(0);
  });

  it("escalation only proceeds after the claimed closure is durably terminalized", () => {
    expect(
      escalationBlock,
      "escalation block must guard on _escalationClaim.terminalized before proceeding",
    ).toContain("if (!_escalationClaim.terminalized) continue");
  });

  it("escalation closure result is captured and its persisted flag surfaced in the audit", () => {
    expect(
      escalationBlock,
      "escalation block must capture _escalationClosureResult from _escalationClaim.closure",
    ).toContain(`const ${resultMarker}`);
    expect(
      escalationBlock,
      "escalation block must surface _escalationClosureResult?.persisted in the audit details",
    ).toContain(`${resultMarker}?.persisted`);
  });

  it("no abortSessionExecution appears in escalation block (abort now inside helper)", () => {
    // The helper encapsulates the abort broadcast so there must be no raw
    // abortSessionExecution call at the call site — that would be a double-abort.
    expect(
      escalationBlock,
    ).not.toContain("abortSessionExecution(s.id");
  });
});

// ─── phase-controller.ts — terminal status guards ────────────────────────────

describe("phase-controller.ts — terminal status guards", () => {
  it("checks pcSessionAI.terminalStateLocked before isTerminalSessionStatus", () => {
    const lockGuard = phaseController.indexOf("if (pcSessionAI.terminalStateLocked === true)");
    const statusGuard = phaseController.indexOf("if (isTerminalSessionStatus(session.status))");
    const phaseExecution = phaseController.indexOf("executePhase", statusGuard);

    expect(lockGuard).toBeGreaterThanOrEqual(0);
    expect(statusGuard).toBeGreaterThan(lockGuard);
    expect(phaseExecution).toBeGreaterThan(statusGuard);
  });
});

// ─── session-state-transitions.ts — applied + disposition ────────────────────

describe("session-state-transitions.ts — TerminalTransitionResult", () => {
  it("exposes applied boolean on the result type", () => {
    expect(transitions).toContain("applied: boolean");
  });

  it("exposes disposition union on the result type", () => {
    expect(transitions).toContain('disposition: "claim_denied"');
  });

  it("returns early with skipped disposition on race-lost write", () => {
    // The V2 wrappers check _r.skipped (the result from v2RouteTerminal).
    // The finalization-gate checks _persistResult.skipped === true at the gate level.
    expect(transitions).toContain("if (_r.skipped)");
  });
});

// ─── routes.ts — admin force-fail durability ordering ────────────────────────

describe("routes.ts — admin force-fail durability ordering (B-2)", () => {
  // Extract the force-fail handler body for scoped assertions.
  const ffMarker = 'app.post("/api/admin/sessions/:id/force-fail"';
  const ffStart = routes.indexOf(ffMarker);
  const ffEnd = routes.indexOf("\n  app.", ffStart + ffMarker.length);
  const ffBlock =
    ffStart >= 0 && ffEnd > ffStart ? routes.slice(ffStart, ffEnd) : routes;

  it("force-fail handler exists in routes.ts", () => {
    expect(ffStart).toBeGreaterThanOrEqual(0);
  });

  it("abortSessionExecution in legacy else-branch appears only after failSession (post-persistence ordering)", () => {
    const elseIdx = ffBlock.indexOf("} else {");
    expect(elseIdx).toBeGreaterThanOrEqual(0);
    const elseBranch = ffBlock.slice(elseIdx);
    const failSessionPos = elseBranch.indexOf("await failSession(");
    const abortPos = elseBranch.indexOf("abortSessionExecution(sessionId");
    expect(failSessionPos).toBeGreaterThanOrEqual(0);
    // abort MUST follow the durable write — never precede it
    expect(abortPos).toBeGreaterThan(failSessionPos);
  });

  it("no standalone abortSessionExecution in the handler preamble (before the persistence branch)", () => {
    // The first abortSessionExecution in the handler body must come AFTER the
    // persistence-branch decision (isTerminalOutcomeV2Enabled), not in the
    // preamble that runs before any write.
    const firstAbort = ffBlock.indexOf("abortSessionExecution(sessionId");
    const branchDecision = ffBlock.indexOf("if (isTerminalOutcomeV2Enabled()");
    if (firstAbort >= 0 && branchDecision >= 0) {
      expect(firstAbort).toBeGreaterThan(branchDecision);
    }
  });
});

// ─── canonical-publication-decision.ts — live RCP path wiring (B-2763) ───────

describe("canonical-publication-decision.ts — resolveRcpSynthState wired into live RCP path", () => {
  const cpa = read("server/lib/runtime/terminal-outcome/canonical-publication-decision.ts");

  // Find the live runCanonicalPublicationForSession function body.
  const rcpStart = cpa.indexOf("async function runCanonicalPublicationForSession(");
  const rcpBlock = rcpStart >= 0 ? cpa.slice(rcpStart, rcpStart + 8000) : "";

  it("runCanonicalPublicationForSession exists in CPA file", () => {
    expect(rcpStart).toBeGreaterThanOrEqual(0);
  });

  it("live RCP path reads session adaptiveIntelligence into _rcpSessionAI", () => {
    expect(rcpBlock).toContain("_rcpSessionAI");
  });

  it("live RCP path calls _isTrustedCompletionMetadata on session AI (not body presence)", () => {
    expect(rcpBlock).toContain("_isTrustedCompletionMetadata(_rcpSessionAI)");
  });

  it("live RCP path computes _rcpSynthState via resolveRcpSynthState (not inline ternary)", () => {
    expect(rcpBlock).toContain("resolveRcpSynthState(");
    // Must NOT use the old body-presence-only inference
    expect(rcpBlock).not.toContain("_rcpHasSynthesizedOutput\n      ? \"completed\"");
  });

  it("live RCP path passes _rcpMetadataTrusted as third arg to resolveRcpSynthState", () => {
    expect(rcpBlock).toContain("_rcpMetadataTrusted,");
  });

  it("audit event guard requires metadata trusted in addition to body + attempted", () => {
    // The old guard was just `_rcpHasSynthesizedOutput && evidence.synthesisState !== "completed"`.
    // The fixed guard additionally requires synthesisAttempted AND metadata trusted.
    expect(rcpBlock).toContain("_rcpHasSynthesizedOutput && evidence.synthesisAttempted === true && _rcpMetadataTrusted");
  });
});

// ─── phase-9b-executor.ts — cancellation vs timeout ──────────────────────────

describe("phase-9b-executor.ts — cancellation / timeout discrimination", () => {
  it("declares Phase9BExternalCancellationError class", () => {
    expect(phase9b).toContain("class Phase9BExternalCancellationError");
  });

  it("uses separate timedOut and externallyCancelled flags", () => {
    expect(phase9b).toContain("let timedOut = false");
    expect(phase9b).toContain("let externallyCancelled = false");
  });

  it("uses interruptible backoff via waitForPhase9BBackoff", () => {
    // backoffMs = 1000 * (attempt + 1) is computed before the call; the call
    // passes the variable name along with the signal.
    expect(phase9b).toContain("waitForPhase9BBackoff(backoffMs, externalSignal");
  });
});
