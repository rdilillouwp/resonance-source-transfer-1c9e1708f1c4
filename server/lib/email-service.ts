import nodemailer from "nodemailer";

let transporter: nodemailer.Transporter | null = null;

function getTransporter(): nodemailer.Transporter | null {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || "587", 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const fromAddress = process.env.SMTP_FROM || user;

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

export function isEmailConfigured(): boolean {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendRunCompletionEmail(options: {
  to: string;
  sessionId: number;
  status: "completed" | "hardlocked" | "hardlocked_reviewable" | "failed" | "knowledge_gap";
  phasesCompleted: number;
  totalPhases: number;
  appBaseUrl?: string;
}): Promise<boolean> {
  const mailer = getTransporter();
  if (!mailer) {
    console.log(`[EMAIL] SMTP not configured — skipping notification for session ${options.sessionId}`);
    return false;
  }

  const fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER!;
  const baseUrl = options.appBaseUrl || process.env.APP_BASE_URL || "";
  const viewLink = baseUrl ? `${baseUrl}/session/${options.sessionId}/view` : "";

  const statusLabels: Record<string, string> = {
    completed: "Completed Successfully",
    hardlocked: "Hardlocked — Manual Review Required",
    hardlocked_reviewable: "Hardlocked (Reviewable Gate)",
    failed: "Failed",
    knowledge_gap: "Knowledge Gap Detected",
  };

  const statusLabel = statusLabels[options.status] || options.status;
  const isSuccess = options.status === "completed";

  const subject = isSuccess
    ? `Run #${options.sessionId} completed`
    : `Run #${options.sessionId} — ${statusLabel}`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px;">
      <h2 style="color: ${isSuccess ? '#16a34a' : '#dc2626'}; margin-bottom: 8px;">
        ${isSuccess ? '✓' : '⚠'} Run #${options.sessionId} — ${statusLabel}
      </h2>
      <p style="color: #666; font-size: 14px; margin-bottom: 20px;">
        Your background run has finished processing.
      </p>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
        <tr>
          <td style="padding: 8px 12px; border: 1px solid #e5e5e5; font-weight: 600; background: #fafafa;">Session ID</td>
          <td style="padding: 8px 12px; border: 1px solid #e5e5e5;">#${options.sessionId}</td>
        </tr>
        <tr>
          <td style="padding: 8px 12px; border: 1px solid #e5e5e5; font-weight: 600; background: #fafafa;">Status</td>
          <td style="padding: 8px 12px; border: 1px solid #e5e5e5;">${statusLabel}</td>
        </tr>
        <tr>
          <td style="padding: 8px 12px; border: 1px solid #e5e5e5; font-weight: 600; background: #fafafa;">Phases Completed</td>
          <td style="padding: 8px 12px; border: 1px solid #e5e5e5;">${options.phasesCompleted} / ${options.totalPhases}</td>
        </tr>
      </table>
      ${viewLink ? `<a href="${viewLink}" style="display: inline-block; padding: 10px 20px; background: #2563eb; color: white; text-decoration: none; border-radius: 6px; font-weight: 500;">View Results</a>` : ''}
      <p style="color: #999; font-size: 12px; margin-top: 24px;">
        This is an automated notification from your background run.
      </p>
    </div>
  `.trim();

  const text = [
    `Run #${options.sessionId} — ${statusLabel}`,
    ``,
    `Phases Completed: ${options.phasesCompleted} / ${options.totalPhases}`,
    viewLink ? `\nView Results: ${viewLink}` : '',
  ].join('\n');

  try {
    await mailer.sendMail({
      from: fromAddress,
      to: options.to,
      subject,
      text,
      html,
    });
    console.log(`[EMAIL] Sent run completion email for session ${options.sessionId} to ${options.to}`);
    return true;
  } catch (err) {
    console.error(`[EMAIL] Failed to send email for session ${options.sessionId}:`, err);
    return false;
  }
}
