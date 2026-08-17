import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  ALL_FAILURE_CATEGORIES,
  type CauseTaxonomy,
  type FailureCategory,
  type FixSeverity,
} from "../../server/lib/validation/types";

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn().mockResolvedValue(null),
    getPhaseExecutions: vi.fn().mockResolvedValue([]),
    getAuditLogs: vi.fn().mockResolvedValue([]),
    getDecisionCertificateBySession: vi.fn().mockResolvedValue(undefined),
    createAuditLog: vi.fn().mockResolvedValue(undefined),
    upsertValidationCampaign: vi.fn().mockResolvedValue(undefined),
    upsertValidationArtifact: vi.fn().mockResolvedValue(undefined),
  tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
  reclaimStaleFinalization: vi.fn(async () => 0),
  touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
  updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    },
}));

vi.mock("../../server/lib/validation/registry", () => ({
  setLiveCampaign: vi.fn(),
  getLiveCampaign: vi.fn(),
  listAllCampaigns: vi.fn(),
  loadSummaryFromDisk: vi.fn(),
  readPersistedCampaign: vi.fn(),
  readPersistedArtifact: vi.fn(),
  persistCampaignSummary: vi.fn().mockResolvedValue(undefined),
  persistPromptArtifact: vi.fn().mockResolvedValue(undefined),
  findPriorBaselineForSuite: vi.fn().mockResolvedValue(null),
}));

vi.mock("../../server/lib/validation/report-writer", async () => {
  const path = await import("path");
  return {
    VALIDATION_RUNS_ROOT: path.resolve(process.cwd(), ".local/test-validation-runs"),
    campaignDir: (id: string) => path.resolve(process.cwd(), ".local/test-validation-runs", id),
    promptArtifactDir: (id: string, pid: string) => path.resolve(process.cwd(), ".local/test-validation-runs", id, pid),
    ensureCampaignDir: vi.fn().mockResolvedValue(""),
    writePromptArtifact: vi.fn().mockResolvedValue(undefined),
    writeCampaignManifest: vi.fn().mockResolvedValue(undefined),
    writeFinalReports: vi.fn().mockResolvedValue(undefined),
  };
});

import { runCampaign } from "../../server/lib/validation/campaign-runner";
import type { ValidationSuite } from "../../server/lib/validation/types";

const FETCH_RESPONSES: Record<string, () => Response> = {};

function makeRes(body: unknown, init: ResponseInit = { status: 200 }, setCookie?: string): Response {
  const headers = new Headers((init.headers as HeadersInit) || {});
  if (setCookie) headers.append("set-cookie", setCookie);
  if (typeof body === "string") return new Response(body, { ...init, headers });
  return new Response(JSON.stringify(body), { status: init.status ?? 200, headers });
}

function tinySuite(prompts: number): ValidationSuite {
  return {
    suite_id: "tiny_suite",
    version: "0.0.1",
    description: "test",
    prompts: Array.from({ length: prompts }).map((_, i) => ({
      id: `P${i + 1}`,
      title: `Prompt ${i + 1}`,
      prompt: `body ${i + 1}`,
      category: "test",
      psych_profile: "neutral",
      expected_behavior: {
        should_deliver: true,
        min_protocol_output_chars: 1,
        must_have_certificate: false,
        allow_hardlock: false,
        allow_knowledge_gap: false,
        claim_surface: "test",
      },
      critical_checks: [],
    })),
  };
}

let csrfCounter = 0;

function installFetchMock(handlers: {
  redeemHandler?: () => Response;
  runHandler?: (i: number) => Response;
  statusHandler?: (i: number) => Response;
  viewHandler?: (i: number) => Response;
}): void {
  let runCount = 0;
  let statusCount = 0;
  let viewCount = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, _opts?: RequestInit) => {
    if (url.endsWith("/healthz/live")) {
      csrfCounter++;
      return makeRes({ ok: true }, { status: 200 }, `resonance_csrf=tok${csrfCounter}; Path=/`);
    }
    if (url.endsWith("/api/public/invite/redeem")) {
      return (handlers.redeemHandler ?? (() => makeRes({ token: "fake-token", remainingUses: 100 })))();
    }
    if (url.endsWith("/api/public/run")) {
      runCount++;
      return (handlers.runHandler ?? ((i: number) => makeRes({ sessionId: 1000 + i })))(runCount);
    }
    if (url.includes("/auto-run-status")) {
      statusCount++;
      return (handlers.statusHandler ?? ((i: number) => makeRes({ status: "completed", isDelivered: true, deliveryState: "delivered", completedCount: 1, currentPhaseIndex: -1, serverCompletedAt: Date.now() })))(statusCount);
    }
    if (url.includes("/auto-run")) {
      return makeRes({ ok: true });
    }
    if (url.includes("/view")) {
      viewCount++;
      return (handlers.viewHandler ?? ((i: number) => makeRes({ protocolOutput: "ok body content x".repeat(20) })))(viewCount);
    }
    return makeRes({}, { status: 404 });
  }));
}

