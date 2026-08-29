import type { IStorage } from "../../storage";
import {
  abortSessionExecution,
  getSessionAbortControllerCount,
  type SessionExecutionAbortCode,
} from "./session-execution-abort";

export interface CanonicalTerminalCommitEffectsInput {
  sessionId: number;
  source: string;
  publicationState?: string | null;
  targetStatus?: string | null;
  abortCode?: SessionExecutionAbortCode;
}

export interface CanonicalTerminalCommitEffectsResult {
  controllerCountBefore: number;
  controllersSignalled: number;
  /** Generation that produced the terminal artifacts/DDC. */
  executionGeneration: number | null;
  /** Row generation after terminal commit invalidated active workers. */
  invalidatedGeneration: number | null;
}

/**
 * Mandatory post-commit effects for every canonical terminal writer.
 *
 * `persistTerminalTruthAtomic` has already committed the terminal tuple and
 * advanced `routeExecutionGeneration` before this function runs.  The
 * generation change is the durable cross-process fence; this hook broadcasts
 * the matching in-process abort and writes an operator-visible receipt.  It must
 * never be called before terminal persistence succeeds.
 */
export async function afterCanonicalTerminalCommit(
  storage: IStorage,
  input: CanonicalTerminalCommitEffectsInput,
): Promise<CanonicalTerminalCommitEffectsResult> {
  const controllerCountBefore = getSessionAbortControllerCount(input.sessionId);
  const controllersSignalled = abortSessionExecution(input.sessionId, {
    code: input.abortCode ?? "canonical_terminal_lock_acquired",
    source: input.source,
  });

  let invalidatedGeneration: number | null = null;
  let executionGeneration: number | null = null;
  try {
    const committedSession = await storage.getSession(input.sessionId);
    invalidatedGeneration = committedSession?.routeExecutionGeneration ?? null;
    const ai = committedSession?.adaptiveIntelligence;
    executionGeneration =
      ai && typeof ai === "object" && typeof (ai as { routeExecutionGeneration?: unknown }).routeExecutionGeneration === "number"
        ? (ai as { routeExecutionGeneration: number }).routeExecutionGeneration
        : invalidatedGeneration === null
          ? null
          : Math.max(0, invalidatedGeneration - 1);
  } catch (error) {
    console.warn(
      `[TERMINAL-COMMIT-EFFECTS] session=${input.sessionId}: session/generation read failed after terminal commit (non-fatal):`,
      error instanceof Error ? error.message : String(error),
    );
    try {
      invalidatedGeneration = await storage.getRouteExecutionGeneration(input.sessionId);
      executionGeneration = invalidatedGeneration === null
        ? null
        : Math.max(0, invalidatedGeneration - 1);
    } catch {
      // The terminal tuple is already durable.  Missing diagnostics are non-fatal.
    }
  }

  const committedAt = new Date().toISOString();
  const details = {
    committedAt,
    source: input.source,
    publicationState: input.publicationState ?? null,
    targetStatus: input.targetStatus ?? null,
    executionGeneration,
    invalidatedGeneration,
    controllerCountBefore,
    controllersSignalled,
    durableFence: "terminal_tuple_plus_route_execution_generation",
  };

  // Mirror the fence receipt into the AI envelope for operators and downstream
  // diagnostics.  This write is not the fence itself — the generation column
  // already committed — and therefore failure is non-fatal.  Deliberately do
  // not overwrite AI.routeExecutionGeneration: it identifies the execution
  // generation that produced the durable delivery candidate.  Advancing it at
  // terminal commit would make that valid candidate look stale on re-read.
  await storage.updateSessionAdaptiveIntelligence(input.sessionId, {
    terminalExecutionFence: {
      generation: invalidatedGeneration,
      executionGeneration,
      invalidatedGeneration,
      appliedAt: committedAt,
      source: input.source,
      targetStatus: input.targetStatus ?? null,
      publicationState: input.publicationState ?? null,
      controllerCountBefore,
      controllersSignalled,
    },
  }).catch((error: unknown) => {
    console.warn(
      `[TERMINAL-COMMIT-EFFECTS] session=${input.sessionId}: AI fence receipt write failed (non-fatal):`,
      error instanceof Error ? error.message : String(error),
    );
  });

  await storage.createAuditLog({
    sessionId: input.sessionId,
    action: "terminal_execution_fence_committed",
    details,
  }).catch((error: unknown) => {
    console.warn(
      `[TERMINAL-COMMIT-EFFECTS] session=${input.sessionId}: fence audit failed (non-fatal):`,
      error instanceof Error ? error.message : String(error),
    );
  });

  return {
    controllerCountBefore,
    controllersSignalled,
    executionGeneration,
    invalidatedGeneration,
  };
}
