// ════════════════════════════════════════════════════════════════════════
// Task #1426 — ComparisonPanels provisional baseline fallback: DOM tests
//
// Renders the real ComparisonPanels component and asserts DOM outcomes.
// Runs under the jsdom suite (vitest.dom.config.ts).
//
// Coverage:
//   1. provisional_baseline_fallback → warning block in DOM; baseline panel
//      normal; protocol body text NOT in DOM; no duplicated content.
//   2. substantive_answer source → ProtocolMarkdown progressive path renders;
//      no provisional warning block.
//   3. advisory_recovery source → ProtocolMarkdown progressive path renders;
//      no provisional warning block.
//   4. Refusal text → provisional warning NOT present; ProtocolMarkdown
//      progressive path NOT present (refusal UI takes precedence).
//   5. Retry button VISIBLE when completedCount > 0 + sessionId non-null.
//   6. Retry button ABSENT when completedCount === 0.
// ════════════════════════════════════════════════════════════════════════
import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mock heavy dependencies BEFORE importing ComparisonPanels ───────────
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn(), dismiss: vi.fn() }),
}));

vi.mock("@/lib/queryClient", () => ({
  apiRequest: vi.fn(),
  queryClient: { invalidateQueries: vi.fn() },
}));

vi.mock("@tanstack/react-query", () => ({
  useMutation: () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: null, isLoading: false, error: null }),
}));

// ─── Imports ─────────────────────────────────────────────────────────────
import { render, screen, cleanup, within } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ComparisonPanels } from "@/components/home/comparison-panels";
import type { PublicStatus } from "@/components/home/types";

// ─── Helpers ─────────────────────────────────────────────────────────────

// Minimal PublicStatus satisfying the fields ComparisonPanels reads.
function makeStatus(overrides: Partial<PublicStatus> = {}): PublicStatus {
  return {
    standardOutput: "Standard AI first-pass response for this prompt.",
    standardLoading: false,
    standardError: null,
    protocolOutput: "A substantive deep-analysis result paragraph.",
    protocolComplete: false,
    finalPublicAnswerSource: null,
    completedCount: 5,
    routePhaseCount: 10,
    synthesisInProgress: false,
    publicState: null,
    outputStatus: "delivered",
    hardlockReason: null,
    integrityScore: 85,
    qualityGatePassed: true,
    baselineSourceType: "raw",
    ...overrides,
  } as PublicStatus;
}

function renderPanels(status: PublicStatus | null, sessionId: number | null = 1) {
  return render(
    <TooltipProvider>
      <ComparisonPanels
        status={status}
        runState="in_progress"
        elapsedSeconds={30}
        sessionId={sessionId}
        etaSecs="calculating"
        synthesizing={false}
      />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  cleanup();
});

// ════════════════════════════════════════════════════════════════════════
// 1. provisional_baseline_fallback
// ════════════════════════════════════════════════════════════════════════
describe("ComparisonPanels — provisional_baseline_fallback DOM rendering (Task #1426)", () => {
  it("renders the provisional warning block in the protocol panel", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    expect(screen.getByTestId("panel-provisional-fallback")).toBeInTheDocument();
  });

  it("warning heading text is visible", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    const heading = screen.getByTestId("text-provisional-fallback-heading");
    expect(heading).toBeInTheDocument();
    expect(heading.textContent).toContain("Deep analysis did not produce a unique result");
  });

  it("explanation body text is visible", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    const body = screen.getByTestId("text-provisional-fallback-body");
    expect(body).toBeInTheDocument();
    expect(body.textContent).toContain("comparison panel on the left");
  });

  it("does NOT render the progressive markdown output — no body text duplication", () => {
    // The protocolOutput is baseline-derived; the fix must suppress it in the
    // protocol panel entirely. If protocol-output-progressive is present, both
    // panels would show the same body — the original bug.
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    expect(screen.queryByTestId("protocol-output-progressive")).not.toBeInTheDocument();
  });

  it("does NOT expose the raw protocol body text in the protocol panel DOM", () => {
    const uniqueMarker = "UNIQUE_BODY_TEXT_THAT_MUST_NOT_APPEAR_IN_PROTOCOL_PANEL";
    const status = makeStatus({
      protocolOutput: uniqueMarker,
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    const protocolPanel = screen.getByTestId("panel-resonance");
    expect(protocolPanel.textContent).not.toContain(uniqueMarker);
  });

  it("baseline panel still renders normally — panel-standard-ai is present in the DOM", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    // ComparisonPanels renders the baseline panel in both the desktop grid
    // (hidden lg:grid) and mobile tab (lg:hidden) containers, so multiple
    // elements share the same testid. Use getAllByTestId and assert at least one.
    const panels = screen.getAllByTestId("panel-standard-ai");
    expect(panels.length).toBeGreaterThanOrEqual(1);
  });
});

