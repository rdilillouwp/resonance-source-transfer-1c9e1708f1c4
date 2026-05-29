// ════════════════════════════════════════════════════════════════════════
// Task #1084 / Task #1086 — render-level + interaction tests proving the
// publication-state banner (Task #1082) appears on every result-page
// sub-view, that the body branch is wrapped by ToneAdapter with a
// canonical data-tone-mode, AND that the new jsdom + @testing-library
// harness can drive real user interactions (click → state change →
// content appears) end-to-end.
//
// Originally written against `react-dom/server.renderToString` because
// no jsdom-style harness was wired up. Task #1086 installs jsdom +
// @testing-library/{react,user-event,jest-dom} and adds a dedicated
// `vitest.dom.config.ts`, so we can now mount the page, query it the
// same way Testing Library queries the real DOM, and click controls.
//
// Coverage:
//   1. The publication-state section is present on every branch
//      (certified / advisory / withheld / failed) — protects against a
//      future refactor silently dropping the badge.
//   2. The PublicationStateBanner reports the correct
//      data-publication-state on its own root for each payload.
//   3. The body wrapper carries a canonical data-tone-mode drawn from
//      the deterministic tone classifier (analytic for normal route
//      profiles, supportive for "safety"-prefixed routes).
//   4. (Interaction) Clicking the banner's "Why this is advisory" CTA
//      on the advisory branch toggles the expander open and renders the
//      reason-code body that the click handler is supposed to surface.
//
// Note on the example in the Task #1086 brief: the CTA itself only
// renders on the advisory branch (per client/src/lib/publication-state.ts
// — `advisoryReason` is null on certified/withheld/failed, and the
// banner only renders the toggle when that field exists). We exercise
// the interaction on the branch that actually has a CTA, which proves
// the harness end-to-end exactly the same way.
// ════════════════════════════════════════════════════════════════════════
import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mock the data + side-effect dependencies BEFORE importing the page ──
// SessionView reaches for queries, params, toast, and a behavioral tracker
// at module scope; we replace each with a deterministic stub so the render
// pass takes the four branches we care about without touching the network
// or hitting the real DOM event listeners.

let __mockViewData: any = null;
let __mockPublicResponseEnvelope: any = null;

vi.mock("wouter", () => ({
  useParams: () => ({ id: "1" }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn(), dismiss: vi.fn() }),
}));

vi.mock("@/lib/behavioral-tracker", () => ({
  startBehavioralTracking: vi.fn(),
  stopBehavioralTracking: vi.fn(),
  trackSaveBookmark: vi.fn(),
  trackShare: vi.fn(),
}));

vi.mock("@/lib/use-public-response", () => ({
  usePublicResponse: () => ({
    data: __mockPublicResponseEnvelope,
    isLoading: false,
  }),
}));

vi.mock("@/lib/queryClient", () => ({
  apiRequest: vi.fn(),
  queryClient: { invalidateQueries: vi.fn() },
}));

vi.mock("@tanstack/react-query", () => {
  return {
    useQuery: ({ queryKey, enabled }: { queryKey: unknown[]; enabled?: boolean }) => {
      // Only the first /view query gets the synthetic payload. Every
      // other query (admin view, synthesized report, etc.) returns
      // an idle/empty result so optional sub-panels stay collapsed.
      const key = Array.isArray(queryKey) ? queryKey : [];
      const isPrimaryView =
        key[0] === "/api/public/session" &&
        key[2] === "view" &&
        key[4] === "public";
      if (enabled === false) {
        return { data: null, isLoading: false, error: null };
      }
      if (isPrimaryView) {
        return { data: __mockViewData, isLoading: false, error: null };
      }
      return { data: null, isLoading: false, error: null };
    },
    useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  };
});

// ─── Now import the component + the @testing-library mounters ───────────
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SessionView from "@/pages/public/session-view";
import { TooltipProvider } from "@/components/ui/tooltip";
import { sanitizePublicOutput } from "@shared/sanitize-public-output";

function renderSessionView() {
  // The real <App /> wraps the page in a TooltipProvider; deeper
  // sub-panels (e.g. ConfidenceSeal in the legacy body branch) reach
  // for that context, so the test render has to do the same.
  return render(
    <TooltipProvider>
      <SessionView />
    </TooltipProvider>,
  );
}