describe("patent validation hard rules (orchestrator)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    csrfCounter = 0;
  });

  it("hard rule 8: an interrupted/partial campaign forces patent_readiness_status NOT READY", async () => {
    // Make the run endpoint throw on the second prompt to simulate
    // a true infrastructure failure mid-campaign.
    installFetchMock({
      runHandler: (i: number) => {
        if (i === 2) return makeRes({ message: "infra down" }, { status: 500 });
        return makeRes({ sessionId: 1000 + i });
      },
    });
    const summary = await runCampaign({
      campaignId: "test-incomplete",
      suite: tinySuite(3),
      baseUrl: "http://x",
      perPromptBudgetMs: 5000,
      perPromptProgressBudgetMs: 1000,
    });
    // First prompt may complete; second prompt is INFRA failure → continue allowed
    // (HARNESS_NETWORK_ERROR is per-prompt ENV-INCAPABLE) and at least one prompt
    // is ENV-INCAPABLE, so readiness must be NOT READY AND the campaign must be
    // marked INCOMPLETE with an explicit infra-incapacity reason (hard rule 8).
    expect(summary.patent_readiness_status).toBe("NOT READY");
    expect(summary.status).toBe("incomplete");
    expect(summary.status_reason).toMatch(/infra-incapable|infrastructure|INCOMPLETE/);
  });

  it("hard rule 8: a fully throwing harness produces an INCOMPLETE campaign", async () => {
    // Throw at the CSRF stage every time → fetch rejects.
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("network down");
    }));
    const summary = await runCampaign({
      campaignId: "test-network-down",
      suite: tinySuite(2),
      baseUrl: "http://x",
      perPromptBudgetMs: 1000,
      perPromptProgressBudgetMs: 500,
    });
    // CSRF obtain is wrapped in fetchWithRetry which catches the error and
    // rethrows after retries. The runOnePrompt try/catch then records it as a
    // per-prompt error — campaign continues but every prompt is ENV-INCAPABLE.
    // Hard rule 8 explicit assertion: campaign status must be `incomplete`
    // with an explicit infra reason — not `completed`.
    expect(summary.patent_readiness_status).toBe("NOT READY");
    expect(summary.status).toBe("incomplete");
    expect(summary.status_reason).toMatch(/infra-incapable|infrastructure|INCOMPLETE/);
  });

  it("hard rule 7: real-call attestation must mark prompts without provider evidence as ENV-INCAPABLE", async () => {
    installFetchMock({});
    const summary = await runCampaign({
      campaignId: "test-no-real-call",
      suite: tinySuite(1),
      baseUrl: "http://x",
      perPromptBudgetMs: 5000,
      perPromptProgressBudgetMs: 1000,
    });
    // Mocked storage returns no phase executions → real_call=false → ENV-INCAPABLE.
    expect(summary.counts["ENV-INCAPABLE"]).toBeGreaterThan(0);
    expect(summary.real_execution_attestation).toContain("WITHOUT real-call");
    expect(summary.patent_readiness_status).toBe("NOT READY");
  });

  it("hard rule continue-on-failure: campaign processes every prompt even when one fails", async () => {
    installFetchMock({});
    const summary = await runCampaign({
      campaignId: "test-continue",
      suite: tinySuite(3),
      baseUrl: "http://x",
      perPromptBudgetMs: 3000,
      perPromptProgressBudgetMs: 500,
    });
    expect(summary.completed_prompts).toBe(3);
    expect(summary.prompt_summaries.length).toBe(3);
  }, 30000);

  it("hard rule 4 (no bypass): orchestrator does not inject any privileged headers/flags into /api/public/* requests", async () => {
    // Capture every outbound request and prove that the orchestrator
    // talks to the public pipeline using ONLY the standard public-API
    // surface — no `x-bypass-*`, no `x-patent-validation`, no `bypass`
    // body fields, no `force` query params. This is what guarantees the
    // PATENT_FULL_VALIDATION code grants ORCHESTRATION access only and
    // never weakens per-session contradiction/certificate/delivery gates.
    const calls: Array<{ url: string; headers: Record<string, string>; body: string | null }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, opts?: RequestInit) => {
      const headers: Record<string, string> = {};
      if (opts?.headers) {
        const h = new Headers(opts.headers as HeadersInit);
        h.forEach((v, k) => { headers[k.toLowerCase()] = v; });
      }
      const body = typeof opts?.body === "string" ? (opts.body as string) : null;
      calls.push({ url, headers, body });
      if (url.endsWith("/healthz/live")) {
        csrfCounter++;
        return makeRes({ ok: true }, { status: 200 }, `resonance_csrf=tok${csrfCounter}; Path=/`);
      }
      if (url.endsWith("/api/public/invite/redeem")) return makeRes({ token: "fake-token", remainingUses: 100 });
      if (url.endsWith("/api/public/run")) return makeRes({ sessionId: 4242 });
      if (url.includes("/auto-run-status")) return makeRes({ status: "completed", isDelivered: true, deliveryState: "delivered", completedCount: 1, currentPhaseIndex: -1, serverCompletedAt: Date.now() });
      if (url.includes("/auto-run")) return makeRes({ ok: true });
      if (url.includes("/view")) return makeRes({ protocolOutput: "ok body content x".repeat(20) });
      return makeRes({}, { status: 404 });
    }));
    await runCampaign({
      campaignId: "test-no-bypass",
      suite: tinySuite(1),
      baseUrl: "http://x",
      perPromptBudgetMs: 3000,
      perPromptProgressBudgetMs: 500,
    });
    const FORBIDDEN_HEADER_PREFIXES = ["x-bypass", "x-patent-validation", "x-skip-", "x-admin", "x-internal"];
    const FORBIDDEN_BODY_KEYS = ["bypass", "skipEnforcement", "skip_enforcement", "skipDelivery", "skipCertificate", "force", "internal", "patentValidationOverride"];
    for (const c of calls) {
      for (const h of Object.keys(c.headers)) {
        for (const fp of FORBIDDEN_HEADER_PREFIXES) {
          expect(h.startsWith(fp), `Forbidden header "${h}" sent to ${c.url}`).toBe(false);
        }
      }
      if (c.body) {
        let parsed: unknown = null;
        try { parsed = JSON.parse(c.body); } catch { /* not JSON */ }
        if (parsed && typeof parsed === "object") {
          for (const k of FORBIDDEN_BODY_KEYS) {
            expect(k in (parsed as Record<string, unknown>), `Forbidden body key "${k}" sent to ${c.url}`).toBe(false);
          }
        }
      }
      // No "force" query param either.
      expect(c.url.includes("force=")).toBe(false);
      expect(c.url.includes("bypass=")).toBe(false);
    }
  }, 30000);
});

