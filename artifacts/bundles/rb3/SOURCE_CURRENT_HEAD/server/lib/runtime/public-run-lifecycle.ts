/**
 * Request-lifecycle contract for POST /api/public/run.
 *
 * A client disconnect has two materially different meanings:
 *   1. Before a session has been durably created, the request is cancelled and
 *      must not consume a run credit or start model execution.
 *   2. After durable session creation, the HTTP connection is only a delivery
 *      channel.  Disconnecting detaches the client; the durable background run
 *      continues and remains queryable by session id.
 *
 * This state machine is intentionally independent of Express and storage so it
 * can be tested deterministically and reused by any future run ingress route.
 */
export type PublicRunLifecyclePhase =
  | "pre_acceptance"
  | "durably_accepted"
  | "acceptance_delivered"
  | "completed";

export type PublicRunDisconnectDisposition =
  | "cancel_before_acceptance"
  | "detach_after_acceptance"
  | "already_handled";

export interface PublicRunLifecycleSnapshot {
  phase: PublicRunLifecyclePhase;
  sessionId: number | null;
  disconnectObserved: boolean;
  disconnectedBeforeAcceptance: boolean;
  detachedAfterAcceptance: boolean;
  acceptanceDelivered: boolean;
}

export interface PublicRunLifecycleCallbacks {
  onDetachAfterAcceptance?: (sessionId: number) => void;
}

export class PublicRunRequestLifecycle {
  private phase: PublicRunLifecyclePhase = "pre_acceptance";
  private sessionId: number | null = null;
  private disconnectObserved = false;
  private disconnectedBeforeAcceptance = false;
  private detachedAfterAcceptance = false;
  private acceptanceDelivered = false;
  private detachCallbackFired = false;

  constructor(private readonly callbacks: PublicRunLifecycleCallbacks = {}) {}

  observeDisconnect(): PublicRunDisconnectDisposition {
    if (this.disconnectObserved) return "already_handled";
    this.disconnectObserved = true;

    if (this.phase === "pre_acceptance") {
      this.disconnectedBeforeAcceptance = true;
      return "cancel_before_acceptance";
    }

    this.detachedAfterAcceptance = true;
    this.fireDetachCallback();
    return "detach_after_acceptance";
  }

  /**
   * Mark the point at which the session row and its initial audit records have
   * committed.  If a disconnect raced the database commit, durability wins:
   * the request becomes a detached background run rather than an orphaned or
   * double-refunded cancellation.
   */
  markDurablyAccepted(sessionId: number): PublicRunLifecycleSnapshot {
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      throw new Error(`Invalid durable session id: ${sessionId}`);
    }
    if (this.sessionId !== null && this.sessionId !== sessionId) {
      throw new Error(`Public run lifecycle already bound to session ${this.sessionId}`);
    }

    this.sessionId = sessionId;
    if (this.phase === "pre_acceptance") this.phase = "durably_accepted";
    if (this.disconnectObserved) {
      this.detachedAfterAcceptance = true;
      this.fireDetachCallback();
    }
    return this.snapshot();
  }

  markAcceptanceDelivered(): PublicRunLifecycleSnapshot {
    if (this.sessionId === null) {
      throw new Error("Cannot deliver acceptance before durable session creation");
    }
    this.acceptanceDelivered = true;
    if (this.phase !== "completed") this.phase = "acceptance_delivered";
    return this.snapshot();
  }

  markCompleted(): PublicRunLifecycleSnapshot {
    this.phase = "completed";
    return this.snapshot();
  }

  /** True only while a disconnect can still prevent durable session creation. */
  shouldCancelBeforeAcceptance(): boolean {
    return this.phase === "pre_acceptance" && this.disconnectedBeforeAcceptance;
  }

  /**
   * A response can be attempted only when the connection remains attached.
   * The caller must still inspect Express' writableEnded/destroyed flags.
   */
  shouldAttemptAcceptanceResponse(): boolean {
    return this.sessionId !== null && !this.disconnectObserved && this.phase !== "completed";
  }

  snapshot(): PublicRunLifecycleSnapshot {
    return {
      phase: this.phase,
      sessionId: this.sessionId,
      disconnectObserved: this.disconnectObserved,
      disconnectedBeforeAcceptance: this.disconnectedBeforeAcceptance,
      detachedAfterAcceptance: this.detachedAfterAcceptance,
      acceptanceDelivered: this.acceptanceDelivered,
    };
  }

  private fireDetachCallback(): void {
    if (this.detachCallbackFired || this.sessionId === null) return;
    this.detachCallbackFired = true;
    this.callbacks.onDetachAfterAcceptance?.(this.sessionId);
  }
}

export function canWritePublicRunResponse(response: {
  writableEnded?: boolean;
  destroyed?: boolean;
  headersSent?: boolean;
}): boolean {
  return response.writableEnded !== true && response.destroyed !== true;
}
