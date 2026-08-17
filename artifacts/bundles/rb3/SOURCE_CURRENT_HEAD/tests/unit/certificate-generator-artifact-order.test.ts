import { beforeEach, describe, expect, it, vi } from "vitest";

const storageMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getAuditLogs: vi.fn(),
  getSymbolExtractionsBySession: vi.fn(),
  touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
  updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/storage", () => ({
  storage: storageMocks,
}));

import { generateCertificate } from "../../server/lib/certificate-generator";

const SESSION_ID = 7301;

function phaseLog(args: {
  id: number;
  phaseId: string;
  output: string;
  createdAt: string;
  details?: Record<string, unknown>;
}) {
  return {
    id: args.id,
    sessionId: SESSION_ID,
    action: "phase_passed",
    output: args.output,
    prompt: null,
    createdAt: new Date(args.createdAt),
    details: {
      phaseId: args.phaseId,
      ...args.details,
    },
  };
}

describe("certificate partial-output artifact ordering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storageMocks.getSession.mockResolvedValue({
      id: SESSION_ID,
      status: "failed",
      phaseRoute: ["phase_01", "phase_02", "phase_03"],
      createdAt: new Date("2026-07-19T12:00:00.000Z"),
      provider: "openai",
    });
    storageMocks.getSymbolExtractionsBySession.mockResolvedValue([]);
  });

  it("uses the newest eligible artifact when storage returns logs newest-first", async () => {
    const newestOutput = `NEWEST ELIGIBLE ARTIFACT — ${"specific decision analysis and a concrete next action. ".repeat(4)}`;
    const oldestOutput = `OLDEST ELIGIBLE ARTIFACT — ${"older reasoning that must not be selected for publication. ".repeat(4)}`;

    storageMocks.getAuditLogs.mockResolvedValue([
      phaseLog({
        id: 203,
        phaseId: "phase_03",
        output: newestOutput,
        createdAt: "2026-07-19T12:03:00.000Z",
      }),
      phaseLog({
        id: 201,
        phaseId: "phase_01",
        output: oldestOutput,
        createdAt: "2026-07-19T12:01:00.000Z",
      }),
    ]);

    const certificate = await generateCertificate(SESSION_ID);

    expect(certificate.document).toContain("NEWEST ELIGIBLE ARTIFACT");
    expect(certificate.document).not.toContain("OLDEST ELIGIBLE ARTIFACT");
  });

  it("skips an invalid newest artifact and uses the newest earlier eligible artifact", async () => {
    const validFallback = `LATEST CLEAN ARTIFACT — ${"grounded analysis with actionable and session-specific guidance. ".repeat(4)}`;
    const olderOutput = `STALE CLEAN ARTIFACT — ${"valid but superseded reasoning from an earlier phase execution. ".repeat(4)}`;
    const timedOutOutput = `[PHASE TIMED OUT] ${"this placeholder must never become certificate output. ".repeat(4)}`;

    storageMocks.getAuditLogs.mockResolvedValue([
      phaseLog({
        id: 305,
        phaseId: "phase_03",
        output: timedOutOutput,
        createdAt: "2026-07-19T12:05:00.000Z",
        details: { phaseStatus: "timed_out", synthesisEligible: false },
      }),
      phaseLog({
        id: 304,
        phaseId: "phase_02",
        output: validFallback,
        createdAt: "2026-07-19T12:04:00.000Z",
      }),
      phaseLog({
        id: 301,
        phaseId: "phase_01",
        output: olderOutput,
        createdAt: "2026-07-19T12:01:00.000Z",
      }),
    ]);

    const certificate = await generateCertificate(SESSION_ID);

    expect(certificate.document).toContain("LATEST CLEAN ARTIFACT");
    expect(certificate.document).not.toContain("PHASE TIMED OUT");
    expect(certificate.document).not.toContain("STALE CLEAN ARTIFACT");
  });
});
