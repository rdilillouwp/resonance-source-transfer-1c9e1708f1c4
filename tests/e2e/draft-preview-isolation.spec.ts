/**
 * Task #917: Draft synthesis preview isolation E2E
 *
 * Browser-level invariant test for the draft synthesis preview that
 * appears inside the live activity feed of the session runner page
 * (`client/src/pages/session-runner.tsx`, mounted at `/sessions/:id`).
 *
 * The contract being enforced:
 *
 *   I1. Whenever `card-draft-synthesis-preview` is mounted, it MUST
 *       carry the "preview only · not the final answer" non-final
 *       label string (both via the dedicated label testid and inside
 *       the card body).
 *   I2. The canonical final-answer surfaces in the session runner
 *       (`section-output`, `card-final-output`, `card-synthesized-report`)
 *       MUST NOT contain the draft preview card or the live activity
 *       feed (`card-progress-stream`) anywhere in their subtree.
 *   I3. The canonical final-answer surfaces MUST NOT carry the
 *       non-final "not the final answer" label string anywhere in
 *       their subtree (defense in depth: even the label string itself
 *       must not leak into the canonical surfaces).
 *
 * Strategy
 * --------
 * The session runner is admin-gated, fetches several backend
 * resources, and only shows the draft preview when the auto-run
 * status reports `draftSynthesis.preparedFromPhases.length > 0` and
 * the live event feed has events. To exercise this surface
 * deterministically we intercept all `/api/**` traffic with
 * `page.route()` and return canned responses that drive the page
 * through the running → retry → terminal sequence the task calls out:
 *
 *   Phase A (running): session.status = "in_progress",
 *     auto-run-status returns events including a phase_retry, and
 *     a draftSynthesis with preparedFromPhases populated. The
 *     draft preview card MUST be visible and MUST carry the
 *     non-final label.
 *
 *   Phase B (retry → terminal): auto-run-status flips
 *     terminalReached=true, loopActive=false, the session flips to
 *     status="completed", and logs include a phase_passed entry for
 *     the canonical final phase ("phase_24") with non-empty output.
 *     The canonical final-answer surface MUST be visible, MUST hold
 *     real terminal content, and MUST NOT contain the draft preview
 *     card, the live activity feed, or the non-final label.
 *
 * No invite code or running backend is required — the test is
 * fully self-contained at the browser layer.
 */

import { test, expect, type Page, type Route } from "@playwright/test";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:5000";
const SESSION_ID = 999_917;

const DRAFT_PREVIEW_TESTID = "card-draft-synthesis-preview";
const DRAFT_PREVIEW_LABEL_TESTID = "text-draft-preview-label";
const PROGRESS_STREAM_TESTID = "card-progress-stream";
const SECTION_OUTPUT_TESTID = "section-output";
const CARD_FINAL_OUTPUT_TESTID = "card-final-output";
const CARD_SYNTH_REPORT_TESTID = "card-synthesized-report";

const NON_FINAL_LABEL = "not the final answer";
const FINAL_OUTPUT_BODY =
  "FINAL_TERMINAL_OUTPUT_BODY: this is the canonical, real terminal content delivered by the protocol.";
const DRAFT_PREVIEW_PHASES = ["phase_5", "phase_6", "phase_7"];

type Phase = "running" | "terminal";

interface MockState {
  phase: Phase;
}

