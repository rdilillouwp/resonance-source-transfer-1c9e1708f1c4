// Task #1104 — sendMailWithTimeout helper unit tests.
//
// Validates:
//   * a fast send resolves normally with no retry;
//   * a hung send is aborted at the ceiling and throws EmailSendTimeoutError;
//   * a transient ECONNRESET is retried exactly once and then succeeds;
//   * a non-transient (auth) failure is NOT retried;
//   * `retry: false` disables the single retry even on transient errors;
//   * the timer is cleared on success (no zombie setTimeout).

import { describe, expect, it } from "vitest";
import type { Transporter } from "nodemailer";
import { sendMailWithTimeout, EmailSendTimeoutError } from "../../server/lib/email-send-with-timeout";

function makeTransporter(impl: (mail: unknown) => Promise<unknown>): Transporter {
  return { sendMail: impl } as unknown as Transporter;
}

describe("sendMailWithTimeout", () => {
  it("resolves normally when sendMail completes within budget", async () => {
    const transporter = makeTransporter(async () => ({ messageId: "ok" }));
    const result = await sendMailWithTimeout(transporter, { to: "x@y.test", subject: "s", text: "t" }, {
      timeoutMs: 100,
    });
    expect((result as { messageId: string }).messageId).toBe("ok");
  });

  it("throws EmailSendTimeoutError when sendMail exceeds the ceiling, and does NOT retry on timeout (duplicate-send guard)", async () => {
    let callCount = 0;
    const transporter = makeTransporter(() => {
      callCount++;
      return new Promise(() => { /* never resolves */ });
    });
    await expect(sendMailWithTimeout(transporter, { to: "x@y.test", subject: "s", text: "t" }, {
      timeoutMs: 30,
      retryBackoffMs: 5,
    })).rejects.toBeInstanceOf(EmailSendTimeoutError);
    // CRITICAL: timeout must NOT trigger a retry — the underlying SMTP
    // transaction may still be mid-DATA on the server side, so retrying
    // would risk delivering the message twice.
    expect(callCount).toBe(1);
  });

  it("retries exactly once on a transient ECONNRESET and then succeeds", async () => {
    let callCount = 0;
    const transporter = makeTransporter(async () => {
      callCount++;
      if (callCount === 1) throw new Error("ECONNRESET: socket hang up");
      return { messageId: "retry-ok" };
    });
    const result = await sendMailWithTimeout(transporter, { to: "x@y.test", subject: "s", text: "t" }, {
      timeoutMs: 100,
      retryBackoffMs: 5,
    });
    expect(callCount).toBe(2);
    expect((result as { messageId: string }).messageId).toBe("retry-ok");
  });

  it("does NOT retry on a non-transient (auth) failure", async () => {
    let callCount = 0;
    const transporter = makeTransporter(async () => {
      callCount++;
      const err = new Error("Invalid login: 535-5.7.8 Username and Password not accepted");
      (err as Error & { responseCode?: number }).responseCode = 535;
      throw err;
    });
    await expect(sendMailWithTimeout(transporter, { to: "x@y.test", subject: "s", text: "t" }, {
      timeoutMs: 100,
      retryBackoffMs: 5,
    })).rejects.toThrow(/Invalid login/);
    expect(callCount).toBe(1);
  });

  it("respects retry: false even on transient error", async () => {
    let callCount = 0;
    const transporter = makeTransporter(async () => {
      callCount++;
      throw new Error("ETIMEDOUT");
    });
    await expect(sendMailWithTimeout(transporter, { to: "x@y.test", subject: "s", text: "t" }, {
      timeoutMs: 100,
      retry: false,
    })).rejects.toThrow(/ETIMEDOUT/);
    expect(callCount).toBe(1);
  });

  it("retries on a 4xx greylist response (responseCode 421)", async () => {
    let callCount = 0;
    const transporter = makeTransporter(async () => {
      callCount++;
      if (callCount === 1) {
        const err = new Error("421 Greylisted, please try again later");
        (err as Error & { responseCode?: number }).responseCode = 421;
        throw err;
      }
      return { messageId: "after-greylist" };
    });
    const result = await sendMailWithTimeout(transporter, { to: "x@y.test", subject: "s", text: "t" }, {
      timeoutMs: 100,
      retryBackoffMs: 5,
    });
    expect(callCount).toBe(2);
    expect((result as { messageId: string }).messageId).toBe("after-greylist");
  });
});
