// Task #2468: Replay-safe PayPal capture — bounded retry worker.
//
// processPaypalRetries() is called on a 5-minute interval (registered in server/index.ts).
// It queries all failed_retryable rows whose next_retry_at is in the past, attempts a fresh
// PayPal capture using the existing paypalOrderId if available (or creates a new order), then
// updates the row to succeeded | failed_retryable (with incremented backoff) | failed_terminal.
//
// Backoff: 2^attemptCount minutes (attempt 1 → 2min, 2 → 4min, 3 → 8min, 4 → 16min).
// Cap: 5 attempts total — after the 5th failure the row is promoted to failed_terminal.
//
// Safety: the function is idempotent per row — the idempotency_key unique constraint means
// re-inserting the same charge is always a no-op at the DB level.

import { storage } from "../storage";
import { captureOrder, classifyCaptureError } from "./paypal-service";

const MAX_ATTEMPTS = 5;

// Retry batch size: process at most this many rows per invocation to bound wall-clock time.
const BATCH_LIMIT = 20;

// Jitter factor (±10%) to spread retries across processes.
function jitteredDelayMs(baseMs: number): number {
  const jitter = baseMs * 0.1 * (Math.random() * 2 - 1);
  return Math.round(baseMs + jitter);
}

export async function processPaypalRetries(): Promise<void> {
  let rows;
  try {
    rows = await storage.getRetryablePaypalCaptureAttempts(BATCH_LIMIT);
  } catch (err) {
    console.error("[PAYPAL-RETRY] Failed to query retryable capture attempts:", err);
    return;
  }

  if (rows.length === 0) return;
  console.log(`[PAYPAL-RETRY] Processing ${rows.length} retryable PayPal capture attempt(s)`);

  for (const attempt of rows) {
    const nextAttemptCount = attempt.attemptCount + 1;

    // Hard cap: exhaust → terminal.
    if (attempt.attemptCount >= MAX_ATTEMPTS) {
      try {
        await storage.updatePaypalCaptureAttempt(attempt.id, {
          status: "failed_terminal",
          lastErrorClass: "max_attempts_exceeded",
          nextRetryAt: null,
        });
        console.warn(
          `[PAYPAL-RETRY] Attempt ${attempt.id} exhausted after ${attempt.attemptCount} tries — marked failed_terminal`,
        );
      } catch (updateErr) {
        console.error(`[PAYPAL-RETRY] Failed to mark attempt ${attempt.id} terminal:`, updateErr);
      }
      continue;
    }

    // We need a paypalOrderId to capture. If we don't have one (order creation failed
    // on the first try) we cannot do anything here — skip and let the operator investigate.
    if (!attempt.paypalOrderId) {
      console.warn(
        `[PAYPAL-RETRY] Attempt ${attempt.id} has no paypalOrderId — cannot retry capture; marking failed_terminal`,
      );
      try {
        await storage.updatePaypalCaptureAttempt(attempt.id, {
          status: "failed_terminal",
          lastErrorClass: "no_order_id",
          nextRetryAt: null,
        });
      } catch (updateErr) {
        console.error(`[PAYPAL-RETRY] Failed to mark no-order attempt ${attempt.id} terminal:`, updateErr);
      }
      continue;
    }

    try {
      const captured = await captureOrder(attempt.paypalOrderId);

      if (captured && captured.status === "COMPLETED") {
        await storage.updatePaypalCaptureAttempt(attempt.id, {
          status: "succeeded",
          paypalCaptureId: captured.id ?? null,
          providerResponseId: captured.id ?? null,
          attemptCount: nextAttemptCount,
          lastErrorClass: null,
          nextRetryAt: null,
        });
        console.log(
          `[PAYPAL-RETRY] Attempt ${attempt.id} succeeded on retry ${nextAttemptCount} (order=${attempt.paypalOrderId})`,
        );
      } else {
        const captureStatus = captured?.status || "unknown";
        const errorClass = classifyCaptureError(captureStatus);
        const backoffMs = jitteredDelayMs(Math.pow(2, nextAttemptCount) * 60_000);

        await storage.updatePaypalCaptureAttempt(attempt.id, {
          status: nextAttemptCount >= MAX_ATTEMPTS ? "failed_terminal" : errorClass,
          attemptCount: nextAttemptCount,
          lastErrorClass: captureStatus,
          nextRetryAt:
            nextAttemptCount >= MAX_ATTEMPTS || errorClass === "failed_terminal"
              ? null
              : new Date(Date.now() + backoffMs),
        });
        console.warn(
          `[PAYPAL-RETRY] Attempt ${attempt.id} retry ${nextAttemptCount} failed: status=${captureStatus} errorClass=${errorClass}`,
        );
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      const errorClass = classifyCaptureError(errorMsg);
      const backoffMs = jitteredDelayMs(Math.pow(2, nextAttemptCount) * 60_000);

      try {
        await storage.updatePaypalCaptureAttempt(attempt.id, {
          status: nextAttemptCount >= MAX_ATTEMPTS ? "failed_terminal" : errorClass,
          attemptCount: nextAttemptCount,
          lastErrorClass: errorMsg.slice(0, 255),
          nextRetryAt:
            nextAttemptCount >= MAX_ATTEMPTS || errorClass === "failed_terminal"
              ? null
              : new Date(Date.now() + backoffMs),
        });
      } catch (updateErr) {
        console.error(`[PAYPAL-RETRY] Failed to update attempt ${attempt.id} after catch:`, updateErr);
      }
      console.error(`[PAYPAL-RETRY] Attempt ${attempt.id} retry ${nextAttemptCount} threw:`, err);
    }
  }
}
