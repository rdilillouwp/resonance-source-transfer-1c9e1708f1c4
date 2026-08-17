/**
 * Validation Platform — Phase E: Pre-Governance Observation Hook
 *
 * Non-invasive observation hook that captures the raw synthesis output
 * at the precise point BEFORE language sharpening, finalization gate,
 * ECPE, and any downstream governance transforms run.
 *
 * ARCHITECTURE CONTRACT
 * - Uses Node.js AsyncLocalStorage so the hook is tied to a specific async
 *   execution context. Production calls that do not register a capture context
 *   are completely unaffected (the store returns undefined outside the scope).
 * - The hook is fire-and-forget from the synthesizer's perspective — it never
 *   throws, never blocks the production path.
 * - Benchmark consumers register a capture callback using withPreGovernanceCapture()
 *   and wrap a session execution inside it. Any synthesis that runs within that
 *   async context will emit its pre-sharpening output to the callback.
 *
 * USAGE (benchmark only)
 *   let captured: PreGovernanceSynthesisCapture | null = null;
 *   await withPreGovernanceCapture((c) => { captured = c; }, async () => {
 *     await runFullResonanceSession(prompt);
 *   });
 *   // captured.preSharpeningOutput is now available
 *
 * PRODUCTION SAFETY
 * - No capture context is ever registered in the production path.
 * - The hook call in final-answer-synthesizer is inside a try/catch that
 *   swallows all errors to ensure production synthesis is never interrupted.
 * - The hook only activates if preSharpeningOutput is non-empty.
 */

import { AsyncLocalStorage } from "node:async_hooks";

// ── Capture types ──────────────────────────────────────────────────────────────

export interface PreGovernanceSynthesisCapture {
  /**
   * The raw synthesized output immediately after the synthesis LLM call,
   * BEFORE language sharpening and all governance post-processing.
   */
  preSharpeningOutput: string;
  /** ISO timestamp when the capture fired */
  capturedAt: string;
  /** Optional: session ID if available from synthesis context */
  sessionId?: string | null;
}

type PreGovernanceCaptureCallback = (capture: PreGovernanceSynthesisCapture) => void;

interface PreGovernanceCaptureContext {
  callback: PreGovernanceCaptureCallback;
}

// ── AsyncLocalStorage store ────────────────────────────────────────────────────

const _preGovStore = new AsyncLocalStorage<PreGovernanceCaptureContext>();

// ── Internal emitter (called from final-answer-synthesizer) ───────────────────

/**
 * Emit a pre-governance capture event.
 *
 * Called from final-answer-synthesizer.ts immediately before
 * applyFinalLanguageSharpening runs. This function is intentionally:
 *   - Synchronous (to not add async overhead to the production path)
 *   - No-op when no capture context is registered
 *   - Swallowed by the synthesizer's try/catch — never propagates errors
 *
 * @internal Not for direct use outside final-answer-synthesizer.ts
 */
export function _emitPreGovernanceCapture(
  preSharpeningOutput: string,
  sessionId?: string | null,
): void {
  if (!preSharpeningOutput || preSharpeningOutput.trim().length === 0) return;
  const ctx = _preGovStore.getStore();
  if (!ctx) return;
  try {
    ctx.callback({
      preSharpeningOutput,
      capturedAt: new Date().toISOString(),
      sessionId,
    });
  } catch {
    // Benchmark callback errors must never propagate into the production path.
  }
}

// ── Public API (benchmark use only) ───────────────────────────────────────────

/**
 * Run `fn` inside a pre-governance capture context.
 *
 * Any call to synthesizeFinalAnswer that runs within the async context of `fn`
 * will fire `callback` with the raw synthesis output before language sharpening.
 *
 * Only one capture fires per synthesis invocation (the first substantive output).
 * If synthesis is retried internally, only the final accepted output fires.
 *
 * @param callback Receives the pre-governance synthesis capture
 * @param fn The async function to run inside the capture context
 */
export async function withPreGovernanceCapture<T>(
  callback: PreGovernanceCaptureCallback,
  fn: () => Promise<T>,
): Promise<T> {
  return _preGovStore.run({ callback }, fn);
}

/**
 * Returns true if a pre-governance capture context is currently active.
 * Useful for benchmark infrastructure that wants to confirm the hook is set up.
 */
export function isPreGovernanceCaptureActive(): boolean {
  return _preGovStore.getStore() !== undefined;
}

/**
 * Returns a diagnostic status object for the pre-governance hook.
 * Never includes captured prompt text or output content.
 */
export function getPreGovernanceHookStatus(): {
  hookInstalled: boolean;
  captureContextActive: boolean;
  description: string;
} {
  const captureContextActive = _preGovStore.getStore() !== undefined;
  return {
    hookInstalled: true,
    captureContextActive,
    description: captureContextActive
      ? "A pre-governance capture context is active in the current async chain."
      : "No pre-governance capture context is active. Use withPreGovernanceCapture() to set one up.",
  };
}