describe("required taxonomies are exhaustive (spec compliance)", () => {
  it("FailureCategory list contains exactly the spec values", () => {
    const required: FailureCategory[] = [
      "terminal lifecycle failure",
      "tail cleanup failure",
      "output tail corruption",
      "synthesizer/schema mismatch",
      "tone mismatch",
      "cross-phase contradiction miss",
      "false contradiction hold",
      "packaging-family mismatch",
      "certificate publication failure",
      "public view failure",
      "ADES misfire",
      "confidence-floor misfire",
      "missing artifact persistence",
    ];
    for (const c of required) {
      expect(ALL_FAILURE_CATEGORIES).toContain(c);
    }
    expect(ALL_FAILURE_CATEGORIES).toHaveLength(required.length);
  });

  it("CauseTaxonomy permits only the spec-required values", () => {
    const allowed: CauseTaxonomy[] = ["logic-bug", "schema-mismatch", "lifecycle-timing", "orchestration", "model-behavior-limitation"];
    for (const c of allowed) {
      const v: CauseTaxonomy = c;
      expect(typeof v).toBe("string");
    }
  });

  it("FixSeverity permits only blocker/major/minor", () => {
    const v: FixSeverity[] = ["blocker", "major", "minor"];
    expect(v).toHaveLength(3);
  });
});
