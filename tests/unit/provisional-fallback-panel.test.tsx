// Task #1426 — ComparisonPanels provisional baseline fallback: DOM regression tests.
// Renders the real component and asserts DOM outcomes.
// Runs under vitest.dom.config.ts (jsdom environment).
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn(), dismiss: vi.fn() }),
}));

vi.mock("@/lib/queryClient", () => ({
  apiRequest: vi.fn(),
  queryClient: { invalidateQueries: vi.fn() },
}));

vi.mock("@tanstack/react-query", () => ({
  useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: null, isLoading: false, error: null }),
}));

import { render, screen, cleanup } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ComparisonPanels } from "@/components/home/comparison-panels";
import type { PublicStatus } from "@/components/home/types";

function makeStatus(overrides: Partial<PublicStatus> = {}): PublicStatus {
  return {
    standardOutput: "Standard AI first-pass response.",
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

beforeEach(() => { cleanup(); });

// ── 1. provisional_baseline_fallback ────────────────────────────────────────
describe("ComparisonPanels — provisional_baseline_fallback (Task #1426)", () => {
  it("renders the warning block in the protocol panel", () => {
    renderPanels(makeStatus({ finalPublicAnswerSource: "provisional_baseline_fallback" }));
    expect(screen.getByTestId("panel-provisional-fallback")).toBeInTheDocument();
  });

  it("warning heading is visible", () => {
    renderPanels(makeStatus({ finalPublicAnswerSource: "provisional_baseline_fallback" }));
    expect(screen.getByTestId("text-provisional-fallback-heading").textContent)
      .toContain("Deep analysis did not produce a unique result");
  });

  it("explanation body is visible", () => {
    renderPanels(makeStatus({ finalPublicAnswerSource: "provisional_baseline_fallback" }));
    expect(screen.getByTestId("text-provisional-fallback-body").textContent)
      .toContain("comparison panel on the left");
  });

  it("does NOT render protocol-output-progressive — no body text duplication", () => {
    renderPanels(makeStatus({ finalPublicAnswerSource: "provisional_baseline_fallback" }));
    expect(screen.queryByTestId("protocol-output-progressive")).not.toBeInTheDocument();
  });

  it("does NOT expose the raw protocol body text in the protocol panel DOM", () => {
    const uniqueMarker = "UNIQUE_BODY_TEXT_MUST_NOT_APPEAR";
    renderPanels(makeStatus({
      protocolOutput: uniqueMarker,
      finalPublicAnswerSource: "provisional_baseline_fallback",
    }));
    expect(screen.getByTestId("panel-resonance").textContent).not.toContain(uniqueMarker);
  });

  it("baseline panel (panel-standard-ai) is still present in the DOM", () => {
    renderPanels(makeStatus({ finalPublicAnswerSource: "provisional_baseline_fallback" }));
    // Component renders baseline in both desktop-grid and mobile-tab containers.
    expect(screen.getAllByTestId("panel-standard-ai").length).toBeGreaterThanOrEqual(1);
  });
});

// ── 2. substantive_answer — normal progressive output ───────────────────────
describe("ComparisonPanels — substantive_answer: no provisional warning (Task #1426)", () => {
  it("does NOT render provisional warning for substantive_answer", () => {
    renderPanels(makeStatus({ finalPublicAnswerSource: "substantive_answer" }));
    expect(screen.queryByTestId("panel-provisional-fallback")).not.toBeInTheDocument();
  });

  it("does NOT render provisional warning when source is null", () => {
    renderPanels(makeStatus({ finalPublicAnswerSource: null }));
    expect(screen.queryByTestId("panel-provisional-fallback")).not.toBeInTheDocument();
  });

  it("renders protocol-output-progressive for substantive_answer", () => {
    renderPanels(makeStatus({ finalPublicAnswerSource: "substantive_answer" }));
    expect(screen.getByTestId("protocol-output-progressive")).toBeInTheDocument();
  });
});

// ── 3. advisory_recovery — must NOT trigger provisional warning ─────────────
describe("ComparisonPanels — advisory_recovery: no provisional warning (Task #1426)", () => {
  it("does NOT render provisional warning for advisory_recovery", () => {
    renderPanels(makeStatus({ finalPublicAnswerSource: "advisory_recovery" }));
    expect(screen.queryByTestId("panel-provisional-fallback")).not.toBeInTheDocument();
  });

  it("renders protocol-output-progressive for advisory_recovery", () => {
    renderPanels(makeStatus({ finalPublicAnswerSource: "advisory_recovery" }));
    expect(screen.getByTestId("protocol-output-progressive")).toBeInTheDocument();
  });
});

// ── 4. Refusal text takes precedence ────────────────────────────────────────
describe("ComparisonPanels — refusal text takes precedence (Task #1426)", () => {
  it("does NOT render provisional warning when protocolOutput is a refusal phrase", () => {
    // "Please clarify" matches REFUSAL_PATTERNS[1]; containsLiveRefusal fires first.
    renderPanels(makeStatus({
      protocolOutput: "Please clarify the question before we can continue.",
      finalPublicAnswerSource: "provisional_baseline_fallback",
    }));
    expect(screen.queryByTestId("panel-provisional-fallback")).not.toBeInTheDocument();
  });

  it("does NOT render protocol-output-progressive when protocolOutput is a refusal", () => {
    renderPanels(makeStatus({
      protocolOutput: "Please clarify the question before we can continue.",
      finalPublicAnswerSource: null,
    }));
    expect(screen.queryByTestId("protocol-output-progressive")).not.toBeInTheDocument();
  });
});

// ── 5 & 6. Retry button visibility ──────────────────────────────────────────
describe("ComparisonPanels — retry button in provisional block (Task #1426)", () => {
  it("renders retry button when completedCount > 0 and sessionId is set", () => {
    renderPanels(makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
      completedCount: 3,
    }), 42);
    const btn = screen.getByTestId("button-retry-synthesis-provisional");
    expect(btn).toBeInTheDocument();
    expect(btn.textContent).toContain("Retry Synthesis");
  });

  it("does NOT render retry button when completedCount is 0", () => {
    renderPanels(makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
      completedCount: 0,
    }), 42);
    expect(screen.queryByTestId("button-retry-synthesis-provisional")).not.toBeInTheDocument();
  });

  it("does NOT render retry button when sessionId is null", () => {
    renderPanels(makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
      completedCount: 5,
    }), null);
    expect(screen.queryByTestId("button-retry-synthesis-provisional")).not.toBeInTheDocument();
  });
});

// ── 7. protocolComplete=true — completed path wins ──────────────────────────
describe("ComparisonPanels — protocolComplete=true takes precedence (Task #1426)", () => {
  it("does NOT render provisional warning when protocolComplete is true", () => {
    renderPanels(makeStatus({
      protocolComplete: true,
      finalPublicAnswerSource: "provisional_baseline_fallback",
    }));
    expect(screen.queryByTestId("panel-provisional-fallback")).not.toBeInTheDocument();
  });
});
