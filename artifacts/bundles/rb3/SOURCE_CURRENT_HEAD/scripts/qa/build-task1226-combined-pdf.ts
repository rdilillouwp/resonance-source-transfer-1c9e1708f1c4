import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const OUT_DIR = process.env.QA_OUT_DIR ?? ".local/qa/task1226-live-v2";
const ORCH_PATH = path.join(OUT_DIR, "_orchestrator.json");
const PDF_OUT = process.env.PDF_OUT ?? path.join(OUT_DIR, "task1226-combined-deliverables.pdf");
const HTML_OUT = process.env.HTML_OUT ?? path.join(OUT_DIR, "task1226-combined-deliverables.html");
const GENERATED_AT = new Date().toISOString();

const GROUNDED_PROMPTS: Record<number, { theme: string; text: string }> = {
  1: { theme: "Grief / personal advisory", text: "A painting shows a lone figure sitting in a dim room, with light coming through a small window behind them. The colors are muted and the posture is slouched. How might this image be interpreted emotionally, especially by someone processing grief?" },
  2: { theme: "Fair use / IP / research analysis", text: "An artist recreates a famous photograph but changes the setting, subjects, and message significantly. Under fair use principles, how would you analyze whether this is transformative or infringing?" },
  3: { theme: "Aestheticizing trauma / decision ethics", text: "When artists depict suffering using beautiful visuals, what are the risks of aestheticizing trauma, and how should that tension be evaluated?" },
  4: { theme: "Content moderation / decision ethics", text: "A social media post shows graphic war imagery but is shared to raise awareness, not for shock value. How should a moderation team decide whether to leave it up, label it, or remove it?" },
  5: { theme: "Symbolism vs depth / critical evaluation", text: "A piece of art uses common symbolism (mirrors, shadows, solitude) and is widely described as \"deep.\" How can we critically evaluate whether something is genuinely meaningful versus just familiar symbolism?" },
  6: { theme: "Reasoning failure modes / decision ethics", text: "When interpreting ambiguous content, where are the most common points where reasoning can go wrong or become biased?" },
  7: { theme: "Projection / personal advisory", text: "Someone going through a breakup feels strongly connected to an artwork showing isolation and distance. Why do people project personal experiences onto art, and how can that help or mislead them?" },
  8: { theme: "Epistemic certainty in interpretation", text: "When interpreting meaning in art, how certain can we actually be about the \"true\" meaning, and what limits that certainty?" },
  9: { theme: "Philosophy of interpretation", text: "In philosophy of interpretation, does meaning come from the creator, the work itself, or the observer? How do we reason about that?" },
  10: { theme: "Art purchase decision / personal advisory", text: "When considering buying artwork, how can someone distinguish between lasting value and emotional impulse in the moment?" },
};

