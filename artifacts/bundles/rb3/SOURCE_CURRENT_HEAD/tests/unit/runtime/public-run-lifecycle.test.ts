import { describe, expect, it, vi } from "vitest";
import {
  PublicRunRequestLifecycle,
  canWritePublicRunResponse,
} from "../../../server/lib/runtime/public-run-lifecycle";

describe("PublicRunRequestLifecycle", () => {
  it("cancels a disconnect before durable acceptance", () => {
    const lifecycle = new PublicRunRequestLifecycle();
    expect(lifecycle.observeDisconnect()).toBe("cancel_before_acceptance");
    expect(lifecycle.shouldCancelBeforeAcceptance()).toBe(true);
    expect(lifecycle.shouldAttemptAcceptanceResponse()).toBe(false);
  });

  it("treats disconnect after durable acceptance as detach, never cancellation", () => {
    const onDetach = vi.fn();
    const lifecycle = new PublicRunRequestLifecycle({ onDetachAfterAcceptance: onDetach });
    lifecycle.markDurablyAccepted(42);

    expect(lifecycle.observeDisconnect()).toBe("detach_after_acceptance");
    expect(lifecycle.shouldCancelBeforeAcceptance()).toBe(false);
    expect(lifecycle.snapshot().detachedAfterAcceptance).toBe(true);
    expect(onDetach).toHaveBeenCalledTimes(1);
    expect(onDetach).toHaveBeenCalledWith(42);
  });

  it("lets a successful durable commit win a disconnect race", () => {
    const onDetach = vi.fn();
    const lifecycle = new PublicRunRequestLifecycle({ onDetachAfterAcceptance: onDetach });
    lifecycle.observeDisconnect();

    const snapshot = lifecycle.markDurablyAccepted(77);
    expect(snapshot.phase).toBe("durably_accepted");
    expect(snapshot.detachedAfterAcceptance).toBe(true);
    expect(lifecycle.shouldCancelBeforeAcceptance()).toBe(false);
    expect(onDetach).toHaveBeenCalledWith(77);
  });

  it("is idempotent for duplicate close events", () => {
    const onDetach = vi.fn();
    const lifecycle = new PublicRunRequestLifecycle({ onDetachAfterAcceptance: onDetach });
    lifecycle.markDurablyAccepted(9);
    expect(lifecycle.observeDisconnect()).toBe("detach_after_acceptance");
    expect(lifecycle.observeDisconnect()).toBe("already_handled");
    expect(onDetach).toHaveBeenCalledTimes(1);
  });

  it("requires a durable session before recording delivery", () => {
    const lifecycle = new PublicRunRequestLifecycle();
    expect(() => lifecycle.markAcceptanceDelivered()).toThrow(/before durable session creation/);
    lifecycle.markDurablyAccepted(1);
    expect(lifecycle.markAcceptanceDelivered().acceptanceDelivered).toBe(true);
  });
});

describe("canWritePublicRunResponse", () => {
  it("rejects ended or destroyed responses", () => {
    expect(canWritePublicRunResponse({ writableEnded: true })).toBe(false);
    expect(canWritePublicRunResponse({ destroyed: true })).toBe(false);
    expect(canWritePublicRunResponse({ writableEnded: false, destroyed: false })).toBe(true);
  });
});
