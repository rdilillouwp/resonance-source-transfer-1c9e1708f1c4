// Task #1104 — Codebase-wide hang and watchdog audit.
//
// `nodemailer.Transporter#sendMail()` does not honour its own
// `connectionTimeout` setting once a TCP connection is established —
// a stalled SMTP server can pin the request indefinitely (verification
// emails, password resets, ops alerts). This wrapper enforces a hard
// wall-clock ceiling via Promise.race and supports a single retry on
// transient failures (network errors, 4xx temporary DSNs).
//
// Used by:
//   - server/auth-routes.ts (verification + password-reset emails)
//   - server/lib/email-service.ts (run lifecycle + ops alerts)
//
// Defaults: 10s ceiling, one retry with 1s backoff on transient errors.

import type { Transporter, SendMailOptions } from "nodemailer";

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_RETRY_BACKOFF_MS = 1_000;

export class EmailSendTimeoutError extends Error {
  constructor(public readonly timeoutMs: number) {
    super(`SMTP sendMail timed out after ${timeoutMs}ms`);
    this.name = "EmailSendTimeoutError";
  }
}

// Task #1104 — duplicate-send guard.
//
// IMPORTANT: we deliberately do NOT retry on EmailSendTimeoutError.
// When sendMail() times out, Promise.race abandons the in-flight promise
// but the underlying SMTP transaction may still be mid-DATA on the
// server side. Retrying would risk a double delivery (verification email
// twice, ops alert twice, etc.). The wall-clock ceiling exists to free
// the *caller*; the retry exists for true transport-level failures
// where we know the message did NOT touch the SMTP server's queue
// (TCP refused/reset before banner, DNS failure, greylist 4xx response
// returned BEFORE message acceptance).
//
// Result: timeout = caller observes failure, no retry, no risk of dup.
//         Transient transport error before acceptance = retry once.
function isTransientSmtpError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  // Explicitly exclude timeouts to prevent duplicate delivery.
  if (err.name === "EmailSendTimeoutError") return false;
  const m = err.message.toLowerCase();
  if (
    m.includes("etimedout") ||
    m.includes("econnreset") ||
    m.includes("econnrefused") ||
    m.includes("enotfound") ||
    m.includes("network") ||
    m.includes("greylist")
  ) return true;
  // Nodemailer surfaces SMTP response codes on err.responseCode.
  // 4xx response codes returned BEFORE the message body is accepted
  // are safe to retry; 4xx after DATA acceptance is rare in practice
  // and we accept the small false-positive risk.
  const code = (err as unknown as { responseCode?: number }).responseCode;
  if (typeof code === "number" && code >= 400 && code < 500) return true;
  return false;
}

export interface SendMailWithTimeoutOptions {
  timeoutMs?: number;
  retry?: boolean;
  retryBackoffMs?: number;
}

export async function sendMailWithTimeout(
  transporter: Transporter,
  mail: SendMailOptions,
  opts: SendMailWithTimeoutOptions = {},
): Promise<unknown> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const allowRetry = opts.retry ?? true;
  const backoff = opts.retryBackoffMs ?? DEFAULT_RETRY_BACKOFF_MS;

  const attempt = async (): Promise<unknown> => {
    let timer: NodeJS.Timeout | null = null;
    try {
      return await Promise.race([
        transporter.sendMail(mail),
        new Promise((_resolve, reject) => {
          timer = setTimeout(() => reject(new EmailSendTimeoutError(timeoutMs)), timeoutMs);
          if (timer && typeof timer.unref === 'function') timer.unref();
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  try {
    return await attempt();
  } catch (err) {
    if (!allowRetry || !isTransientSmtpError(err)) throw err;
    console.warn(`[EMAIL] sendMail transient failure (${err instanceof Error ? err.message : String(err)}) — retrying once after ${backoff}ms`);
    await new Promise(r => setTimeout(r, backoff));
    return await attempt();
  }
}
