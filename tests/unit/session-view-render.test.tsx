// ════════════════════════════════════════════════════════════════════════
// Task #1084 — render-level tests proving the publication-state banner
// (Task #1082) appears on every result-page sub-view, and that the body
// branch is wrapped by ToneAdapter with a canonical data-tone-mode.
//
// The Task #1082 helper has thorough unit tests, and the canonical +
// advisory branches were screenshot-verified in production. The withheld
// and failed branches are gated to session owners only (Task #1070), so
// we couldn't visually confirm the banner renders inside those panels in
// that task. These render tests close the gap by mounting SessionView
// against synthetic certified / advisory / withheld / failed payloads
// and asserting that:
//
//   1. An element with data-testid="section-publication-state" exists
//      on every branch (so the badge cannot be silently dropped).
//   2. The PublicationStateBanner reports the correct
//      data-publication-state for each payload.
//   3. The body wrapper carries a data-tone-mode attribute drawn from
//      the deterministic tone classifier (analytic for normal route
//      profiles, supportive for "safety"-prefixed routes — "reflective"
//      is currently unreachable per publication-state.ts).
//
// We render via react-dom/server.renderToString rather than mount in
// JSDOM. This is enough to assert presence of static markup attributes
// (which is exactly what the Done criteria call for), avoids adding new
// devDeps, and runs in the existing node-environment unit suite.
// ════════════════════════════════════════════════════════════════════════
import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mock the data + side-effect dependencies BEFORE importing the page ──
// SessionView reaches for queries, params, toast, and a behavioral tracker
// at module scope; we replace each with a deterministic stub so the render
// pass takes the four branches we care about without touching the network
// or the DOM.

let __mockViewData: any = null;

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
  usePublicResponse: () => ({ data: null, isLoading: false }),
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

// ─── Now import the component + the JSX renderer ────────────────────────
import { renderToString } from "react-dom/server";
import SessionView from "@/pages/public/session-view";
import { TooltipProvider } from "@/components/ui/tooltip";

function renderSessionView(): string {
  // The real <App /> wraps the page in a TooltipProvider; deeper
  // sub-panels (e.g. ConfidenceSeal in the legacy body branch) reach
  // for that context, so the test render has to do the same.
  return renderToString(
    <TooltipProvider>
      <SessionView />
    </TooltipProvider>,
  );
}

// ─── Attribute extractor ────────────────────────────────────────────────
// String-contains checks would only prove that two attributes co-exist
// in the rendered HTML, not that they live on the same element. We need
// the latter to defend against a future refactor that moves the tone
// wrapper or splits the banner section. Find the opening tag of the
// element carrying data-testid="<id>" and pull out the requested
// attribute from *that* tag specifically.
function getAttrOfTestId(
  html: string,
  testId: string,
  attr: string,
): string | null {
  // SSR emits self-contained opening tags (no `>` inside attribute
  // values), so a non-greedy match between `<` and the first `>` after
  // the data-testid match is unambiguous.
  const tagPattern = new RegExp(
    `<[^>]*\\bdata-testid="${escapeRegex(testId)}"[^>]*>`,
  );
  const tagMatch = html.match(tagPattern);
  if (!tagMatch) return null;
  const attrPattern = new RegExp(`\\b${escapeRegex(attr)}="([^"]*)"`);
  const attrMatch = tagMatch[0].match(attrPattern);
  return attrMatch ? attrMatch[1] : null;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
});

describe("SessionView — publication-state banner appears on every result branch (Task #1084)", () => {
  for (const c of cases) {
    it(`renders the publication-state section + body tone wrapper on the ${c.state} branch`, () => {
      __mockViewData = c.data;

      const html = renderSessionView();

      // (1) The banner section must be on the page for every branch.
      //     Locate the section-publication-state element by its testid.
      expect(html).toMatch(/data-testid="section-publication-state"/);

      // (2) The PublicationStateBanner must report the canonical
      //     publication-state on its own root, so a future refactor
      //     cannot accidentally desynchronise the badge from the
      //     persisted state. Pull the attribute off the banner's own
      //     opening tag rather than just checking co-presence.
      expect(
        getAttrOfTestId(html, "publication-state-banner", "data-publication-state"),
      ).toBe(c.state);

      // (3) The body branch must be wrapped in ToneAdapter, and the
      //     data-tone-mode attribute must live on the
      //     tone-adapter-body wrapper itself (not just somewhere in
      //     the rendered HTML).
      expect(getAttrOfTestId(html, "tone-adapter-body", "data-tone-mode")).toBe(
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

    const html = renderSessionView();

    expect(html).toMatch(/data-testid="section-publication-state"/);
    expect(
      getAttrOfTestId(html, "publication-state-banner", "data-publication-state"),
    ).toBe("certified");
    expect(getAttrOfTestId(html, "tone-adapter-body", "data-tone-mode")).toBe(
      "supportive",
    );
  });
});
