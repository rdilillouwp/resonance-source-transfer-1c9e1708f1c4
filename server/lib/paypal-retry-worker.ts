/**
 * Automatic overage capture is disabled for this release.
 *
 * Historical pending/retryable attempts were created without a provable
 * vaulted-payment setup receipt or a provider request identity. Retrying them
 * could charge a customer twice. The worker therefore performs a one-way
 * quarantine only and never invokes PayPal.
 */
import { storage } from "../storage";

const BATCH_LIMIT = 100;

export async function processPaypalRetries(): Promise<void> {
  let total = 0;
  while (true) {
    const quarantined = await storage.quarantineUnverifiablePaypalCaptureAttempts(BATCH_LIMIT);
    total += quarantined;
    if (quarantined < BATCH_LIMIT) break;
  }
  if (total > 0) {
    console.warn(
      `[PAYPAL-RETRY] Quarantined ${total} unverifiable overage capture attempt(s); no provider calls were made`,
    );
  }
}