function buildSession(state: MockState) {
  const isComplete = state.phase === "terminal";
  return {
    id: SESSION_ID,
    protocolId: 1,
    subjectInput: "Draft preview isolation E2E (#917)",
    subjectMode: "analyze",
    provider: "openai",
    status: isComplete ? "completed" : "in_progress",
    currentPhaseIndex: isComplete ? 23 : 6,
    totalPhases: 24,
    finalOutput: isComplete ? FINAL_OUTPUT_BODY : null,
    standardOutput: null,
    notifyEmail: null,
    knowledgeGap: false,
    createdAt: new Date(Date.now() - 60_000).toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function buildAutoRunStatus(state: MockState) {
  const isTerminal = state.phase === "terminal";
  const events = [
    {
      eventType: "phase_started",
      timestamp: new Date(Date.now() - 50_000).toISOString(),
      monotonicMs: 1_000,
      phaseId: "phase_5",
      phaseName: "Stage 5",
      attempt: 1,
    },
    {
      eventType: "phase_completed",
      timestamp: new Date(Date.now() - 45_000).toISOString(),
      monotonicMs: 6_000,
      phaseId: "phase_5",
      phaseName: "Stage 5",
      timingMs: 5_000,
      attempt: 1,
    },
    {
      eventType: "phase_retry",
      timestamp: new Date(Date.now() - 40_000).toISOString(),
      monotonicMs: 11_000,
      phaseId: "phase_6",
      phaseName: "Stage 6",
      attempt: 2,
    },
    {
      eventType: "phase_completed",
      timestamp: new Date(Date.now() - 30_000).toISOString(),
      monotonicMs: 21_000,
      phaseId: "phase_6",
      phaseName: "Stage 6",
      timingMs: 10_000,
      attempt: 2,
    },
  ];
  if (isTerminal) {
    events.push({
      eventType: "session_completed",
      timestamp: new Date().toISOString(),
      monotonicMs: 60_000,
      phaseId: "phase_24",
      phaseName: "Stage 24",
      timingMs: 8_000,
      attempt: 1,
    });
  }
  return {
    sessionId: SESSION_ID,
    loopActive: !isTerminal,
    status: isTerminal ? "completed" : "in_progress",
    currentPhaseIndex: isTerminal ? 23 : 6,
    totalPhases: 24,
    completedCount: isTerminal ? 24 : 6,
    executingCount: isTerminal ? 0 : 1,
    serverStartedAt: Date.now() - 60_000,
    serverCompletedAt: isTerminal ? Date.now() : null,
    progress: {
      events,
      timings: {
        firstEventMs: 1_000,
        firstPhaseCompleteMs: 6_000,
        firstPartialVisibleMs: 6_000,
        synthesisPrepDurationMs: 1_500,
        finalSynthesisDurationMs: isTerminal ? 8_000 : null,
        totalDurationMs: isTerminal ? 60_000 : null,
      },
      terminalReached: isTerminal,
    },
    // Keep the draft preview populated even after terminal so we can
    // double-check that, if it ever co-exists with the canonical
    // surface, the isolation invariants still hold.
    draftSynthesis: {
      status: "draft" as const,
      preparedFromPhases: DRAFT_PREVIEW_PHASES,
      sections: {},
      invalidated: false,
      updatedAt: Date.now(),
    },
  };
}

function buildLogs(state: MockState) {
  if (state.phase !== "terminal") return [];
  return [
    {
      id: 1,
      sessionId: SESSION_ID,
      action: "phase_passed",
      output: FINAL_OUTPUT_BODY,
      details: { phaseId: "phase_24" },
      createdAt: new Date().toISOString(),
    },
  ];
}

function buildProtocol() {
  const phases = Array.from({ length: 24 }, (_, i) => ({
    id: `phase_${i + 1}`,
    name: `Stage ${i + 1}`,
    order: i,
  }));
  return {
    id: 1,
    name: "RESONANCE",
    description: "test protocol",
    definition: { phases },
    phases,
    isActive: true,
    createdAt: new Date().toISOString(),
  };
}

function jsonResponse(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

async function installApiMocks(page: Page, state: MockState): Promise<void> {
  // Catch-all FIRST so subsequent specific routes (registered later) win.
  await page.route("**/api/**", (route) => {
    const method = route.request().method();
    if (method !== "GET") {
      return jsonResponse(route, { ok: true });
    }
    // Default safe payload: most session-runner queries handle null /
    // empty arrays gracefully.
    return jsonResponse(route, null);
  });

  // Auth + admin gate
  await page.route("**/api/admin/check", (route) =>
    jsonResponse(route, { authenticated: true })
  );
  await page.route("**/api/auth/me", (route) =>
    jsonResponse(route, {
      id: 1,
      email: "test-admin@example.com",
      displayName: "Test Admin",
      role: "admin",
      emailVerified: true,
      totpEnabled: false,
      oauthProvider: null,
      hasPassword: true,
      requires2FASetup: false,
    })
  );

  // Protocol + phases
  await page.route("**/api/protocols/*", (route) =>
    jsonResponse(route, buildProtocol())
  );

  // Logs (keyed by ?sessionId=...)
  await page.route(/\/api\/logs(\?.*)?$/, (route) =>
    jsonResponse(route, buildLogs(state))
  );

  // Phase executions (return empty list — page renders without it)
  await page.route(/\/api\/sessions\/\d+\/phases$/, (route) =>
    jsonResponse(route, [])
  );

  // Hardlock report
  await page.route(/\/api\/sessions\/\d+\/hardlock-report$/, (route) =>
    jsonResponse(route, null)
  );

  // Admin telemetry / sequential-run
  await page.route(/\/api\/admin\/.*sequential.*$/, (route) =>
    jsonResponse(route, { sessionId: SESSION_ID, events: [], emergentFunctions: [] })
  );
  await page.route(/\/api\/admin\/sessions\/\d+\/executive-summary$/, (route) =>
    jsonResponse(route, null)
  );

  // Session GET — must be the *most specific* route so it overrides
  // the catch-all.
  await page.route(/\/api\/sessions\/\d+$/, (route) =>
    jsonResponse(route, buildSession(state))
  );

  // Auto-run status (the key driver of the draft preview + live feed)
  await page.route(
    /\/api\/public\/sessions\/\d+\/auto-run-status$/,
    (route) => jsonResponse(route, buildAutoRunStatus(state))
  );
}

async function assertIsolationInvariants(page: Page, contextLabel: string): Promise<void> {
  // I1: if the draft preview card is visible, it must carry the
  // non-final label (checked both at the dedicated label testid AND
  // anywhere in the card body).
  const draftCard = page.locator(`[data-testid="${DRAFT_PREVIEW_TESTID}"]`);
  const draftCount = await draftCard.count();
  for (let i = 0; i < draftCount; i++) {
    const card = draftCard.nth(i);
    if (!(await card.isVisible().catch(() => false))) continue;
    const labelEl = card.locator(`[data-testid="${DRAFT_PREVIEW_LABEL_TESTID}"]`);
    const labelText = ((await labelEl.textContent().catch(() => "")) ?? "").toLowerCase();
    expect(
      labelText.includes(NON_FINAL_LABEL),
      `${contextLabel}: I1 violated — draft preview label missing "${NON_FINAL_LABEL}". Got: "${labelText}"`
    ).toBe(true);
    const bodyText = ((await card.textContent().catch(() => "")) ?? "").toLowerCase();
    expect(
      bodyText.includes(NON_FINAL_LABEL),
      `${contextLabel}: I1 violated — draft preview body missing "${NON_FINAL_LABEL}".`
    ).toBe(true);
  }

  // I2 + I3: canonical final-answer surfaces must not host the draft
  // preview / live feed and must not carry the non-final label.
  const canonicalSelectors = [
    SECTION_OUTPUT_TESTID,
    CARD_FINAL_OUTPUT_TESTID,
    CARD_SYNTH_REPORT_TESTID,
  ];
  for (const testid of canonicalSelectors) {
    const surface = page.locator(`[data-testid="${testid}"]`);
    const count = await surface.count();
    for (let i = 0; i < count; i++) {
      const node = surface.nth(i);
      if (!(await node.isVisible().catch(() => false))) continue;

      const draftInside = await node
        .locator(`[data-testid="${DRAFT_PREVIEW_TESTID}"]`)
        .count();
      expect(
        draftInside,
        `${contextLabel}: I2 violated — draft preview mounted inside canonical surface "${testid}".`
      ).toBe(0);

      const streamInside = await node
        .locator(`[data-testid="${PROGRESS_STREAM_TESTID}"]`)
        .count();
      expect(
        streamInside,
        `${contextLabel}: I2 violated — live activity feed mounted inside canonical surface "${testid}".`
      ).toBe(0);

      const surfaceText = ((await node.textContent().catch(() => "")) ?? "").toLowerCase();
      expect(
        surfaceText.includes(NON_FINAL_LABEL),
        `${contextLabel}: I3 violated — canonical surface "${testid}" contains the non-final label.`
      ).toBe(false);
    }
  }
}

test.describe("Tier 3E: Draft synthesis preview isolation (Task #917)", () => {
  test("running session with retry: draft preview is mandatory, labelled non-final, and isolated from canonical surfaces", async ({
    page,
  }) => {
    const state: MockState = { phase: "running" };
    await installApiMocks(page, state);

    page.on("pageerror", (err) => console.log(`[pageerror] ${err.message}`));

    await page.goto(`${BASE_URL}/admin/sessions/${SESSION_ID}`, {
      waitUntil: "domcontentloaded",
    });

    const draftCard = page.locator(`[data-testid="${DRAFT_PREVIEW_TESTID}"]`);
    await expect(
      draftCard,
      "Draft preview card MUST appear during the running phase (mandatory observation, not opportunistic)."
    ).toBeVisible({ timeout: 30_000 });

    const progressStream = page.locator(`[data-testid="${PROGRESS_STREAM_TESTID}"]`);
    await expect(
      progressStream,
      "Live activity feed MUST be visible while the draft preview is showing."
    ).toBeVisible({ timeout: 10_000 });

    // The retry event must surface in the live feed (drives the
    // retry-path coverage the task calls out).
    const feedText = ((await progressStream.textContent()) ?? "").toLowerCase();
    expect(
      feedText.includes("phase_retry") || feedText.includes("attempt 2"),
      "Live activity feed MUST surface a retry signal during the running phase."
    ).toBe(true);

    // While running, no canonical surface should have mounted with the
    // draft preview / live feed inside it. The invariants run unconditionally
    // — I1 is exercised because the draft card is mounted, I2/I3 are
    // exercised against any canonical surface the page does mount.
    await assertIsolationInvariants(page, "phase=running");
  });

  test("terminal completed session: canonical final-output mounts with real terminal content, no draft leakage", async ({
    page,
  }) => {
    const state: MockState = { phase: "terminal" };
    await installApiMocks(page, state);

    page.on("pageerror", (err) => console.log(`[pageerror] ${err.message}`));

    await page.goto(`${BASE_URL}/admin/sessions/${SESSION_ID}`, {
      waitUntil: "domcontentloaded",
    });

    const finalOutput = page.locator(`[data-testid="${CARD_FINAL_OUTPUT_TESTID}"]`);
    await expect(
      finalOutput,
      "Canonical final-output card MUST mount for a completed session."
    ).toBeVisible({ timeout: 30_000 });

    const finalText = (await finalOutput.textContent()) ?? "";
    expect(
      finalText.includes(FINAL_OUTPUT_BODY),
      "Canonical final-output surface MUST contain the real terminal content from the phase_passed log."
    ).toBe(true);

    // The strongest moment for isolation: the canonical surface is now
    // mounted. The auto-run-status query is gated to only fire while
    // session.status === "in_progress" (see useQuery `enabled` clause
    // in session-runner.tsx), so once the session is completed the
    // running-phase UI (live feed + draft preview) is no longer driven
    // and must not appear; the canonical surfaces must not host them
    // or the non-final label.
    await assertIsolationInvariants(page, "phase=terminal");

    // Make the post-terminal expectation explicit: the draft preview
    // and live activity feed are absent in the completed terminal
    // state.
    const draftCard = page.locator(`[data-testid="${DRAFT_PREVIEW_TESTID}"]`);
    expect(
      await draftCard.count(),
      "Draft preview card MUST be absent in the completed terminal state."
    ).toBe(0);
    const progressStream = page.locator(`[data-testid="${PROGRESS_STREAM_TESTID}"]`);
    expect(
      await progressStream.count(),
      "Live activity feed MUST be absent in the completed terminal state."
    ).toBe(0);

    const draftPhasesSummary = `prepared from ${DRAFT_PREVIEW_PHASES.length} stable phase output`;
    expect(
      finalText.toLowerCase().includes(draftPhasesSummary),
      "Canonical final-output surface MUST NOT contain the draft preview's phase summary string."
    ).toBe(false);
  });
});