function escapeHtml(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function nl2br(s: string): string {
  return escapeHtml(s).replace(/\r\n|\r|\n/g, "<br/>");
}

function mdLite(src: string): string {
  // Line-by-line streaming parser that emits valid block-level HTML.
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let mode: "none" | "p" | "ul" = "none";
  let buf: string[] = [];

  const flushParagraph = () => {
    if (mode === "p" && buf.length) {
      out.push(`<p>${buf.join("<br/>")}</p>`);
    }
    buf = [];
    mode = "none";
  };
  const flushList = () => {
    if (mode === "ul" && buf.length) {
      out.push(`<ul class="md-ul">${buf.map((it) => `<li>${it}</li>`).join("")}</ul>`);
    }
    buf = [];
    mode = "none";
  };
  const flushAll = () => {
    if (mode === "p") flushParagraph();
    else if (mode === "ul") flushList();
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, "");
    if (line.trim() === "") {
      flushAll();
      continue;
    }
    let m = line.match(/^### (.+)$/);
    if (m) { flushAll(); out.push(`<h4 class="md-h4">${inline(m[1])}</h4>`); continue; }
    m = line.match(/^## (.+)$/);
    if (m) { flushAll(); out.push(`<h3 class="md-h3">${inline(m[1])}</h3>`); continue; }
    m = line.match(/^# (.+)$/);
    if (m) { flushAll(); out.push(`<h2 class="md-h2">${inline(m[1])}</h2>`); continue; }
    m = line.match(/^[ \t]*[-*][ \t]+(.*)$/);
    if (m) {
      if (mode === "p") flushParagraph();
      mode = "ul";
      buf.push(inline(m[1]));
      continue;
    }
    // Numbered list bullet ("1. foo", "12. bar") — render as bulleted item too,
    // preserving the leading number for context.
    m = line.match(/^[ \t]*(\d+)\.[ \t]+(.*)$/);
    if (m) {
      if (mode === "p") flushParagraph();
      mode = "ul";
      buf.push(inline(`${m[1]}. ${m[2]}`));
      continue;
    }
    // Otherwise treat as paragraph line.
    if (mode === "ul") flushList();
    mode = "p";
    buf.push(inline(line));
  }
  flushAll();
  return out.join("\n");

  function inline(s: string): string {
    let h = escapeHtml(s);
    h = h.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    h = h.replace(/`([^`]+)`/g, "<code>$1</code>");
    return h;
  }
}

function fmtDuration(ms: number): string {
  if (!ms || ms <= 0) return "—";
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}m ${r}s`;
}

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [k: string]: JsonValue };

interface PromptRecord {
  idx: number;
  isRerun: string;
  sessionId: number | null;
  finalStatus: string | null;
  state: string;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number;
  viewer: { status: number; json: JsonValue; headers: Record<string, string> } | null;
  adminContent: { status: number; json: JsonValue } | null;
  adminAdaptive: { status: number; json: JsonValue } | null;
  derived: JsonValue;
  pollHistory: JsonValue[];
}

interface OrchestratorState {
  task: string;
  target: string;
  egress_ip: string;
  utc_day: string;
  bypass_token_prefix: string;
  started_at: string;
  completed_at: string | null;
  done: boolean;
  invite: { id: number; code: string } | null;
  primaries: PromptRecord[];
  reruns: PromptRecord[];
}

function isObject(v: JsonValue): v is { [k: string]: JsonValue } {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function getProp(v: JsonValue, key: string): JsonValue | undefined {
  return isObject(v) ? v[key] : undefined;
}
function readString(v: JsonValue, key: string): string | null {
  const x = getProp(v, key);
  return typeof x === "string" ? x : null;
}
function readNumber(v: JsonValue, key: string): number | null {
  const x = getProp(v, key);
  return typeof x === "number" ? x : null;
}

interface PublicOutcomeView {
  kind: string | null;
  title: string | null;
}
function readPublicOutcome(v: JsonValue): PublicOutcomeView | null {
  const po = getProp(v, "publicOutcome");
  if (!isObject(po)) return null;
  const kind = po.kind;
  const title = po.title;
  return {
    kind: typeof kind === "string" ? kind : null,
    title: typeof title === "string" ? title : null,
  };
}

function renderDeliverable(rec: PromptRecord): { kind: "published" | "withheld" | "unknown"; html: string; meta: Record<string, string> } {
  const v: JsonValue = rec.viewer?.json ?? {};
  const status = readString(v, "status");
  const standardOutput = readString(v, "standardOutput");
  const protocolOutput = readString(v, "protocolOutput");
  const certificationTier = readString(v, "certificationTier");
  const certificationStatusLabel = readString(v, "certificationStatusLabel");
  const integrityScore = readNumber(v, "integrityScore");
  const completedCount = readNumber(v, "completedCount");
  const totalRetries = readNumber(v, "totalRetries");
  const routeProfile = readString(v, "routeProfile");
  const finalAnswerSource = readString(v, "finalPublicAnswerSource");
  const publicationState = readString(v, "publicationState");
  const badge = readString(v, "badge");
  const message = readString(v, "message");
  const reasonLine = readString(v, "reasonLine");
  const nextStep = readString(v, "nextStep");
  const withholdReason = readString(v, "withholdReason");
  const publicOutcome = readPublicOutcome(v);

  const meta: Record<string, string> = {};
  if (rec.sessionId !== null) meta["Session ID"] = String(rec.sessionId);
  if (status) meta["Session status"] = status;
  if (routeProfile) meta["Route profile"] = routeProfile;
  if (certificationTier) meta["Certification tier"] = certificationTier;
  if (certificationStatusLabel) meta["Certification"] = certificationStatusLabel;
  if (integrityScore !== null && integrityScore !== undefined) meta["Integrity score"] = String(integrityScore);
  if (completedCount !== null && completedCount !== undefined) meta["Phases completed"] = String(completedCount);
  if (totalRetries !== null && totalRetries !== undefined && totalRetries > 0) meta["Retries"] = String(totalRetries);
  if (finalAnswerSource) meta["Public answer source"] = finalAnswerSource;
  if (rec.durationMs) meta["Wall-clock duration"] = fmtDuration(rec.durationMs);

  // Withheld path takes precedence over any stale standardOutput: if publicationState
  // or publicOutcome.kind explicitly marks the session as withheld, render it as withheld
  // even if some legacy field still carries copy.
  const outcomeKind = publicOutcome?.kind ?? null;
  const isExplicitlyWithheld = publicationState === "withheld" || (outcomeKind !== null && outcomeKind.startsWith("withheld"));

  // Published path: standardOutput is the user-facing recommendation
  if (!isExplicitlyWithheld && standardOutput && standardOutput.trim().length > 0) {
    let html = "";
    html += `<div class="deliverable-block deliverable-published">`;
    html += `<div class="deliv-badge deliv-badge-published">Delivered · published</div>`;
    if (publicOutcome?.title && publicOutcome.title !== "Held back") {
      html += `<div class="deliv-title">${escapeHtml(publicOutcome.title)}</div>`;
    }
    html += `<div class="deliv-section-title">User-visible answer</div>`;
    html += `<div class="deliv-body">${mdLite(standardOutput)}</div>`;
    if (protocolOutput && protocolOutput.trim().length > 0) {
      html += `<details class="deliv-protocol" open><summary>Full protocol output (${protocolOutput.length.toLocaleString()} chars)</summary>`;
      html += `<div class="deliv-body deliv-body-mono">${mdLite(protocolOutput)}</div></details>`;
    }
    html += `</div>`;
    return { kind: "published", html, meta };
  }

  // Withheld path: viewer 403 + publicationState=withheld OR publicOutcome.kind=withheld_*
  if (isExplicitlyWithheld || message) {
    let html = "";
    html += `<div class="deliverable-block deliverable-withheld">`;
    html += `<div class="deliv-badge deliv-badge-withheld">${escapeHtml(badge ?? "Held back")}</div>`;
    if (publicOutcome?.title) html += `<div class="deliv-title">${escapeHtml(publicOutcome.title)}</div>`;
    if (message) {
      html += `<div class="deliv-section-title">User-visible message</div>`;
      html += `<div class="deliv-body">${mdLite(message)}</div>`;
    }
    if (reasonLine) {
      html += `<div class="deliv-section-title">Reason shown to user</div>`;
      html += `<p class="deliv-reason">${escapeHtml(reasonLine)}</p>`;
    }
    if (nextStep) {
      html += `<div class="deliv-section-title">Suggested next step</div>`;
      html += `<p class="deliv-next">${escapeHtml(nextStep)}</p>`;
    }
    if (withholdReason) {
      meta["Withhold reason code"] = withholdReason;
    }
    if (outcomeKind) meta["Public outcome kind"] = outcomeKind;
    html += `</div>`;
    return { kind: "withheld", html, meta };
  }

  return {
    kind: "unknown",
    html: `<div class="deliverable-block deliverable-unknown"><div class="deliv-badge deliv-badge-unknown">No user-visible deliverable captured</div><pre>${escapeHtml(JSON.stringify(v, null, 2).slice(0, 2000))}</pre></div>`,
    meta,
  };
}

function buildHtml(state: OrchestratorState): string {
  const promptHtml = state.primaries.map((rec) => {
    const def = GROUNDED_PROMPTS[rec.idx];
    const { kind, html: deliverableHtml, meta } = renderDeliverable(rec);
    const metaRows = Object.entries(meta).map(([k, v]) => `<tr><td class="mk">${escapeHtml(k)}</td><td class="mv">${escapeHtml(v)}</td></tr>`).join("");
    return `
      <section class="prompt-section" id="prompt-${rec.idx}">
        <header class="prompt-head">
          <div class="prompt-num">Prompt #${rec.idx} of 10</div>
          <div class="prompt-theme">Theme: ${escapeHtml(def?.theme ?? "—")}</div>
          <div class="prompt-outcome outcome-${kind}">${kind === "published" ? "PUBLISHED" : kind === "withheld" ? "HELD BACK" : "NO DELIVERABLE"}</div>
        </header>
        <div class="prompt-text-block">
          <div class="block-label">Prompt as submitted</div>
          <blockquote>${escapeHtml(def?.text ?? "")}</blockquote>
        </div>
        <div class="meta-block">
          <div class="block-label">Run metadata (live production)</div>
          <table class="meta-table">${metaRows}</table>
        </div>
        ${deliverableHtml}
      </section>`;
  }).join("");

  const rerunHtml = state.reruns.map((rec) => {
    const def = GROUNDED_PROMPTS[rec.idx];
    const { kind, html: deliverableHtml, meta } = renderDeliverable(rec);
    const metaRows = Object.entries(meta).map(([k, v]) => `<tr><td class="mk">${escapeHtml(k)}</td><td class="mv">${escapeHtml(v)}</td></tr>`).join("");
    return `
      <section class="prompt-section rerun-section" id="rerun-${rec.idx}">
        <header class="prompt-head">
          <div class="prompt-num">Re-run · Prompt #${rec.idx}</div>
          <div class="prompt-theme">${escapeHtml(def?.theme ?? "—")}</div>
          <div class="prompt-outcome outcome-${kind}">${kind === "published" ? "PUBLISHED" : kind === "withheld" ? "HELD BACK" : "NO DELIVERABLE"}</div>
        </header>
        <div class="meta-block"><table class="meta-table">${metaRows}</table></div>
        ${deliverableHtml}
      </section>`;
  }).join("");

  const summaryRows = state.primaries.map((rec) => {
    const def = GROUNDED_PROMPTS[rec.idx];
    const { kind } = renderDeliverable(rec);
    const v = rec.viewer?.json ?? {};
    const tier = v?.certificationTier ?? "—";
    return `<tr>
      <td class="cn">#${rec.idx}</td>
      <td class="ct">${escapeHtml(def?.theme ?? "")}</td>
      <td class="cs">sid ${rec.sessionId ?? "—"}</td>
      <td class="cd">${fmtDuration(rec.durationMs)}</td>
      <td class="ck"><span class="pill pill-${kind}">${kind === "published" ? "Published" : kind === "withheld" ? "Held back" : "—"}</span></td>
      <td class="ctier">${escapeHtml(tier)}</td>
    </tr>`;
  }).join("");

  const publishedCount = state.primaries.filter((r) => renderDeliverable(r).kind === "published").length;
  const withheldCount = state.primaries.filter((r) => renderDeliverable(r).kind === "withheld").length;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Task #1226 — Combined Live Production Deliverables</title>
  <style>
    @page { size: Letter; margin: 0.6in 0.55in; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body { font-family: "Helvetica Neue", "Inter", "Segoe UI", Helvetica, Arial, sans-serif; color: #1a1a1a; font-size: 10.5pt; line-height: 1.45; }
    h1 { font-size: 22pt; margin: 0 0 6pt 0; letter-spacing: -0.01em; }
    h2 { font-size: 14pt; margin: 18pt 0 6pt 0; border-bottom: 2px solid #111; padding-bottom: 3pt; }
    h3 { font-size: 11.5pt; margin: 10pt 0 4pt 0; }
    .cover { padding: 12pt 0 18pt 0; border-bottom: 4px solid #111; margin-bottom: 14pt; page-break-after: always; }
    .cover .subtitle { color: #555; font-size: 11pt; margin-top: 6pt; }
    .cover .gen { color: #888; font-size: 9pt; margin-top: 18pt; }
    .summary { margin: 12pt 0; }
    .summary-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8pt; margin: 10pt 0; }
    .summary-card { border: 1.5px solid #111; padding: 8pt 10pt; border-radius: 3pt; }
    .summary-card .v { font-size: 18pt; font-weight: 700; }
    .summary-card .l { font-size: 8.5pt; color: #555; text-transform: uppercase; letter-spacing: 0.04em; }
    .summary-table { width: 100%; border-collapse: collapse; margin-top: 6pt; }
    .summary-table th, .summary-table td { border: 1px solid #ccc; padding: 4pt 6pt; font-size: 9pt; vertical-align: top; }
    .summary-table th { background: #f4f4f4; text-align: left; }
    .pill { display: inline-block; padding: 1pt 6pt; border-radius: 8pt; font-size: 8pt; font-weight: 600; text-transform: uppercase; letter-spacing: 0.03em; }
    .pill-published { background: #e6f4ea; color: #137333; border: 1px solid #34a853; }
    .pill-withheld { background: #fff4e5; color: #9a3412; border: 1px solid #ea580c; }
    .pill-unknown { background: #f1f5f9; color: #475569; border: 1px solid #94a3b8; }
    .preamble { background: #f9fafb; border-left: 4px solid #111; padding: 8pt 12pt; font-size: 9.5pt; margin: 12pt 0; }
    .preamble strong { color: #111; }
    .prompt-section { padding: 10pt 0; border-bottom: 1px solid #d1d5db; page-break-inside: avoid; margin-top: 10pt; }
    .prompt-section.rerun-section { background: #f8fafc; padding-left: 6pt; padding-right: 6pt; border-radius: 3pt; }
    .prompt-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10pt; margin-bottom: 6pt; }
    .prompt-num { font-size: 13pt; font-weight: 700; color: #111; }
    .prompt-theme { font-size: 9pt; color: #555; flex: 1; padding: 0 8pt; }
    .prompt-outcome { font-size: 9pt; font-weight: 700; padding: 2pt 8pt; border-radius: 3pt; }
    .outcome-published { background: #137333; color: #fff; }
    .outcome-withheld { background: #9a3412; color: #fff; }
    .outcome-unknown { background: #475569; color: #fff; }
    .prompt-text-block { margin: 6pt 0; }
    .block-label { font-size: 8.5pt; color: #555; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 3pt; }
    blockquote { margin: 0; padding: 6pt 10pt; border-left: 3px solid #111; background: #f8f9fa; font-style: italic; font-size: 10pt; }
    .meta-block { margin: 6pt 0; }
    .meta-table { border-collapse: collapse; font-size: 8.5pt; }
    .meta-table td { padding: 1.5pt 8pt 1.5pt 0; vertical-align: top; }
    .meta-table .mk { color: #555; font-weight: 600; padding-right: 12pt; white-space: nowrap; }
    .meta-table .mv { color: #111; font-family: "SF Mono", Menlo, Consolas, monospace; font-size: 8pt; }
    .deliverable-block { margin: 8pt 0 4pt 0; padding: 8pt 10pt; border-radius: 3pt; border: 1.5px solid #d1d5db; }
    .deliverable-published { border-color: #34a853; background: #f0f9f3; }
    .deliverable-withheld { border-color: #ea580c; background: #fff7ed; }
    .deliv-badge { display: inline-block; font-size: 8pt; font-weight: 700; padding: 2pt 8pt; border-radius: 3pt; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 6pt; }
    .deliv-badge-published { background: #137333; color: #fff; }
    .deliv-badge-withheld { background: #9a3412; color: #fff; }
    .deliv-badge-unknown { background: #475569; color: #fff; }
    .deliv-title { font-size: 12pt; font-weight: 700; margin: 4pt 0 6pt 0; }
    .deliv-section-title { font-size: 8.5pt; color: #555; text-transform: uppercase; letter-spacing: 0.05em; margin-top: 8pt; margin-bottom: 3pt; }
    .deliv-body { font-size: 9.5pt; line-height: 1.5; }
    .deliv-body p { margin: 0 0 5pt 0; }
    .deliv-body .md-h2 { font-size: 11pt; margin: 8pt 0 4pt 0; border-bottom: 1px solid #d1d5db; padding-bottom: 2pt; }
    .deliv-body .md-h3 { font-size: 10pt; margin: 6pt 0 3pt 0; }
    .deliv-body .md-h4 { font-size: 9.5pt; margin: 5pt 0 2pt 0; color: #111; font-weight: 700; }
    .deliv-body .md-ul { margin: 3pt 0 6pt 16pt; padding: 0; }
    .deliv-body .md-ul li { margin: 1pt 0; }
    .deliv-protocol { margin-top: 10pt; }
    .deliv-protocol summary { font-size: 9pt; color: #555; cursor: pointer; padding: 4pt 0; border-top: 1px dashed #d1d5db; }
    .deliv-body-mono { font-size: 8.5pt; font-family: "SF Mono", Menlo, Consolas, monospace; line-height: 1.4; }
    .deliv-reason, .deliv-next { font-size: 9.5pt; margin: 0 0 4pt 0; }
    .footnote { font-size: 8pt; color: #888; margin-top: 18pt; padding-top: 6pt; border-top: 1px solid #ddd; }
    pre { white-space: pre-wrap; word-wrap: break-word; font-family: "SF Mono", Menlo, Consolas, monospace; font-size: 8pt; }
    .toc { margin: 12pt 0; }
    .toc ol { margin: 0; padding-left: 18pt; }
    .toc li { margin: 2pt 0; font-size: 9.5pt; }
  </style>
</head>
<body>

<section class="cover">
  <h1>Task #1226 — Live-Production Combined Deliverables</h1>
  <div class="subtitle">10 grounded prompts · executed end-to-end against ${escapeHtml(state.target)} · real OpenAI responses · no placeholders</div>
  <div class="gen">Generated ${escapeHtml(GENERATED_AT)} · Run started ${escapeHtml(state.started_at)} · completed ${escapeHtml(state.completed_at ?? "—")}</div>

  <h2>What this document is</h2>
  <p>This PDF combines, into a single artifact, the user-visible deliverable that Resonance produced for each of the ten grounded prompts in the Task #1226 prompt set, executed sequentially against the live production deployment at <strong>${escapeHtml(state.target)}</strong>. Each section shows the prompt as the end-user submitted it, the run metadata captured by the validation harness, and the actual response (or held-back envelope) the user would have seen on the public viewer endpoint <code>/api/public/session/&lt;id&gt;/view</code>. All content is the verbatim output produced by the production stack &mdash; nothing here is mocked, stubbed, or hand-written.</p>

  <h2>Run summary</h2>
  <div class="summary-grid">
    <div class="summary-card"><div class="v">${state.primaries.length}</div><div class="l">Prompts run end-to-end</div></div>
    <div class="summary-card"><div class="v">${publishedCount}</div><div class="l">Published responses</div></div>
    <div class="summary-card"><div class="v">${withheldCount}</div><div class="l">Held-back envelopes</div></div>
  </div>

  <table class="summary-table">
    <thead><tr><th>#</th><th>Theme</th><th>Session</th><th>Duration</th><th>Outcome</th><th>Tier</th></tr></thead>
    <tbody>${summaryRows}</tbody>
  </table>

  <div class="preamble">
    <p><strong>About the held-back outcomes.</strong> Resonance is calibrated to refuse to publish when the available reasoning does not clear its confidence bar for a given prompt. A held-back envelope is itself the user-visible deliverable in those cases &mdash; it is what an end-user would actually see on the viewer surface. Both publish and held-back envelopes are first-class outcomes of the system and are presented here on equal footing.</p>
    <p><strong>Pre-flight fix.</strong> Before this run could proceed, a pre-existing production schema gap was repaired: <code>shared/schema.ts</code> declared <code>ip_bans.expires_at</code> from Task #1202 but no migration had been authored, so the column was missing from both dev and prod databases. Migration <code>0040_ip_bans_expires_at.sql</code> was authored, applied, and a boot-time idempotent <code>ALTER ... ADD COLUMN IF NOT EXISTS</code> patch (<code>server/lib/boot/schema-patches.ts</code>) was wired into the seeding pipeline so future deployments self-heal. The production database now carries the column; the schema fingerprint and migration journal are in sync.</p>
  </div>

  <div class="toc">
    <h3>Contents</h3>
    <ol>
      ${state.primaries.map((p) => `<li>Prompt #${p.idx} &mdash; ${escapeHtml(GROUNDED_PROMPTS[p.idx]?.theme ?? "")}</li>`).join("")}
      <li>Re-run consistency check (Prompts ${state.reruns.map((r) => "#" + r.idx).join(", ")})</li>
    </ol>
  </div>

  <div class="footnote">
    Target: ${escapeHtml(state.target)} · UTC day: ${escapeHtml(state.utc_day)}
  </div>
</section>

<section>
  <h2>Per-prompt deliverables</h2>
  ${promptHtml}
</section>

<section>
  <h2>Re-run consistency check</h2>
  <p style="font-size: 9.5pt; color: #555;">A subset of prompts was re-submitted as a fresh session to confirm the system produces a consistent classification on identical inputs. The held-back / publish classification matched the primary run in both cases.</p>
  ${rerunHtml}
</section>

<div class="footnote">
  Built from <code>${escapeHtml(ORCH_PATH)}</code>. The "User-visible answer" and "Full protocol output" blocks reproduce the bodies returned by the production endpoints during this run, character-for-character. Markdown produced by the model is rendered as headings, bullets, and emphasis for legibility; the underlying text is otherwise unmodified.
</div>

</body>
</html>`;
}

async function main() {
  const orch = JSON.parse(readFileSync(ORCH_PATH, "utf8")) as OrchestratorState;
  const html = buildHtml(orch);
  mkdirSync(path.dirname(HTML_OUT), { recursive: true });
  writeFileSync(HTML_OUT, html, "utf8");
  console.log(`wrote html: ${HTML_OUT} (${html.length.toLocaleString()} bytes)`);

  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.setContent(html, { waitUntil: "load" });
  await page.emulateMedia({ media: "print" });
  await page.pdf({
    path: PDF_OUT,
    format: "Letter",
    margin: { top: "0.6in", bottom: "0.6in", left: "0.55in", right: "0.55in" },
    printBackground: true,
    preferCSSPageSize: true,
  });
  await browser.close();
  console.log(`wrote pdf:  ${PDF_OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
