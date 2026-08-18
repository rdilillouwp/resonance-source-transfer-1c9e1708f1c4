import { storage } from "../storage";
import { resolveCanonicalPublicDelivery } from "./runtime/canonical-public-delivery";

/** Pull the prompt the user asked, if available. Used as OG title. */
async function getQuestionForSession(sessionId: number): Promise<string | null> {
  try {
    const logs = await storage.getAuditLogs(sessionId);
    const inputLog = logs.find(l => l.action === "session_input");
    const raw = (inputLog?.prompt || "").trim();
    return raw ? raw : null;
  } catch (err: unknown) {
    console.warn('[SHARE-OG-TAGS] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/**
 * Task #766 — Public shareable verify URLs.
 *
 * Builds a small OG/Twitter meta-tag block for /v/:verificationId so links
 * preview cleanly in chat apps. Returns an empty string if the verification id
 * does not resolve to a public, completed session — in that case the SPA
 * still renders and shows its own "not found / private" message.
 *
 * The function never reveals private fields. The OG title falls back to a
 * generic phrase when the user marked the input private.
 */
export async function buildShareOgMetaForVerificationId(
  verificationId: string,
  opts?: { publicBaseUrl?: string },
): Promise<{
  metaHtml: string;
  robotsHtml: string;
}> {
  const robotsAllow = `<meta name="robots" content="index,follow" />`;
  const robotsDeny = `<meta name="robots" content="noindex,nofollow" />`;

  if (!verificationId || verificationId.length < 10 || verificationId.length > 128) {
    return { metaHtml: "", robotsHtml: robotsDeny };
  }

  let session;
  try {
    session = await storage.getSessionByVerificationId(verificationId);
  } catch (err: unknown) {
    console.warn('[SHARE-OG-TAGS] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return { metaHtml: "", robotsHtml: robotsDeny };
  }
  if (!session) return { metaHtml: "", robotsHtml: robotsDeny };

  const isPublic = session.isPublic !== false;
  if (!isPublic) {
    return { metaHtml: "", robotsHtml: robotsDeny };
  }

  // Public preview text is answer delivery. It therefore uses the same exact
  // immutable publication record as every other public surface. Never fall
  // back to synthesizedOutput/standardOutput: those columns may intentionally
  // retain rejected evidence after a withheld, failed, or hardlocked result.
  let delivery;
  try {
    const activePublication = await storage.getActivePublicationRecord(session.id);
    delivery = resolveCanonicalPublicDelivery(session, activePublication);
  } catch (err: unknown) {
    console.warn(
      "[SHARE-OG-TAGS] canonical publication read failed (fail-closed):",
      err instanceof Error ? err.message : String(err),
    );
    return { metaHtml: "", robotsHtml: robotsDeny };
  }
  if (delivery.kind !== "deliverable") {
    return { metaHtml: "", robotsHtml: robotsDeny };
  }

  // Pull the preview summary only from the exact committed publication bytes.
  // Strip markdown/HTML aggressively so we don't leak structure or allow
  // injection; this is a display excerpt, never a replacement answer body.
  const rawSummarySource = delivery.body;
  const cleanedSummary = rawSummarySource
    .replace(/<[^>]+>/g, " ")
    .replace(/[`*_#>~\[\]\(\)]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);

  // Per task spec: use the question as the title and the synthesized
  // narration/output as the description. Honour the per-session prompt-privacy
  // gate (publicShowPrompt) — when the user has hidden the prompt we fall back
  // to a generic title so we never leak the question to chat-app previews.
  const allowPrompt = session.publicShowPrompt !== false;
  const question = allowPrompt ? await getQuestionForSession(session.id) : null;
  const cleanedQuestion = (question || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  const title = cleanedQuestion
    ? `${cleanedQuestion}${cleanedQuestion.length >= 120 ? "…" : ""} — Verified by RESONANCE`
    : `Verified RESONANCE analysis — RUN-${String(session.id).padStart(5, "0")}`;
  const description = cleanedSummary
    ? cleanedSummary + (cleanedSummary.length >= 220 ? "…" : "")
    : "An independently verifiable RESONANCE protocol run with proof chain and certification.";

  const escape = (s: string): string => s
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  const eTitle = escape(title);
  const eDesc = escape(description);

  // Path to the generated OG card. Both vite/static layers serve this via the
  // backend route registered in registerRoutes (`/api/og/v/:verificationId.svg`).
  // Prefer an absolute URL (some chat-app crawlers don't resolve relative
  // og:image paths reliably) when the caller can supply a base URL from the
  // incoming request.
  const relPath = `/api/og/v/${encodeURIComponent(verificationId)}.svg`;
  const ogImagePath = opts?.publicBaseUrl
    ? `${opts.publicBaseUrl.replace(/\/+$/, "")}${relPath}`
    : relPath;

  const metaHtml = [
    `<meta property="og:type" content="article" />`,
    `<meta property="og:title" content="${eTitle}" />`,
    `<meta property="og:description" content="${eDesc}" />`,
    `<meta property="og:site_name" content="RESONANCE" />`,
    `<meta property="og:image" content="${ogImagePath}" />`,
    `<meta property="og:image:type" content="image/svg+xml" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${eTitle}" />`,
    `<meta name="twitter:description" content="${eDesc}" />`,
    `<meta name="twitter:image" content="${ogImagePath}" />`,
    `<title>${eTitle}</title>`,
  ].join("\n    ");

  return { metaHtml, robotsHtml: robotsAllow };
}

/**
 * Render a 1200×630 SVG Open Graph card. Pure-string output so it works in
 * both dev and prod without extra deps. SVG is safe for og:image in all
 * mainstream chat apps (Slack, Discord, Twitter, iMessage, etc.).
 */
export function renderOgCardSvg(opts: {
  verdict: string;
  subtitle: string;
  score: number | null;
  runId: string | null;
}): string {
  const esc = (s: string) => s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
  const verdict = esc(opts.verdict).slice(0, 40);
  const subtitle = esc(opts.subtitle).slice(0, 60);
  const score = opts.score == null ? "" : `Integrity ${(opts.score as number).toFixed(2)}`;
  const runId = opts.runId ? esc(opts.runId) : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b1020"/>
      <stop offset="100%" stop-color="#1a2547"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <g font-family="Inter, system-ui, sans-serif" fill="#ffffff">
    <text x="80" y="120" font-size="32" opacity="0.65">RESONANCE · Verified Run</text>
    <text x="80" y="240" font-size="84" font-weight="700">${verdict}</text>
    <text x="80" y="320" font-size="36" opacity="0.85">${subtitle}</text>
    <text x="80" y="540" font-size="32" opacity="0.7">${score}</text>
    <text x="1120" y="540" font-size="28" opacity="0.6" text-anchor="end">${runId}</text>
  </g>
</svg>`;
}

const VERIFICATION_PATH_RE = /^\/v\/([A-Za-z0-9_-]{10,128})\/?$/;

export function extractVerificationIdFromPath(path: string): string | null {
  const m = VERIFICATION_PATH_RE.exec(path);
  return m ? m[1] : null;
}

/**
 * Inject OG meta tags + robots directive into a SPA index.html template.
 * Replaces the existing <title> when one is provided so previews look right.
 */
export function injectShareMetaIntoHtml(
  html: string,
  metaHtml: string,
  robotsHtml: string,
): string {
  let out = html;
  // Replace existing <title> so the OG-derived title wins when provided.
  if (metaHtml.includes("<title>")) {
    out = out.replace(/<title>[\s\S]*?<\/title>/i, "");
  }
  // Inject just before </head>; fall back to prepend to <head>.
  const inject = `${metaHtml}\n    ${robotsHtml}\n  `;
  if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `${inject}</head>`);
  } else if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, (m, attrs) => `<head${attrs}>\n    ${inject}`);
  }
  return out;
}
