// ═══════════════════════════════════════════════════════════════════════════
// Task #1358 — synthesis_status hardened enum invariant.
//
// Pins the hardened synthesis-status enum vocabulary used by the snake_case
// synthesis-metadata contract written from both terminal write sites in
// `server/routes.ts` (sequential-loop fallback + safety-net):
//
//   succeeded
//   succeeded_after_recovery
//   failed_recoverable
//   failed_terminal
//   skipped_with_reason
//   not_started      (pre-terminal, never written by routes.ts terminal sites)
//   running          (pre-terminal, never written by routes.ts terminal sites)
//
// The previous implementation wrote the soft "completed | completed_degraded |
// failed" vocabulary which does not match the hardening contract that
// downstream watchdog/terminalization consumers rely on. This test reproduces
// the same status-derivation logic used at both terminal write sites and
// asserts the resulting value belongs to the hardened set.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";

const HARDENED_TERMINAL_STATUS = new Set([
  "succeeded",
  "succeeded_after_recovery",
  "failed_recoverable",
  "failed_terminal",
  "skipped_with_reason",
]);

type SynthLike = {
  qualityPass: boolean;
  resynthesized: boolean;
  synthesisAttemptCount: number;
  outputChars: number;
};

// Mirror of the status-derivation expression at both routes.ts terminal sites.
function deriveSynthesisStatus(s: SynthLike): string {
  return s.qualityPass && s.outputChars > 0
    ? (s.resynthesized || s.synthesisAttemptCount > 1
        ? "succeeded_after_recovery"
        : "succeeded")
    : (s.outputChars > 0 ? "failed_recoverable" : "failed_terminal");
}

describe("Task #1358 — synthesis_status hardened enum at terminal write sites", () => {
  it("clean first-attempt success → 'succeeded'", () => {
    const v = deriveSynthesisStatus({ qualityPass: true, resynthesized: false, synthesisAttemptCount: 1, outputChars: 1200 });
    expect(v).toBe("succeeded");
    expect(HARDENED_TERMINAL_STATUS.has(v)).toBe(true);
  });

  it("success after resynthesize → 'succeeded_after_recovery'", () => {
    const v = deriveSynthesisStatus({ qualityPass: true, resynthesized: true, synthesisAttemptCount: 2, outputChars: 1200 });
    expect(v).toBe("succeeded_after_recovery");
    expect(HARDENED_TERMINAL_STATUS.has(v)).toBe(true);
  });

  it("success after multiple attempts (no resynth flag) → 'succeeded_after_recovery'", () => {
    const v = deriveSynthesisStatus({ qualityPass: true, resynthesized: false, synthesisAttemptCount: 3, outputChars: 800 });
    expect(v).toBe("succeeded_after_recovery");
  });

  it("quality fail with non-empty output → 'failed_recoverable'", () => {
    const v = deriveSynthesisStatus({ qualityPass: false, resynthesized: false, synthesisAttemptCount: 1, outputChars: 50 });
    expect(v).toBe("failed_recoverable");
    expect(HARDENED_TERMINAL_STATUS.has(v)).toBe(true);
  });

  it("quality fail with empty output → 'failed_terminal'", () => {
    const v = deriveSynthesisStatus({ qualityPass: false, resynthesized: false, synthesisAttemptCount: 1, outputChars: 0 });
    expect(v).toBe("failed_terminal");
    expect(HARDENED_TERMINAL_STATUS.has(v)).toBe(true);
  });

  it("never emits the soft / pre-hardening vocabulary", () => {
    const cases: SynthLike[] = [
      { qualityPass: true,  resynthesized: false, synthesisAttemptCount: 1, outputChars: 1200 },
      { qualityPass: true,  resynthesized: true,  synthesisAttemptCount: 2, outputChars: 1200 },
      { qualityPass: false, resynthesized: false, synthesisAttemptCount: 1, outputChars: 50 },
      { qualityPass: false, resynthesized: false, synthesisAttemptCount: 1, outputChars: 0 },
    ];
    const SOFT_VOCAB = new Set(["completed", "completed_degraded", "failed"]);
    for (const c of cases) {
      const v = deriveSynthesisStatus(c);
      expect(SOFT_VOCAB.has(v)).toBe(false);
      expect(HARDENED_TERMINAL_STATUS.has(v)).toBe(true);
    }
  });
});