// ════════════════════════════════════════════════════════════════════════
// 2. substantive_answer — normal progressive output
// ════════════════════════════════════════════════════════════════════════
describe("ComparisonPanels — substantive_answer source: normal rendering (Task #1426)", () => {
  it("does NOT render provisional warning when source is substantive_answer", () => {
    const status = makeStatus({ finalPublicAnswerSource: "substantive_answer" });
    renderPanels(status);

    expect(screen.queryByTestId("panel-provisional-fallback")).not.toBeInTheDocument();
  });

  it("does NOT render provisional warning when finalPublicAnswerSource is null", () => {
    const status = makeStatus({ finalPublicAnswerSource: null });
    renderPanels(status);

    expect(screen.queryByTestId("panel-provisional-fallback")).not.toBeInTheDocument();
  });

  it("renders ProtocolMarkdown progressive output for substantive_answer", () => {
    const status = makeStatus({ finalPublicAnswerSource: "substantive_answer" });
    renderPanels(status);

    expect(screen.getByTestId("protocol-output-progressive")).toBeInTheDocument();
  });
});

// ════════════════════════════════════════════════════════════════════════
// 3. advisory_recovery — must NOT trigger provisional warning
// ════════════════════════════════════════════════════════════════════════
describe("ComparisonPanels — advisory_recovery source: no provisional warning (Task #1426)", () => {
  it("does NOT render provisional warning when source is advisory_recovery", () => {
    // advisory_recovery is a distinct finalization path that produces its own
    // synthesized answer. It must never be suppressed as a provisional fallback.
    const status = makeStatus({ finalPublicAnswerSource: "advisory_recovery" });
    renderPanels(status);

    expect(screen.queryByTestId("panel-provisional-fallback")).not.toBeInTheDocument();
  });

  it("renders ProtocolMarkdown progressive output for advisory_recovery", () => {
    const status = makeStatus({ finalPublicAnswerSource: "advisory_recovery" });
    renderPanels(status);

    expect(screen.getByTestId("protocol-output-progressive")).toBeInTheDocument();
  });
});

// ════════════════════════════════════════════════════════════════════════
// 4. Refusal precedence
// ════════════════════════════════════════════════════════════════════════
describe("ComparisonPanels — refusal text takes precedence over provisional fallback (Task #1426)", () => {
  it("does NOT render provisional warning when protocolOutput contains a refusal phrase", () => {
    // "Please clarify" matches REFUSAL_PATTERNS[1] (/\bplease\s+clarify\b/i).
    // containsLiveRefusal fires first (outer gate), blocking the entire
    // progressive-output IIFE — the provisional guard never evaluates.
    const status = makeStatus({
      protocolOutput: "Please clarify the question before we can continue.",
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    expect(screen.queryByTestId("panel-provisional-fallback")).not.toBeInTheDocument();
  });

  it("does NOT render ProtocolMarkdown progressive output when protocolOutput is a refusal", () => {
    // "Please clarify" also suppresses the normal progressive path.
    const status = makeStatus({
      protocolOutput: "Please clarify the question before we can continue.",
      finalPublicAnswerSource: null,
    });
    renderPanels(status);

    expect(screen.queryByTestId("protocol-output-progressive")).not.toBeInTheDocument();
  });
});

// ════════════════════════════════════════════════════════════════════════
// 5 & 6. Retry button visibility in rendered DOM
// ════════════════════════════════════════════════════════════════════════
describe("ComparisonPanels — retry button in provisional fallback block (Task #1426)", () => {
  it("renders retry button when completedCount > 0 and sessionId is set", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
      completedCount: 3,
    });
    renderPanels(status, 42);

    const btn = screen.getByTestId("button-retry-synthesis-provisional");
    expect(btn).toBeInTheDocument();
    expect(btn.textContent).toContain("Retry Synthesis");
  });

  it("does NOT render retry button when completedCount is 0", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
      completedCount: 0,
    });
    renderPanels(status, 42);

    expect(
      screen.queryByTestId("button-retry-synthesis-provisional"),
    ).not.toBeInTheDocument();
  });

  it("does NOT render retry button when sessionId is null", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
      completedCount: 5,
    });
    renderPanels(status, null);

    expect(
      screen.queryByTestId("button-retry-synthesis-provisional"),
    ).not.toBeInTheDocument();
  });
});

// ════════════════════════════════════════════════════════════════════════
// 7. protocolComplete=true — completed path takes precedence
// ════════════════════════════════════════════════════════════════════════
describe("ComparisonPanels — protocolComplete=true: completed path (Task #1426)", () => {
  it("does NOT render provisional warning when protocolComplete is true", () => {
    const status = makeStatus({
      protocolComplete: true,
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    expect(screen.queryByTestId("panel-provisional-fallback")).not.toBeInTheDocument();
  });
});