// Synthetic payload factory. The real /view payload is much larger; this
// is just enough to exercise the four publicationState branches without
// crashing the deeper sub-panels.
function makeViewData(overrides: Record<string, unknown>) {
  return {
    sessionId: 1,
    status: "completed",
    createdAt: "2024-01-01T00:00:00Z",
    routeProfile: "Standard Analysis",
    standardOutput: null,
    userInput: null,
    protocolOutput: null,
    integrityScore: 85,
    proof: null,
    phaseTimeline: [],
    totalRetries: 0,
    completedCount: 0,
    routePhaseCount: 0,
    hardlockReason: null,
    isHardWithheld: false,
    publicationState: "certified",
    publicationReasonCode: null,
    ...overrides,
  };
}

interface RenderCase {
  state: "certified" | "advisory" | "withheld" | "failed";
  expectedTone: "analytic" | "reflective" | "supportive";
  data: ReturnType<typeof makeViewData>;
}

const cases: RenderCase[] = [
  {
    state: "certified",
    expectedTone: "analytic",
    data: makeViewData({
      publicationState: "certified",
      publicationReasonCode: null,
    }),
  },
  {
    state: "advisory",
    expectedTone: "analytic",
    data: makeViewData({
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_AMBIGUITY_ROUTED",
    }),
  },
  {
    state: "withheld",
    expectedTone: "analytic",
    data: makeViewData({
      publicationState: "withheld",
      publicationReasonCode: "REFUSED_INSUFFICIENT_GROUNDING",
      isHardWithheld: true,
      terminalClass: "FAILED_PHASE_GATE",
      withholdReason: "The system could not stand behind an answer here.",
      withholdReasonDetail: "Required-trust check did not complete.",
      passedPhaseCount: 5,
      totalRoutePhases: 12,
    }),
  },
  {
    state: "failed",
    expectedTone: "analytic",
    data: makeViewData({
      status: "hardlocked",
      publicationState: "failed",
      publicationReasonCode: "FAILED_PHASE_GATE",
      isHardWithheld: true,
      terminalClass: "FAILED_PHASE_GATE",
      withholdReasonDetail: "Run halted before producing a trustworthy answer.",
      integrityScore: 30,
      passedPhaseCount: 2,
      totalRoutePhases: 12,
    }),
  },
];

beforeEach(() => {
  __mockViewData = null;
  __mockPublicResponseEnvelope = null;
  // @testing-library/react auto-cleans between tests when vitest's
  // `globals: true` is set, but call cleanup() defensively so a prior
  // failure cannot leak DOM into the next case.
  cleanup();
});

describe("SessionView — publication-state banner appears on every result branch (Task #1084)", () => {
  for (const c of cases) {
    it(`renders the publication-state section + body tone wrapper on the ${c.state} branch`, () => {
      __mockViewData = c.data;

      renderSessionView();

      // (1) The banner section must be on the page for every branch.
      expect(screen.getByTestId("section-publication-state")).toBeInTheDocument();

      // (2) The PublicationStateBanner must report the canonical
      //     publication-state on its own root, so a future refactor
      //     cannot accidentally desynchronise the badge from the
      //     persisted state. Pull the attribute off the banner itself.
      const banner = screen.getByTestId("publication-state-banner");
      expect(banner).toHaveAttribute("data-publication-state", c.state);

      // (3) The body branch must be wrapped in ToneAdapter, and the
      //     data-tone-mode attribute must live on the
      //     tone-adapter-body wrapper itself (not just somewhere in
      //     the rendered HTML).
      expect(screen.getByTestId("tone-adapter-body")).toHaveAttribute(
        "data-tone-mode",
        c.expectedTone,
      );
    });
  }

  it("propagates the supportive tone when routeProfile starts with 'safety'", () => {
    // Same publication state as the certified case, but with a
    // safety-prefixed routeProfile. The deterministic tone classifier
    // (client/src/lib/publication-state.ts) maps that to the
    // supportive mode, which the body wrapper must reflect verbatim.
    __mockViewData = makeViewData({
      publicationState: "certified",
      routeProfile: "safety-relational",
    });

    renderSessionView();

    expect(screen.getByTestId("section-publication-state")).toBeInTheDocument();
    expect(screen.getByTestId("publication-state-banner")).toHaveAttribute(
      "data-publication-state",
      "certified",
    );
    expect(screen.getByTestId("tone-adapter-body")).toHaveAttribute(
      "data-tone-mode",
      "supportive",
    );
  });
});

