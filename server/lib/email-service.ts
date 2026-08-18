import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { storage } from "../storage";
import { generateCertificate } from "./certificate-generator";
import { sendMailWithTimeout } from "./email-send-with-timeout";
import { PUBLICATION_TRUST_COPY } from "@shared/publication-contract";
import {
  resolveCanonicalPublicDelivery,
  type CanonicalPublicDeliveryResult,
} from "./runtime/canonical-public-delivery";

// Task #1104 — every SMTP send now bounded by a hard 10s ceiling with
// a single bounded retry on transient errors (network blip, 4xx
// greylisting). Previously raw `transporter.sendMail()` could pin the
// caller indefinitely if the SMTP server stalled mid-DATA — we saw
// this on ops-alert paths during a production incident.
const SMTP_SEND_TIMEOUT_MS = 10_000;

let transporter: Transporter | null = null;

export function getTransporter(): Transporter | null {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || "587", 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    return null;
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  return transporter;
}

export function getFromAddress(): string {
  return process.env.SMTP_FROM || process.env.SMTP_USER || "noreply@resonance.local";
}

export function isEmailConfigured(): boolean {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

// Task #873 — operator-facing alert dispatch.
//
// Sends a system-level (no session context) email to the operator address
// configured via `OPS_ALERT_EMAIL` (preferred) or `ADMIN_EMAIL` (fallback).
// Used by background workers that need to surface persistent failures —
// e.g. the Gemini receipt-body archive scheduler when N consecutive ticks
// have failed. The function never throws; it returns a NotificationResult
// describing why a send was skipped so the caller can record an audit row.
export async function sendOpsAlert(options: {
  subject: string;
  htmlBody: string;
  textBody: string;
  recipientEmail?: string | null;
}): Promise<NotificationResult> {
  const mailer = getTransporter();
  if (!mailer) {
    return { sent: false, reason: "SMTP not configured" };
  }
  const recipient =
    options.recipientEmail ||
    process.env.OPS_ALERT_EMAIL ||
    process.env.ADMIN_EMAIL ||
    null;
  if (!recipient) {
    return { sent: false, reason: "No operator alert recipient configured (set OPS_ALERT_EMAIL or ADMIN_EMAIL)" };
  }
  try {
    await sendMailWithTimeout(mailer, {
      from: getFromAddress(),
      to: recipient,
      subject: options.subject,
      text: options.textBody,
      html: options.htmlBody,
    }, { timeoutMs: SMTP_SEND_TIMEOUT_MS });
    return { sent: true, email: recipient };
  } catch (err) {
    return { sent: false, reason: `Send failed: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// Task #752: every email no-op (SMTP missing, no recipient, or send failure) writes a
// per-run audit trail row so admins can trace which sessions were affected and why,
// rather than relying on a single boot-time warning.
async function logEmailSendSkipped(
  sessionId: number,
  emailKind: "run_start" | "run_completion" | "stuck_session" | "clarification_timeout",
  reason: "smtp_not_configured" | "no_recipient" | "send_failed",
  detail?: string,
): Promise<void> {
  try {
    await storage.createAuditLog({
      sessionId,
      action: "email_send_skipped",
      details: {
        emailKind,
        reason,
        detail: detail ?? null,
        timestamp: Date.now(),
      },
    });
  } catch (err) {
    console.warn(`[EMAIL] Failed to write email_send_skipped audit row for session ${sessionId}:`, err instanceof Error ? err.message : String(err));
  }
}

async function resolveSessionEmail(sessionId: number): Promise<string | null> {
  const session = await storage.getSession(sessionId);
  if (!session) return null;

  if (session.notifyEmail) return session.notifyEmail;

  if (session.inviteCodeId) {
    const accessRequests = await storage.getAccessRequests();
    const match = accessRequests.find(r => r.inviteCodeId === session.inviteCodeId);
    if (match?.email) return match.email;
  }

  if (session.userSessionId) {
    const orgs = await storage.listOrganizations();
    const org = orgs.find(o => o.userSessionId === session.userSessionId);
    if (org?.contactEmail && !org.contactEmail.endsWith("@resonance.local")) {
      return org.contactEmail;
    }
  }

  return null;
}

function getSessionUrl(sessionId: number): string {
  const domain = process.env.REPLIT_DOMAINS?.split(",")[0] || process.env.REPLIT_DEV_DOMAIN || "localhost:5000";
  const protocol = domain.includes("localhost") ? "http" : "https";
  return `${protocol}://${domain}/session/${sessionId}`;
}

export interface NotificationResult {
  sent: boolean;
  email?: string;
  reason?: string;
}

export interface CompletionNotificationAuthority {
  effectiveStatus: string;
  publicationState: string | null;
  delivery: CanonicalPublicDeliveryResult | null;
}

export interface CompletionNotificationClassification {
  isDeliverableOutcome: boolean;
  isSuccess: boolean;
  isCertifiedOutcome: boolean;
  isAdvisoryOutcome: boolean;
  isWithheldOutcome: boolean;
  isFailedOutcome: boolean;
  isHardlock: boolean;
  isKnowledgeGap: boolean;
  isCancelled: boolean;
}

/**
 * Re-read the terminal tuple and immutable publication before composing a
 * completion notification. A caller-provided status can never authorize a
 * positive label or an answer-bearing certificate attachment.
 */
export async function resolveCompletionNotificationAuthority(
  sessionId: number,
  callerStatus: string,
): Promise<CompletionNotificationAuthority> {
  const session = await storage.getSession(sessionId);
  if (!session) {
    return {
      effectiveStatus: callerStatus,
      publicationState: null,
      delivery: null,
    };
  }

  const activePublication = await storage.getActivePublicationRecord(sessionId);
  return {
    effectiveStatus: typeof session.status === "string" && session.status
      ? session.status
      : callerStatus,
    publicationState: session.publicationState ?? null,
    delivery: resolveCanonicalPublicDelivery(session, activePublication),
  };
}

export function classifyCompletionNotificationAuthority(
  authority: CompletionNotificationAuthority,
): CompletionNotificationClassification {
  const isDeliverableOutcome = authority.delivery?.kind === "deliverable";
  return {
    isDeliverableOutcome,
    isSuccess: isDeliverableOutcome,
    isCertifiedOutcome: isDeliverableOutcome
      && authority.delivery?.publicationState === "certified",
    isAdvisoryOutcome: isDeliverableOutcome
      && authority.delivery?.publicationState === "advisory",
    isWithheldOutcome: authority.publicationState === "withheld",
    isFailedOutcome: authority.publicationState === "failed"
      || authority.effectiveStatus === "failed",
    isHardlock: authority.effectiveStatus === "hardlocked"
      || authority.effectiveStatus === "hardlocked_reviewable",
    isKnowledgeGap: authority.effectiveStatus === "knowledge_gap",
    isCancelled: authority.effectiveStatus === "cancelled",
  };
}

// DEDUP REQUIREMENT (task #700): Every call site of sendRunStartEmail MUST be
// preceded by a `storage.createAuditLogIfAbsent({ action: "run_start_email_sent", ... })`
// guard and must only invoke this function when that call returns `true`.  This prevents
// duplicate start emails when a session is initiated through both the public-run endpoint
// and the admin auto-run endpoint for the same session.  Do NOT call unconditionally.
export async function sendRunStartEmail(
  sessionId: number,
  recipientEmail: string
): Promise<NotificationResult> {
  const mailer = getTransporter();
  if (!mailer) {
    console.log(`[EMAIL] SMTP not configured — skipping start email for session ${sessionId}`);
    await logEmailSendSkipped(sessionId, "run_start", "smtp_not_configured");
    return { sent: false, reason: "SMTP not configured" };
  }

  const sessionUrl = getSessionUrl(sessionId);

  const subject = `Your RESONANCE session #${sessionId} has started`;

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
      <div style="background: #0a0c12; color: #e0e0e0; padding: 24px; border-radius: 8px;">
        <h1 style="font-size: 18px; color: #00e5ff; margin: 0 0 16px 0;">RESONANCE Protocol</h1>
        <h2 style="font-size: 16px; color: #ffffff; margin: 0 0 12px 0;">Session #${sessionId} - STARTED</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #b0b0b0;">Your analysis session has been created and is now processing. You can safely close your browser. We'll send you another email when the session finishes.</p>
        <div style="margin: 20px 0;">
          <a href="${sessionUrl}" style="display: inline-block; background: #00e5ff; color: #0a0c12; text-decoration: none; padding: 10px 24px; border-radius: 4px; font-weight: 600; font-size: 14px;">Check Session Progress</a>
        </div>
        <div style="background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; padding: 12px 16px; margin: 16px 0;">
          <p style="font-size: 12px; color: #888888; margin: 0 0 4px 0;">Session ID</p>
          <p style="font-size: 14px; color: #ffffff; margin: 0; font-family: monospace;">${sessionId}</p>
        </div>
        <p style="font-size: 12px; color: #888888;">You'll receive a completion email with your execution certificate once the session reaches a terminal state.</p>
        <hr style="border: none; border-top: 1px solid #1a1e2e; margin: 20px 0;" />
        <p style="font-size: 11px; color: #666666;">This is an automated notification from the RESONANCE Protocol engine.</p>
      </div>
    </div>
  `;

  const textBody = [
    "RESONANCE Protocol",
    `Session #${sessionId} - STARTED`,
    "",
    "Your analysis session has been created and is now processing. You can safely close your browser. We'll send you another email when the session finishes.",
    "",
    `Check session progress: ${sessionUrl}`,
    "",
    `Session ID: ${sessionId}`,
    "",
    "You'll receive a completion email with your execution certificate once the session reaches a terminal state.",
    "",
    "This is an automated notification from the RESONANCE Protocol engine.",
  ].join("\n");

  try {
    await sendMailWithTimeout(mailer, {
      from: getFromAddress(),
      to: recipientEmail,
      subject,
      text: textBody,
      html: htmlBody,
    }, { timeoutMs: SMTP_SEND_TIMEOUT_MS });

    console.log(`[EMAIL] Start notification sent to ${recipientEmail} for session ${sessionId}`);
    return { sent: true, email: recipientEmail };
  } catch (err) {
    const msg = (err as Error).message;
    console.error(`[EMAIL] Failed to send start notification for session ${sessionId}:`, err);
    await logEmailSendSkipped(sessionId, "run_start", "send_failed", msg);
    return { sent: false, reason: `Send failed: ${msg}` };
  }
}

// DEDUP REQUIREMENT (task #700): Every call site of sendRunCompletionEmail MUST be
// preceded by a `storage.createAuditLogIfAbsent({ action: "completion_email_sent", ... })`
// guard.  Uses the SAME action string as sendCompletionNotification so that whichever
// completion path fires first claims the slot — neither can send twice regardless of which
// code path reaches the terminal state.  Do NOT call unconditionally.
export async function sendRunCompletionEmail(options: {
  to: string;
  sessionId: number;
  status: "completed" | "hardlocked" | "hardlocked_reviewable" | "failed" | "knowledge_gap";
  phasesCompleted: number;
  totalPhases: number;
  appBaseUrl?: string;
}): Promise<boolean> {
  const result = await sendCompletionNotification(options.sessionId, options.status, options.to);
  return result.sent;
}

// DEDUP REQUIREMENT (task #696): Every call site of sendStuckSessionNotification MUST be
// preceded by a `storage.createAuditLogIfAbsent({ action: "stuck_session_email_sent", ... })`
// guard and must only invoke this function when that call returns `true` (i.e. the audit row
// was newly created).  This prevents duplicate emails when admins retry actions or when
// multiple watchdog ticks race on the same session.  Do NOT call this function unconditionally.
export async function sendStuckSessionNotification(
  sessionId: number,
  action: "auto_recovered" | "marked_failed",
  recipientEmail?: string | null
): Promise<NotificationResult> {
  const mailer = getTransporter();
  if (!mailer) {
    console.log(`[EMAIL] SMTP not configured — skipping stuck notification for session ${sessionId}`);
    await logEmailSendSkipped(sessionId, "stuck_session", "smtp_not_configured", `action=${action}`);
    return { sent: false, reason: "SMTP not configured" };
  }

  const email = recipientEmail || await resolveSessionEmail(sessionId);
  if (!email) {
    console.log(`[EMAIL] No email found for session ${sessionId} — skipping stuck notification`);
    await logEmailSendSkipped(sessionId, "stuck_session", "no_recipient", `action=${action}`);
    return { sent: false, reason: "No email address found for session" };
  }

  const sessionUrl = getSessionUrl(sessionId);
  const isRecovered = action === "auto_recovered";

  const subject = isRecovered
    ? `RESONANCE session #${sessionId} was stalled and has been recovered`
    : `RESONANCE session #${sessionId} was stalled and has been marked as failed`;

  const statusLabel = isRecovered ? "RECOVERED" : "STALLED - FAILED";
  const statusMessage = isRecovered
    ? "Your session appeared to be stalled (no activity for an extended period). It has been automatically recovered and will continue processing."
    : "Your session appeared to be stalled (no activity for an extended period) and could not be recovered. It has been marked as failed. You may start a new session to try again.";

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
      <div style="background: #0a0c12; color: #e0e0e0; padding: 24px; border-radius: 8px;">
        <h1 style="font-size: 18px; color: #00e5ff; margin: 0 0 16px 0;">RESONANCE Protocol</h1>
        <h2 style="font-size: 16px; color: #ffffff; margin: 0 0 12px 0;">Session #${sessionId} - ${statusLabel}</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #b0b0b0;">${statusMessage}</p>
        <div style="margin: 20px 0;">
          <a href="${sessionUrl}" style="display: inline-block; background: #00e5ff; color: #0a0c12; text-decoration: none; padding: 10px 24px; border-radius: 4px; font-weight: 600; font-size: 14px;">View Session</a>
        </div>
        <div style="background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; padding: 12px 16px; margin: 16px 0;">
          <p style="font-size: 12px; color: #888888; margin: 0 0 4px 0;">Session ID</p>
          <p style="font-size: 14px; color: #ffffff; margin: 0; font-family: monospace;">${sessionId}</p>
        </div>
        <hr style="border: none; border-top: 1px solid #1a1e2e; margin: 20px 0;" />
        <p style="font-size: 11px; color: #666666;">This is an automated notification from the RESONANCE Protocol engine.</p>
      </div>
    </div>
  `;

  const textBody = [
    "RESONANCE Protocol",
    `Session #${sessionId} - ${statusLabel}`,
    "",
    statusMessage,
    "",
    `View session: ${sessionUrl}`,
    "",
    `Session ID: ${sessionId}`,
    "",
    "This is an automated notification from the RESONANCE Protocol engine.",
  ].join("\n");

  try {
    await sendMailWithTimeout(mailer, {
      from: getFromAddress(),
      to: email,
      subject,
      text: textBody,
      html: htmlBody,
    }, { timeoutMs: SMTP_SEND_TIMEOUT_MS });

    console.log(`[EMAIL] Stuck session notification sent to ${email} for session ${sessionId} (action: ${action})`);
    return { sent: true, email };
  } catch (err) {
    const msg = (err as Error).message;
    console.error(`[EMAIL] Failed to send stuck notification for session ${sessionId}:`, err);
    await logEmailSendSkipped(sessionId, "stuck_session", "send_failed", `action=${action}; ${msg}`);
    return { sent: false, reason: `Send failed: ${msg}` };
  }
}

// DEDUP REQUIREMENT (task #700): Every call site of sendClarificationTimeoutNotification MUST be
// preceded by a `storage.createAuditLogIfAbsent({ action: "clarification_timeout_email_sent", ... })`
// guard and must only invoke this function when that call returns `true` (i.e. the audit row was
// newly created).  This prevents duplicate emails when both the clarification watchdog and the
// /clarify endpoint race to send the timeout notification for the same session.
// Do NOT call this function unconditionally.
//
// Task #681: send an email when a clarification pause times out and the run auto-continues.
// This is semantically distinct from sendStuckSessionNotification — the session was not stalled;
// it was deliberately waiting for user input and timed out.
export async function sendClarificationTimeoutNotification(
  sessionId: number,
  question: string | null,
  recipientEmail?: string | null
): Promise<{ sent: boolean; email?: string; reason?: string }> {
  const mailer = getTransporter();
  if (!mailer) {
    console.log(`[EMAIL] SMTP not configured — skipping clarification timeout notification for session ${sessionId}`);
    await logEmailSendSkipped(sessionId, "clarification_timeout", "smtp_not_configured");
    return { sent: false, reason: "SMTP not configured" };
  }

  const email = recipientEmail || await resolveSessionEmail(sessionId);
  if (!email) {
    console.log(`[EMAIL] No email found for session ${sessionId} — skipping clarification timeout notification`);
    await logEmailSendSkipped(sessionId, "clarification_timeout", "no_recipient");
    return { sent: false, reason: "No email address found for session" };
  }

  const sessionUrl = getSessionUrl(sessionId);
  const subject = `RESONANCE session #${sessionId} — no clarification received, run continued automatically`;
  const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const questionNote = question ? `<p style="font-size:14px;line-height:1.6;color:#b0b0b0;"><strong style="color:#e0e0e0;">Question that was asked:</strong><br/><em>${escHtml(question)}</em></p>` : "";

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
      <div style="background: #0a0c12; color: #e0e0e0; padding: 24px; border-radius: 8px;">
        <h1 style="font-size: 18px; color: #00e5ff; margin: 0 0 16px 0;">RESONANCE Protocol</h1>
        <h2 style="font-size: 16px; color: #ffffff; margin: 0 0 12px 0;">Session #${sessionId} — Clarification Timeout</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #b0b0b0;">
          Your analysis run was paused to ask a clarifying question, but no response was received within the 5-minute window.
          The run has automatically continued without the clarification.
        </p>
        ${questionNote}
        <p style="font-size: 13px; line-height: 1.6; color: #888888;">
          Results may be less precise because the ambiguity could not be resolved. You can review the output and start a new run with more context if needed.
        </p>
        <div style="margin: 20px 0;">
          <a href="${sessionUrl}" style="display: inline-block; background: #00e5ff; color: #0a0c12; text-decoration: none; padding: 10px 24px; border-radius: 4px; font-weight: 600; font-size: 14px;">View Session</a>
        </div>
        <hr style="border: none; border-top: 1px solid #1a1e2e; margin: 20px 0;" />
        <p style="font-size: 11px; color: #666666;">This is an automated notification from the RESONANCE Protocol engine.</p>
      </div>
    </div>
  `;

  const textBody = [
    "RESONANCE Protocol",
    `Session #${sessionId} — Clarification Timeout`,
    "",
    "Your analysis run was paused to ask a clarifying question, but no response was received within the 5-minute window.",
    "The run has automatically continued without the clarification.",
    "",
    question ? `Question that was asked: ${question}` : "",
    "",
    "Results may be less precise. You can review the output and start a new run with more context if needed.",
    "",
    `View session: ${sessionUrl}`,
    "",
    "This is an automated notification from the RESONANCE Protocol engine.",
  ].filter(l => l !== null).join("\n");

  try {
    await sendMailWithTimeout(mailer, {
      from: getFromAddress(),
      to: email,
      subject,
      text: textBody,
      html: htmlBody,
    }, { timeoutMs: SMTP_SEND_TIMEOUT_MS });
    console.log(`[EMAIL] Clarification timeout notification sent to ${email} for session ${sessionId}`);
    return { sent: true, email };
  } catch (err) {
    const msg = (err as Error).message;
    console.error(`[EMAIL] Failed to send clarification timeout notification for session ${sessionId}:`, err);
    await logEmailSendSkipped(sessionId, "clarification_timeout", "send_failed", msg);
    return { sent: false, reason: `Send failed: ${msg}` };
  }
}

