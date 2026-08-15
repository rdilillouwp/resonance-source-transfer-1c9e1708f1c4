/**
 * Narrow retry policy for transient runtime read/stream failures.
 *
 * This deliberately does not retry arbitrary application exceptions. It is
 * limited to narrow OS/network read failures that can occur during concurrent
 * stream teardown or a short socket-read interruption. Generic provider
 * timeouts are intentionally excluded: retrying the whole execution coordinator
 * for an ordinary model timeout can duplicate already-completed work.
 */

const RETRYABLE_CODES = new Set([
  "EIO",
  "ECONNRESET",
  "EPIPE",
  "UND_ERR_SOCKET",
]);

const RETRYABLE_MESSAGE_PATTERNS: readonly RegExp[] = [
  /\bEIO:\s*i\/o error,\s*read\b/i,
  /\bECONNRESET\b/i,
  /\bEPIPE\b/i,
  /\bsocket (?:closed|hang up|reset)\b/i,
];

export interface RuntimeErrorDetails {
  errorClass: string;
  errorCode: string | null;
  errorMessage: string;
  stackPreview: string | null;
}

export function getRuntimeErrorDetails(error: unknown): RuntimeErrorDetails {
  const record = error !== null && typeof error === "object"
    ? error as Record<string, unknown>
    : null;
  const errorClass = error instanceof Error
    ? (error.name || error.constructor?.name || "Error")
    : typeof record?.name === "string"
      ? record.name
      : "Unknown";
  const errorCode = typeof record?.code === "string"
    ? record.code
    : typeof record?.errno === "string"
      ? record.errno
      : null;
  const errorMessage = error instanceof Error
    ? error.message
    : typeof record?.message === "string"
      ? record.message
      : String(error);
  const stack = error instanceof Error && typeof error.stack === "string"
    ? error.stack
    : null;
  return {
    errorClass,
    errorCode,
    errorMessage,
    stackPreview: stack ? stack.split("\n").slice(0, 16).join("\n") : null,
  };
}

export function isRetryableTransientInfrastructureError(error: unknown): boolean {
  const details = getRuntimeErrorDetails(error);
  if (details.errorCode && RETRYABLE_CODES.has(details.errorCode)) return true;
  return RETRYABLE_MESSAGE_PATTERNS.some((pattern) => pattern.test(details.errorMessage));
}

export interface TransientInfrastructureRetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  source: string;
  onRetry?: (details: RuntimeErrorDetails & {
    source: string;
    attempt: number;
    maxAttempts: number;
    delayMs: number;
  }) => void | Promise<void>;
}

export async function withTransientInfrastructureRetry<T>(
  operation: () => Promise<T>,
  options: TransientInfrastructureRetryOptions,
): Promise<T> {
  const maxAttempts = Math.max(1, Math.floor(options.maxAttempts ?? 3));
  const baseDelayMs = Math.max(0, Math.floor(options.baseDelayMs ?? 75));
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!isRetryableTransientInfrastructureError(error) || attempt >= maxAttempts) {
        throw error;
      }
      const delayMs = baseDelayMs * (2 ** (attempt - 1));
      const details = getRuntimeErrorDetails(error);
      await options.onRetry?.({
        ...details,
        source: options.source,
        attempt,
        maxAttempts,
        delayMs,
      });
      if (delayMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  throw lastError;
}