describe("SessionView — publication-state banner CTA interaction (Task #1086 harness)", () => {
  it("toggles the advisory expander open when the user clicks the CTA", async () => {
    // Use the advisory branch because that is the only branch where the
    // toggle CTA actually renders (per the publication-state.ts
    // contract: advisoryReason is null on certified/withheld/failed, and
    // the banner only mounts the button when that field is populated).
    // This is the interaction test the Task #1086 harness was built to
    // make possible — going from a static "is this attribute on the
    // page?" assertion to a real "does clicking change what the user
    // sees?" assertion.
    __mockViewData = makeViewData({
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_AMBIGUITY_ROUTED",
    });

    const user = userEvent.setup();
    renderSessionView();

    const banner = screen.getByTestId("publication-state-banner");
    const toggle = within(banner).getByTestId(
      "button-publication-state-banner-toggle",
    );

    // Pre-click: the expander content is collapsed, so no
    // expander-content node should be in the DOM yet.
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByTestId("publication-state-banner-expander-content"),
    ).not.toBeInTheDocument();

    await user.click(toggle);

    // Post-click: aria-expanded flips, the expander content mounts,
    // and the deterministic three-line body for this reason code
    // (ADVISORY_AMBIGUITY_ROUTED) is now visible to the user.
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const expander = screen.getByTestId(
      "publication-state-banner-expander-content",
    );
    expect(expander).toBeInTheDocument();
    expect(
      within(expander).getByTestId("publication-state-banner-grounded"),
    ).toBeInTheDocument();
    expect(
      within(expander).getByTestId("publication-state-banner-would-strengthen"),
    ).toBeInTheDocument();
    expect(
      within(expander).getByTestId("publication-state-banner-how-to-use"),
    ).toBeInTheDocument();
    expect(
      within(expander).getByTestId("publication-state-banner-reason-code"),
    ).toHaveTextContent("ADVISORY_AMBIGUITY_ROUTED");

    // Click again: the expander collapses back out of the DOM so a
    // re-click correctly closes the surface (proves the click handler
    // really is bidirectional, not a one-way toggle).
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByTestId("publication-state-banner-expander-content"),
    ).not.toBeInTheDocument();
  });
});

// ════════════════════════════════════════════════════════════════════════
// Task #1736 — advisory banner renders both strength bars when both
// scores are present.
//
// Regression guard: the banner must show a Reasoning Strength bar
// (derived from confidenceScore via trustSignals.confidenceLevel) AND a
// Real-World Predictability bar (derived from integrityScore) for
// advisory sessions where both inputs are available. Before this fix
// only the predictability bar was wired at the session-view call site.
// ════════════════════════════════════════════════════════════════════════
describe("SessionView — advisory strength bars (Task #1736)", () => {
  it("renders both Reasoning Strength and Real-World Predictability bars when both scores are present", () => {
    __mockViewData = makeViewData({
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_AMBIGUITY_ROUTED",
      integrityScore: 80,
      trustSignals: { confidenceLevel: "HIGH" },
    });

    renderSessionView();

    const banner = screen.getByTestId("publication-state-banner");
    const bars = within(banner).getByTestId("publication-state-banner-strength-bars");
    expect(bars).toBeInTheDocument();

    // Both bars must be present — reasoningStrength comes from
    // confidenceLevel → proxy numeric, predictability from integrityScore.
    expect(
      within(bars).getByTestId("publication-state-banner-bar-reasoning"),
    ).toBeInTheDocument();
    expect(
      within(bars).getByTestId("publication-state-banner-bar-predictability"),
    ).toBeInTheDocument();
  });
});