// DEDUP REQUIREMENT (task #700): Every call site of sendCompletionNotification MUST be
// preceded by a `storage.createAuditLogIfAbsent({ action: "completion_email_sent", ... })`
// guard.  Uses the same action string as sendRunCompletionEmail so that the natural
// completion path, the error path, and the cancel path can never all send independently
// — whichever claims the audit slot first wins.  Do NOT call unconditionally.
export async function sendCompletionNotification(
  sessionId: number,
  status: "completed" | "hardlocked" | "hardlocked_reviewable" | "failed" | "knowledge_gap" | string,
  recipientEmail?: string | null
): Promise<NotificationResult> {
  const mailer = getTransporter();
  if (!mailer) {
    console.log(`[EMAIL] SMTP not configured — skipping notification for session ${sessionId}`);
    await logEmailSendSkipped(sessionId, "run_completion", "smtp_not_configured", `status=${status}`);
    return { sent: false, reason: "SMTP not configured" };
  }

  const email = recipientEmail || await resolveSessionEmail(sessionId);
  if (!email) {
    console.log(`[EMAIL] No email found for session ${sessionId} — skipping notification`);
    await logEmailSendSkipped(sessionId, "run_completion", "no_recipient", `status=${status}`);
    return { sent: false, reason: "No email address found for session" };
  }

  const sessionUrl = getSessionUrl(sessionId);

  // Re-read and resolve the immutable publication before selecting any
  // positive label or answer-bearing attachment. A completed-looking session
  // column is not sufficient publication authority.
  let effectiveStatus: string = status;
  let publicationState: string | null = null;
  let publicDelivery: CanonicalPublicDeliveryResult | null = null;
  try {
    const authority = await resolveCompletionNotificationAuthority(sessionId, status);
    effectiveStatus = authority.effectiveStatus;
    publicationState = authority.publicationState;
    publicDelivery = authority.delivery;
    if (publicDelivery?.kind === "integrity_error") {
      console.error(
        `[EMAIL] Session ${sessionId}: canonical publication integrity failure (${publicDelivery.reason}); positive completion email suppressed`,
      );
    }
  } catch (readErr) {
    console.warn(
      `[EMAIL] Session ${sessionId}: canonical publication read failed — positive completion email suppressed:`,
      readErr instanceof Error ? readErr.message : String(readErr),
    );
  }
  const {
    isDeliverableOutcome,
    isSuccess,
    isCertifiedOutcome,
    isAdvisoryOutcome,
    isWithheldOutcome,
    isFailedOutcome,
    isHardlock,
    isKnowledgeGap,
    isCancelled,
  } = classifyCompletionNotificationAuthority({
    effectiveStatus,
    publicationState,
    delivery: publicDelivery,
  });

  let subject: string;
  let statusLabel: string;
  let statusMessage = "";

  if (isWithheldOutcome) {
    subject = `RESONANCE session #${sessionId}: result held back`;
    statusLabel = PUBLICATION_TRUST_COPY.withheld.badge.toUpperCase();
  } else if (isSuccess && isAdvisoryOutcome) {
    // Task #2233 step 4 (round 19): an advisory outcome is released as
    // guidance — it must carry its own truthful label, never "ERROR" and
    // never a certified claim.
    subject = `Your RESONANCE session #${sessionId} is complete`;
    statusLabel = PUBLICATION_TRUST_COPY.advisory.badge.toUpperCase();
  } else if (isSuccess) {
    subject = `Your RESONANCE session #${sessionId} is complete`;
    statusLabel = "COMPLETED";
  } else if (isHardlock) {
    subject = `RESONANCE session #${sessionId} requires review`;
    statusLabel = "REQUIRES REVIEW";
  } else if (isKnowledgeGap) {
    subject = `RESONANCE session #${sessionId} ended: knowledge gap detected`;
    statusLabel = "KNOWLEDGE GAP";
  } else if (isCancelled) {
    subject = `RESONANCE session #${sessionId} was stopped`;
    statusLabel = "STOPPED";
  } else {
    subject = `RESONANCE session #${sessionId} encountered an issue`;
    statusLabel = "ERROR";
  }

  const attachments: { filename: string; content: string; contentType: string }[] = [];
  let hasCertificate = false;

  if (isDeliverableOutcome) {
    try {
      const cert = await generateCertificate(sessionId, effectiveStatus);
      attachments.push({
        // Task #2233 step 4 (round 19): only a certified outcome may carry a
        // "certification" attachment name — everything else is an execution record.
        filename: isCertifiedOutcome
          ? `resonance-certification-${sessionId}.html`
          : `resonance-execution-record-${sessionId}.html`,
        content: cert.document,
        contentType: "text/html",
      });
      hasCertificate = true;
    } catch (err) {
      console.error(`[EMAIL] Failed to generate certificate for session ${sessionId}:`, err);
    }
  }

  if (isWithheldOutcome) {
    statusMessage = hasCertificate
      ? `${PUBLICATION_TRUST_COPY.withheld.line} An execution record documenting the session is attached.`
      : PUBLICATION_TRUST_COPY.withheld.line;
  } else if (isSuccess && isCertifiedOutcome) {
    statusMessage = hasCertificate
      ? "Your analysis has finished successfully. Your certified IP record is attached to this email."
      : "Your analysis has finished successfully. The certificate could not be generated. Please download it from the session page.";
  } else if (isSuccess && isAdvisoryOutcome) {
    // Task #2233 step 4 (round 19): advisory wording — released as guidance,
    // never described as a certified record.
    statusMessage = hasCertificate
      ? `${PUBLICATION_TRUST_COPY.advisory.line} An execution record documenting the session is attached.`
      : PUBLICATION_TRUST_COPY.advisory.line;
  } else if (isSuccess) {
    // Completed but no locked publication state (legacy/pre-publication
    // session) — do not claim a certified record.
    statusMessage = hasCertificate
      ? "Your analysis has finished. An execution record documenting the session is attached."
      : "Your analysis has finished. Please visit the session page for details.";
  } else if (isHardlock) {
    statusMessage = hasCertificate
      ? "Your session was paused because a quality gate triggered a review requirement. An execution record documenting the session is attached."
      : "Your session was paused because a quality gate triggered a review requirement. Please visit the session page for more details.";
  } else if (isKnowledgeGap) {
    statusMessage = hasCertificate
      ? "Your session ended because the model does not have sufficient data on this subject. An execution record documenting the session is attached."
      : "Your session ended because the model does not have sufficient data on this subject.";
  } else if (isCancelled) {
    statusMessage = hasCertificate
      ? "Your session was stopped before it completed. An execution record documenting the progress made is attached."
      : "Your session was stopped before it completed. Any partial results are available on the session page.";
  } else {
    statusMessage = hasCertificate
      ? "Your session encountered an error during processing. An execution record documenting the session is attached."
      : "Your session encountered an error during processing. Please try running the session again.";
  }

  const certFooter = hasCertificate
    ? "Your execution record is attached as an HTML file."
    : "No execution record was generated for this session.";

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
      <div style="background: #0a0c12; color: #e0e0e0; padding: 24px; border-radius: 8px;">
        <h1 style="font-size: 18px; color: #00e5ff; margin: 0 0 16px 0;">RESONANCE Protocol</h1>
        <h2 style="font-size: 16px; color: #ffffff; margin: 0 0 12px 0;">Session #${sessionId} - ${statusLabel}</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #b0b0b0;">${statusMessage}</p>
        <div style="margin: 20px 0;">
          <a href="${sessionUrl}" style="display: inline-block; background: #00e5ff; color: #0a0c12; text-decoration: none; padding: 10px 24px; border-radius: 4px; font-weight: 600; font-size: 14px;">View Session Results</a>
        </div>
        <p style="font-size: 12px; color: #888888;">${certFooter}</p>
        <hr style="border: none; border-top: 1px solid #1a1e2e; margin: 20px 0;" />
        <p style="font-size: 11px; color: #666666;">This is an automated notification from the RESONANCE Protocol engine.</p>
      </div>
    </div>
  `;

  const textBody = [
    "RESONANCE Protocol",
    `Session #${sessionId} - ${statusLabel}`,
    "",
    statusMessage,
    "",
    `View your results: ${sessionUrl}`,
    "",
    certFooter,
    "",
    "This is an automated notification from the RESONANCE Protocol engine.",
  ].join("\n");

  try {
    await sendMailWithTimeout(mailer, {
      from: getFromAddress(),
      to: email,
      subject,
      text: textBody,
      html: htmlBody,
      attachments,
    }, { timeoutMs: SMTP_SEND_TIMEOUT_MS });

    console.log(`[EMAIL] Notification sent to ${email} for session ${sessionId} (status: ${status})`);
    return { sent: true, email };
  } catch (err) {
    const msg = (err as Error).message;
    console.error(`[EMAIL] Failed to send notification for session ${sessionId}:`, err);
    await logEmailSendSkipped(sessionId, "run_completion", "send_failed", `status=${status}; ${msg}`);
    return { sent: false, reason: `Send failed: ${msg}` };
  }
}
