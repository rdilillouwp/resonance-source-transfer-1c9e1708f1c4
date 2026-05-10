// ════════════════════════════════════════════════════════════════════════
// Task #1426 — ComparisonPanels provisional baseline fallback rendering
//
// Regression tests that guard the fix for the UX bug where both panels
// displayed identical content when `finalPublicAnswerSource` was
// "provisional_baseline_fallback".
//
// Coverage:
//   1. provisional_baseline_fallback → warning block renders; progressive
//      output body text does NOT appear in the protocol panel.
//   2. substantive_answer source → normal ProtocolMarkdown progressive
//      output renders; no provisional warning block.
//   3. protocolComplete === true + provisional source → completed path
//      takes precedence; provisional warning NOT rendered.
//   4. Refusal text in protocolOutput → refusal UI takes precedence;
//      neither provisional warning nor progressive markdown renders.
//   5. Retry button VISIBLE when completedCount > 0 and sessionId set.
//   6. Retry button ABSENT when completedCount === 0.
// ════════════════════════════════════════════════════════════════════════
import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mock side-effect dependencies BEFORE importing ComparisonPanels ────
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

// ─── Component + render helpers ─────────────────────────────────────────
import { render, screen, cleanup } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ComparisonPanels } from "@/components/home/comparison-panels";
import type { PublicStatus } from "@/components/home/types";

// Minimal PublicStatus stub covering only the fields the progressive-output
// branch and provisional-fallback guard inspect.
function makeStatus(overrides: Partial<PublicStatus> = {}): PublicStatus {
  return {
    standardOutput: "Standard AI baseline response for this prompt.",
    standardLoading: false,
    standardError: null,
    protocolOutput: "Protocol output text that would normally show here.",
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
    // satisfy remaining optional fields gracefully
    ...overrides,
  } as PublicStatus;
}

function renderPanels(status: PublicStatus | null, sessionId = 1) {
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

// ── 1. provisional_baseline_fallback → warning block, no duplicate body ─
describe("ComparisonPanels — provisional_baseline_fallback (Task #1426)", () => {
  it("renders the provisional warning block in the protocol panel", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    expect(
      screen.getByTestId("panel-provisional-fallback"),
    ).toBeInTheDocument();
  });

  it("renders the correct heading inside the provisional warning block", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    const heading = screen.getByTestId("text-provisional-fallback-heading");
    expect(heading).toBeInTheDocument();
    expect(heading.textContent).toContain("Deep analysis did not produce a unique result");
  });

  it("does NOT render the progressive markdown output when source is provisional_baseline_fallback", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    // The normal progressive path uses data-testid="protocol-output-progressive".
    // It must be absent when the provisional fallback block is shown.
    expect(
      screen.queryByTestId("protocol-output-progressive"),
    ).not.toBeInTheDocument();
  });

  it("does NOT surface the protocol body text as visible DOM content", () => {
    // This is the core regression guard: the protocolOutput string
    // (which is derived from the baseline) must not appear verbatim in
    // the protocol panel when source is provisional_baseline_fallback.
    const uniqueMarker = "UNIQUE_BODY_TEXT_THAT_MUST_NOT_APPEAR";
    const status = makeStatus({
      protocolOutput: uniqueMarker,
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    // The protocol panel wrapper is still in the DOM…
    expect(screen.getByTestId("panel-resonance")).toBeInTheDocument();

    // …but the raw protocol body text must NOT be rendered inside it.
    const panel = screen.getByTestId("panel-resonance");
    expect(panel.textContent).not.toContain(uniqueMarker);
  });
});

// ── 2. substantive_answer source → normal progressive output ─────────────
describe("ComparisonPanels — substantive_answer source renders normally (Task #1426)", () => {
  it("does NOT render provisional warning block for a normal source", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "substantive_answer",
    });
    renderPanels(status);

    expect(
      screen.queryByTestId("panel-provisional-fallback"),
    ).not.toBeInTheDocument();
  });

  it("does NOT render provisional warning block when finalPublicAnswerSource is null", () => {
    const status = makeStatus({ finalPublicAnswerSource: null });
    renderPanels(status);

    expect(
      screen.queryByTestId("panel-provisional-fallback"),
    ).not.toBeInTheDocument();
  });
});

// ── 3. protocolComplete=true → completed path wins, no provisional warning ─
describe("ComparisonPanels — protocolComplete=true takes precedence (Task #1426)", () => {
  it("does NOT render provisional warning when protocolComplete is true", () => {
    // Even if finalPublicAnswerSource says provisional, a completed session
    // has already gone through the completed-path branch (line ~880).
    const status = makeStatus({
      protocolComplete: true,
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    expect(
      screen.queryByTestId("panel-provisional-fallback"),
    ).not.toBeInTheDocument();
  });
});

// ── 4. Refusal text → refusal UI takes precedence ───────────────────────
describe("ComparisonPanels — refusal text suppresses provisional fallback (Task #1426)", () => {
  it("does NOT render provisional warning when protocolOutput contains a refusal", () => {
    // "Please try again" matches REFUSAL_PATTERNS[7] (/\btry\s+again\b/i).
    // containsLiveRefusal fires first, so the entire progressive-output
    // branch returns false — the provisional fallback guard never evaluates.
    const status = makeStatus({
      protocolOutput: "Please try again with more context.",
      finalPublicAnswerSource: "provisional_baseline_fallback",
    });
    renderPanels(status);

    expect(
      screen.queryByTestId("panel-provisional-fallback"),
    ).not.toBeInTheDocument();
  });

  it("does NOT render progressive markdown output when protocolOutput is a refusal", () => {
    // "Please clarify" matches REFUSAL_PATTERNS[1] (/\bplease\s+clarify\b/i),
    // so containsLiveRefusal returns true and the progressive-output branch
    // returns false — the ProtocolMarkdown element must not be in the DOM.
    const status = makeStatus({
      protocolOutput: "Please clarify the question before we can continue.",
      finalPublicAnswerSource: null,
    });
    renderPanels(status);

    expect(
      screen.queryByTestId("protocol-output-progressive"),
    ).not.toBeInTheDocument();
  });
});

// ── 5 & 6. Retry button visibility ──────────────────────────────────────
describe("ComparisonPanels — retry button in provisional fallback block (Task #1426)", () => {
  it("renders the retry button when completedCount > 0 and sessionId is set", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
      completedCount: 3,
    });
    renderPanels(status, 42);

    expect(
      screen.getByTestId("button-retry-synthesis-provisional"),
    ).toBeInTheDocument();
  });

  it("does NOT render the retry button when completedCount is 0", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
      completedCount: 0,
    });
    renderPanels(status, 42);

    expect(
      screen.queryByTestId("button-retry-synthesis-provisional"),
    ).not.toBeInTheDocument();
  });

  it("does NOT render the retry button when sessionId is null", () => {
    const status = makeStatus({
      finalPublicAnswerSource: "provisional_baseline_fallback",
      completedCount: 5,
    });
    // sessionId=null makes canRetryProvisional false
    renderPanels(status, null as unknown as number);

    expect(
      screen.queryByTestId("button-retry-synthesis-provisional"),
    ).not.toBeInTheDocument();
  });
});