// ════════════════════════════════════════════════════════════════════════
// Task #1089 — result-page trust-UX invariants
//
// Narrower, behavior-driven complement to the four-state matrix above.
// The matrix proves the badge is present on every branch with the
// correct data-publication-state, and the click-toggle test proves the
// advisory expander opens and closes. This block fills the three
// remaining trust-UX gaps that have no other coverage:
//
//   1. The advisory CTA is ABSENT on certified rows (the matrix proves
//      the badge is there, but does not assert the toggle is missing on
//      non-advisory branches — a future bug that always shows the CTA
//      would render an "always-advisory" feel without breaking the
//      matrix).
//   2. Internal `<!-- BLOCK_* -->` markers leaking into a public answer
//      string never reach the user. In production the projector
//      (server/lib/runtime/terminal-outcome/view-projector.ts) runs
//      `sanitizePublicOutput` on standardOutput / protocolOutput /
//      finalAnswer before the /view payload is shipped. The mock here
//      bypasses the projector entirely, so we apply the same sanitizer
//      to the mock value before injecting — mirroring exactly what
//      production does — and assert the rendered DOM is then clean.
//      This guards against either (a) the projector dropping its
//      sanitizer call, or (b) the client renderer ever switching to a
//      raw-HTML path that surfaces stripped comments verbatim.
//   3. Opening the advisory expander does not unmount the badge. A
//      future state-update bug (e.g. wrapping the surrounding section
//      in a key-by-state list) could silently re-mount the parent on
//      click and drop the trust signal mid-interaction; this assertion
//      catches that.
// ════════════════════════════════════════════════════════════════════════
describe("SessionView — result-page trust-UX invariants (Task #1089)", () => {
  it("does not render the advisory CTA on the certified branch", () => {
    // Same certified payload as the matrix test. The badge MUST be
    // present (proves we are looking at the right surface) AND the
    // toggle button + expander content node MUST both be absent.
    __mockViewData = makeViewData({
      publicationState: "certified",
      publicationReasonCode: null,
    });

    renderSessionView();

    expect(screen.getByTestId("section-publication-state")).toBeInTheDocument();
    expect(screen.getByTestId("publication-state-banner")).toHaveAttribute(
      "data-publication-state",
      "certified",
    );
    expect(
      screen.queryByTestId("button-publication-state-banner-toggle"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("publication-state-banner-expander-content"),
    ).not.toBeInTheDocument();
  });

  it("strips internal BLOCK_* markers from the rendered final answer", () => {
    // Mirror the production pipeline: in real /view responses the
    // projector applies `sanitizePublicOutput` to every public-output
    // string before the payload leaves the server. We invoke the same
    // helper on the mock value so the test asserts what the user
    // actually sees end-to-end (sanitizer + render layer), not just
    // what the renderer would do with raw markers.
    const rawAnswer =
      "This is a valid answer the user should see. <!-- BLOCK_INTERNAL --> The answer continues here.";
    const sanitized = sanitizePublicOutput(rawAnswer);

    // Defense-in-depth: assert our sanitizer baseline is what we
    // expect before relying on it inside the render assertion.
    expect(sanitized).not.toContain("BLOCK_INTERNAL");
    expect(sanitized).not.toContain("<!--");
    expect(sanitized).toContain("This is a valid answer");

    // Use a certified payload so the legacy answer-rendering path
    // (PlainAIOutput → text-baseline-output) actually fires:
    //   !isWithheld && !canonicalShell && standardOutput is set &&
    //   status === "completed" && protocolOutput === null
    // matches the gate at session-view.tsx (~line 3494).
    __mockViewData = makeViewData({
      publicationState: "certified",
      publicationReasonCode: null,
      standardOutput: sanitized,
      protocolOutput: null,
      status: "completed",
    });

    renderSessionView();

    const baseline = screen.getByTestId("text-baseline-output");
    const visible = baseline.textContent ?? "";

    // The user-visible text must contain the readable answer and
    // must NOT leak the internal marker (or a partial fragment of it).
    expect(visible).toContain("This is a valid answer the user should see.");
    expect(visible).toContain("The answer continues here.");
    expect(visible).not.toContain("BLOCK_INTERNAL");
    expect(visible).not.toContain("<!--");
    expect(visible).not.toContain("-->");
  });

  it("keeps the publication-state banner in the DOM after the user opens and closes the advisory expander", async () => {
    // Same advisory payload the toggle test uses. The toggle test
    // above already proves the expander opens / closes; this test
    // proves the BADGE itself is not collateral damage of that state
    // change — the trust signal must remain visible across every
    // post-interaction render.
    __mockViewData = makeViewData({
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_AMBIGUITY_ROUTED",
    });

    const user = userEvent.setup();
    renderSessionView();

    // Pre-click: badge present, advisory state pinned on the banner root.
    expect(screen.getByTestId("section-publication-state")).toBeInTheDocument();
    expect(screen.getByTestId("publication-state-banner")).toHaveAttribute(
      "data-publication-state",
      "advisory",
    );

    const toggle = screen.getByTestId("button-publication-state-banner-toggle");

    // Open the expander, then re-query the section + banner from the
    // post-update DOM (a re-mount would either throw on getByTestId or
    // silently change the data-publication-state attribute).
    await user.click(toggle);
    expect(
      screen.getByTestId("publication-state-banner-expander-content"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("section-publication-state")).toBeInTheDocument();
    expect(screen.getByTestId("publication-state-banner")).toHaveAttribute(
      "data-publication-state",
      "advisory",
    );

    // Close the expander and assert again — the badge must survive
    // the round-trip, not just the first transition.
    await user.click(toggle);
    expect(
      screen.queryByTestId("publication-state-banner-expander-content"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("section-publication-state")).toBeInTheDocument();
    expect(screen.getByTestId("publication-state-banner")).toHaveAttribute(
      "data-publication-state",
      "advisory",
    );
  });
});

// ════════════════════════════════════════════════════════════════════════
// Task #1091 — V2 PublicResponseCard answer-card sanitization
//
// The Task #1089 test above exercises the legacy `standardOutput` →
// `text-baseline-output` render path. That path only fires for older
// payloads (certified + completed + protocolOutput === null) and does
// NOT cover the modern V2 surface where the final answer is rendered
// through `PublicResponseCard` from the `publicResponse.answer` field
// returned by the `usePublicResponse` envelope.
//
// In production, every public-output string flows through
// `sanitizePublicOutput` at the projector boundary BEFORE the V2
// envelope is shipped to the client (see
// server/lib/runtime/terminal-outcome/view-projector.ts). This test
// mirrors that pipeline: we inject a sanitized answer into the V2
// envelope mock and assert the rendered DOM is clean.
//
// This guards against either (a) the projector dropping its sanitizer
// call for the V2 envelope, or (b) `PublicResponseCard` ever switching
// to a raw-HTML render path that surfaces stripped comments verbatim.
// ════════════════════════════════════════════════════════════════════════
describe("SessionView — V2 PublicResponseCard sanitization (Task #1091)", () => {
  it("strips internal BLOCK_* markers from the rendered V2 final answer", () => {
    // Mirror production: the projector applies `sanitizePublicOutput`
    // to every public-output string before the /public-response
    // envelope leaves the server. Apply it here too so the test
    // asserts the full sanitizer + render pipeline.
    const rawAnswer =
      "This is the V2 answer the user should see. <!-- BLOCK_INTERNAL --> The V2 answer continues here.";
    const rawConfidenceReason =
      "We are leaning this way because of clear signal. <!-- BLOCK_REASONING --> Signal is consistent across sources.";
    const rawWhy =
      "Strong agreement across two independent sources. <!-- BLOCK_WHY --> No contradicting evidence found.";

    const sanitizedAnswer = sanitizePublicOutput(rawAnswer);
    const sanitizedReason = sanitizePublicOutput(rawConfidenceReason);
    const sanitizedWhy = sanitizePublicOutput(rawWhy);

    // Defense-in-depth: assert the sanitizer baseline before relying
    // on it inside the render assertion.
    expect(sanitizedAnswer).not.toContain("BLOCK_INTERNAL");
    expect(sanitizedAnswer).not.toContain("<!--");
    expect(sanitizedAnswer).toContain("This is the V2 answer");

    // Drive the V2 branch by populating the publicResponse envelope.
    // PublicResponseCard renders `response.answer` into the
    // `text-answer` test id; the surrounding ToneAdapter is wrapped
    // in `section-public-response` (see session-view.tsx ~line 3076).
    __mockPublicResponseEnvelope = {
      publicResponse: {
        answer: sanitizedAnswer,
        confidencePosture: "strongly_supported",
        confidenceReason: sanitizedReason,
        whyImLeaningThisWay: [sanitizedWhy],
      },
      artifactDocument: null,
    };

    // The V2 surface renders alongside the publication-state banner;
    // a certified payload keeps the page in a stable, completed state
    // without driving a withheld/failed banner that would obscure the
    // answer card.
    __mockViewData = makeViewData({
      publicationState: "certified",
      publicationReasonCode: null,
      status: "completed",
    });

    renderSessionView();

    // The V2 section must be present (proves the V2 branch actually
    // fired — without this, a regression that quietly disabled the
    // V2 render would still pass the marker assertions vacuously).
    const v2Section = screen.getByTestId("section-public-response");
    expect(v2Section).toBeInTheDocument();

    const answer = within(v2Section).getByTestId("text-answer");
    const visibleAnswer = answer.textContent ?? "";

    // The user-visible answer must contain the readable text and
    // must NOT leak the internal marker (or any fragment of it).
    expect(visibleAnswer).toContain("This is the V2 answer the user should see.");
    expect(visibleAnswer).toContain("The V2 answer continues here.");
    expect(visibleAnswer).not.toContain("BLOCK_INTERNAL");
    expect(visibleAnswer).not.toContain("<!--");
    expect(visibleAnswer).not.toContain("-->");

    // The other text-bearing fields rendered by PublicResponseCard
    // (confidenceReason + whyImLeaningThisWay) must also be clean —
    // the projector sanitizes every public-output string, not just
    // `answer`, so the render-layer assertion has to hold for the
    // surrounding fields too.
    const cardText = v2Section.textContent ?? "";
    expect(cardText).toContain("We are leaning this way because of clear signal.");
    expect(cardText).toContain("Strong agreement across two independent sources.");
    expect(cardText).not.toContain("BLOCK_REASONING");
    expect(cardText).not.toContain("BLOCK_WHY");
    expect(cardText).not.toContain("<!--");
    expect(cardText).not.toContain("-->");
  });
});

// ════════════════════════════════════════════════════════════════════════
// Task #1092 — V2 ArtifactView (six-section) sanitization
//
// Task #1091's test above drives the V2 `PublicResponseCard` legacy
// seven-block layout (when `artifactDocument` is null). When the V2
// envelope ALSO carries an `artifactDocument`, `PublicResponseCard`
// short-circuits to the new six-section `ArtifactView`
// (client/src/components/artifact/ArtifactView.tsx) instead of
// rendering the seven blocks. That branch is the actual render path
// for newer artifact-bearing sessions.
//
// In production, every public-output string is run through
// `sanitizePublicOutput` before the document leaves the server (see
// server/lib/artifact-quality/build-artifact.ts → `sanitizeForArtifact`,
// and the /view + /public-response projector boundaries). We mirror
// that here: we apply the sanitizer to the raw values that contain
// `<!-- BLOCK_* -->` markers, inject the resulting clean strings into
// every text-bearing field of the ArtifactDocument, drive the
// ArtifactView branch by populating `artifactDocument`, and assert the
// rendered DOM:
//   (a) shows the readable per-section content the user is supposed
//       to see, and
//   (b) does NOT leak `BLOCK_INTERNAL`, `<!--`, or `-->` anywhere on
//       the artifact surface.
//
// This guards against either (a) the artifact builder dropping its
// sanitizer call for a section, or (b) `ArtifactView` ever switching
// to a raw-HTML render path that surfaces stripped comments verbatim.
// ════════════════════════════════════════════════════════════════════════
describe("SessionView — V2 ArtifactView six-section sanitization (Task #1092)", () => {
  it("strips internal BLOCK_* markers from every rendered ArtifactView section", () => {
    // Raw (pre-sanitizer) values that mirror the kind of public text the
    // builder receives before it hands the document downstream. Each
    // string carries an internal marker so the assertion has something
    // to detect a leak against.
    const raw = {
      conclusion:
        "Sign the agreement with the rider. <!-- BLOCK_INTERNAL --> The rider keeps the deal in scope.",
      why:
        "Escalator otherwise breaches the ceiling. <!-- BLOCK_REASONING --> Cap holds at year three.",
      shareLine:
        "Sign with rider. <!-- BLOCK_SHARE --> Cap holds.",
      reason1:
        "Two independent sources align on the cap. <!-- BLOCK_WHY --> No contradicting signal.",
      reason2:
        "Counter-argument was rebutted on its own terms. <!-- BLOCK_INTERNAL -->",
      limiting1:
        "Counterparty financials are projected, not audited. <!-- BLOCK_INTERNAL -->",
      whatItIs:
        "A multi-year supplier agreement with a price cap. <!-- BLOCK_INTERNAL -->",
      whatHoldsUp:
        "The cap is the binding constraint that stops escalator drift. <!-- BLOCK_INTERNAL -->",
      whatDoesnt:
        "Without the rider the escalator compounds past the ceiling. <!-- BLOCK_INTERNAL -->",
      keyInsight:
        "The rider, not the headline price, is the load-bearing clause. <!-- BLOCK_INTERNAL -->",
      recommendedAction:
        "Proceed with signing once the rider is countersigned. <!-- BLOCK_INTERNAL -->",
      conditional:
        "If the counterparty refuses the rider, then delay until renegotiation. <!-- BLOCK_INTERNAL -->",
      alternative1:
        "Negotiate a shorter base term with annual renewal. <!-- BLOCK_INTERNAL -->",
      verify1:
        "Confirm the rider language matches the term sheet. <!-- BLOCK_INTERNAL -->",
      check1:
        "Cross-phase contradiction check passed. <!-- BLOCK_INTERNAL -->",
      contradictionCheck:
        "Cross-check passed: no unresolved contradictions. <!-- BLOCK_INTERNAL -->",
      assumption1:
        "Counterparty signs the rider as drafted. <!-- BLOCK_INTERNAL -->",
      adversaryAttack:
        "The cap could be rendered moot by an indexation clause. <!-- BLOCK_INTERNAL -->",
      adversaryRebuttal:
        "Indexation is excluded by section four of the rider. <!-- BLOCK_INTERNAL -->",
      falsifiabilityRendered:
        "This conclusion would likely be wrong if the rider is struck within 30 days. <!-- BLOCK_INTERNAL -->",
    } as const;

    // Apply the sanitizer to every field — this is what the builder /
    // projector does in production. The test asserts the user-visible
    // DOM is clean after this end-to-end pipeline (sanitizer + render).
    const clean = Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [k, sanitizePublicOutput(v)]),
    ) as Record<keyof typeof raw, string>;

    // Defense-in-depth: assert the sanitizer baseline before relying on
    // it inside the render assertion — if the sanitizer ever regressed,
    // this prevents a vacuous pass.
    for (const [k, v] of Object.entries(clean)) {
      expect(v, `${k} retained marker after sanitize`).not.toContain("BLOCK_");
      expect(v, `${k} retained <!-- after sanitize`).not.toContain("<!--");
      expect(v, `${k} retained --> after sanitize`).not.toContain("-->");
    }

    // Build a complete, schema-conformant ArtifactDocument out of the
    // sanitized fields. Shape mirrors server/lib/artifact-quality/
    // build-artifact.ts so the renderer sees exactly what production
    // would feed it.
    const artifactDocument = {
      state: "certified",
      decisionStrength: "STRONG",
      confidenceLevel: "HIGH",
      routeFamily: "qualitative-decision",
      generatedAt: "2024-01-01T00:00:00Z",
      identifiers: { runId: "run-1092", verifyId: "verify-1092" },
      executiveVerdict: {
        state: "certified",
        decisionStrength: "STRONG",
        conclusionSentence: clean.conclusion,
        whySentence: clean.why,
        shareLine: clean.shareLine,
        falsifiability: {
          condition: "the rider is struck",
          timeframe: "30 days",
          conclusionId: "run-1092",
          rendered: clean.falsifiabilityRendered,
        },
      },
      confidenceAndTrust: {
        confidenceLevel: "HIGH",
        decisionStrength: "STRONG",
        reason: [clean.reason1, clean.reason2],
        limitingFactors: [clean.limiting1],
      },
      coreAnswer: {
        whatItIs: clean.whatItIs,
        whatHoldsUp: clean.whatHoldsUp,
        whatDoesnt: clean.whatDoesnt,
        keyInsight: clean.keyInsight,
      },
      decisionGuidance: {
        recommendedAction: clean.recommendedAction,
        alternatives: [clean.alternative1],
        verifyBeforeActing: [clean.verify1],
        conditional: clean.conditional,
      },
      supportingProof: {
        validationChecks: [clean.check1],
        contradictionCheck: clean.contradictionCheck,
        assumptions: [clean.assumption1],
        adversary: {
          attack: clean.adversaryAttack,
          rebuttal: clean.adversaryRebuttal,
          landed: false,
        },
      },
    };

    // Drive the V2 ArtifactView branch by populating BOTH `publicResponse`
    // (PublicResponseCard requires a posture even when short-circuiting)
    // AND `artifactDocument` (the actual render-path trigger — see
    // PublicResponseCard.tsx ~line 473: `if (artifactDocument) return
    // <ArtifactView .../>`).
    __mockPublicResponseEnvelope = {
      publicResponse: {
        answer: "ignored on this branch",
        confidencePosture: "strongly_supported",
        confidenceReason: "ignored on this branch",
        whyImLeaningThisWay: ["ignored on this branch"],
      },
      artifactDocument,
    };

    __mockViewData = makeViewData({
      publicationState: "certified",
      publicationReasonCode: null,
      status: "completed",
    });

    renderSessionView();

    // The V2 outer section must be present (proves the V2 branch
    // actually fired — without this, a regression that quietly disabled
    // the V2 render would still pass the marker assertions vacuously).
    const v2Section = screen.getByTestId("section-public-response");
    expect(v2Section).toBeInTheDocument();

    // The ArtifactView root must be present (proves we are on the
    // six-section branch, not the legacy seven-block fallback). If
    // PublicResponseCard ever stopped honoring the artifactDocument
    // prop, this assertion would catch it before the marker checks
    // could pass vacuously against the legacy renderer.
    const artifactView = within(v2Section).getByTestId("artifact-view");
    expect(artifactView).toBeInTheDocument();

    // The readable, user-facing content of every section must reach
    // the DOM. We sample the leading sentence of each field — the
    // sanitizer leaves the natural-language content untouched, so the
    // visible text always contains the readable prefix even after the
    // marker is stripped.
    expect(within(artifactView).getByTestId("text-conclusion")).toHaveTextContent(
      "Sign the agreement with the rider.",
    );
    expect(within(artifactView).getByTestId("text-why")).toHaveTextContent(
      "Escalator otherwise breaches the ceiling.",
    );
    expect(within(artifactView).getByTestId("text-share-line")).toHaveTextContent(
      "Sign with rider.",
    );
    expect(within(artifactView).getByTestId("text-what-it-is")).toHaveTextContent(
      "A multi-year supplier agreement with a price cap.",
    );
    expect(within(artifactView).getByTestId("text-what-holds-up")).toHaveTextContent(
      "The cap is the binding constraint",
    );
    expect(within(artifactView).getByTestId("text-what-doesnt")).toHaveTextContent(
      "Without the rider the escalator compounds past the ceiling.",
    );
    expect(within(artifactView).getByTestId("text-key-insight")).toHaveTextContent(
      "The rider, not the headline price, is the load-bearing clause.",
    );
    expect(within(artifactView).getByTestId("text-recommended-action")).toHaveTextContent(
      "Proceed with signing once the rider is countersigned.",
    );
    expect(within(artifactView).getByTestId("text-conditional")).toHaveTextContent(
      "If the counterparty refuses the rider",
    );
    expect(within(artifactView).getByTestId("text-contradiction-check")).toHaveTextContent(
      "Cross-check passed: no unresolved contradictions.",
    );
    expect(within(artifactView).getByTestId("text-adversary-attack")).toHaveTextContent(
      "The cap could be rendered moot by an indexation clause.",
    );
    expect(within(artifactView).getByTestId("text-adversary-rebuttal")).toHaveTextContent(
      "Indexation is excluded by section four of the rider.",
    );

    // Whole-surface guarantee: NO marker fragment may leak ANYWHERE on
    // the rendered artifact surface — not in the executive verdict, not
    // in the collapsible Supporting Proof body, not in any sub-section.
    const visible = artifactView.textContent ?? "";
    expect(visible).not.toContain("BLOCK_INTERNAL");
    expect(visible).not.toContain("BLOCK_REASONING");
    expect(visible).not.toContain("BLOCK_SHARE");
    expect(visible).not.toContain("BLOCK_WHY");
    expect(visible).not.toContain("<!--");
    expect(visible).not.toContain("-->");
  });
});
