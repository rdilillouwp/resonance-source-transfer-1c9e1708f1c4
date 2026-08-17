#!/usr/bin/env tsx
/**
 * Build a downloadable PDF for the single-prompt live run captured by
 * `scripts/qa/single-prompt-live.ts`. Reads `state.json` + `REPORT.md` from
 * QA_OUT_DIR and emits `single-prompt-live-report.pdf` (and the HTML preview).
 */
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const OUT_DIR = process.env.QA_OUT_DIR ?? ".local/qa/single-prompt-2026-05-01";
const STATE_PATH = path.join(OUT_DIR, "state.json");
const REPORT_PATH = path.join(OUT_DIR, "REPORT.md");
const PDF_OUT = process.env.PDF_OUT ?? path.join(OUT_DIR, "single-prompt-live-report.pdf");
const HTML_OUT = process.env.HTML_OUT ?? path.join(OUT_DIR, "single-prompt-live-report.html");

mkdirSync(OUT_DIR, { recursive: true });

function escapeHtml(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function mdToHtml(md: string): string {
  // Minimal markdown → html for our report's known constructs.
  const lines = md.split("\n");
  const out: string[] = [];
  let inTable = false;
  let inList = false;
  let inCode = false;

  const flushList = () => { if (inList) { out.push("</ul>"); inList = false; } };
  const flushTable = () => { if (inTable) { out.push("</tbody></table>"); inTable = false; } };

  const inlineFmt = (s: string) =>
    escapeHtml(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>");

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (ln.startsWith("```")) {
      flushList(); flushTable();
      if (!inCode) { inCode = true; out.push("<pre><code>"); }
      else { inCode = false; out.push("</code></pre>"); }
      continue;
    }
    if (inCode) { out.push(escapeHtml(ln)); continue; }
    if (ln.startsWith("# ")) { flushList(); flushTable(); out.push(`<h1>${inlineFmt(ln.slice(2))}</h1>`); continue; }
    if (ln.startsWith("## ")) { flushList(); flushTable(); out.push(`<h2>${inlineFmt(ln.slice(3))}</h2>`); continue; }
    if (ln.startsWith("### ")) { flushList(); flushTable(); out.push(`<h3>${inlineFmt(ln.slice(4))}</h3>`); continue; }
    if (/^---\s*$/.test(ln)) { flushList(); flushTable(); out.push("<hr/>"); continue; }
    if (/^\|.+\|\s*$/.test(ln)) {
      const cells = ln.replace(/^\||\|$/g, "").split("|").map(c => c.trim());
      const next = lines[i + 1] ?? "";
      const isHeaderSeparator = /^\|[\s:|-]+\|\s*$/.test(next);
      if (!inTable) {
        flushList();
        out.push('<table><thead><tr>' + cells.map(c => `<th>${inlineFmt(c)}</th>`).join("") + '</tr></thead><tbody>');
        inTable = true;
        if (isHeaderSeparator) { i++; continue; }
      } else {
        out.push("<tr>" + cells.map(c => `<td>${inlineFmt(c)}</td>`).join("") + "</tr>");
      }
      continue;
    } else if (inTable) {
      flushTable();
    }
    if (/^[-*]\s+/.test(ln)) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push(`<li>${inlineFmt(ln.replace(/^[-*]\s+/, ""))}</li>`);
      continue;
    }
    flushList();
    if (ln.trim() === "") { out.push(""); continue; }
    if (ln.startsWith("> ")) { out.push(`<blockquote>${inlineFmt(ln.slice(2))}</blockquote>`); continue; }
    out.push(`<p>${inlineFmt(ln)}</p>`);
  }
  flushList(); flushTable();
  return out.join("\n");
}

const state = JSON.parse(readFileSync(STATE_PATH, "utf8"));
const reportMd = readFileSync(REPORT_PATH, "utf8");
const reportHtml = mdToHtml(reportMd);

const ai = state.finalCapture?.adminAdaptive?.json ?? {};
const tel = ai?.telemetry ?? {};
const ac = state.finalCapture?.adminContent?.json ?? {};
const viewer = state.finalCapture?.viewer?.json ?? {};

const telemetryRows = Object.entries({
  publicationState: tel.publicationState,
  publicationReasonCode: tel.publicationReasonCode,
  terminalState: tel.terminalState,
  finalPublicAnswerSynthesisFailureClass: tel.finalPublicAnswerSynthesisFailureClass,
  finalPublicAnswerSynthesisFailureDetail: tel.finalPublicAnswerSynthesisFailureDetail,
  r6OutcomeReason: tel.r6OutcomeReason,
  deliveryGateFailureReason: tel.deliveryGateFailureReason,
  finalPublicAnswerSource: tel.finalPublicAnswerSource,
  finalPublicAnswerResolverReasons: JSON.stringify(tel.finalPublicAnswerResolverReasons),
  synthValidationState: tel.synthValidationState,
  lockedRouteFamily: tel.lockedRouteFamily,
  routeFamilyConfidence: tel.routeFamilyConfidence,
}).map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td><code>${escapeHtml(String(v ?? "null"))}</code></td></tr>`).join("");

const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Single Prompt Live Run — Session ${state.sessionId}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 880px; margin: 32px auto; color: #111; line-height: 1.55; padding: 0 24px; }
  h1 { border-bottom: 2px solid #111; padding-bottom: 6px; }
  h2 { margin-top: 32px; border-bottom: 1px solid #ccc; padding-bottom: 4px; }
  h3 { margin-top: 24px; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 13px; }
  th, td { border: 1px solid #d0d0d0; padding: 6px 10px; text-align: left; vertical-align: top; }
  th { background: #f4f4f4; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; background: #f4f4f4; padding: 1px 5px; border-radius: 3px; }
  pre { background: #f4f4f4; padding: 12px; border-radius: 4px; overflow-x: auto; font-size: 12px; line-height: 1.4; white-space: pre-wrap; word-wrap: break-word; }
  pre code { background: none; padding: 0; font-size: 12px; }
  blockquote { border-left: 4px solid #888; margin: 12px 0; padding: 4px 16px; color: #333; background: #fafafa; }
  hr { border: 0; border-top: 1px solid #ddd; margin: 24px 0; }
  .pagebreak { page-break-before: always; }
  @page { margin: 18mm; }
</style></head><body>
${reportHtml}

<div class="pagebreak"></div>
<h1>Appendix A — Admin Telemetry (full)</h1>
<table><tbody>${telemetryRows}</tbody></table>

<h3>Hardlock justification</h3>
<pre><code>${escapeHtml(JSON.stringify(tel.hardlockJustification ?? null, null, 2))}</code></pre>

<h3>Quality gate</h3>
<pre><code>${escapeHtml(JSON.stringify(tel.qualityGate ?? null, null, 2))}</code></pre>

<div class="pagebreak"></div>
<h1>Appendix B — Synthesized output (rejected by candidate-contract validator)</h1>
<p>This is the full text the synthesis stage produced before the candidate-contract validator stamped <code>structural_candidate_invalid</code> on it. It is not what the user sees — the user sees the canonical "held back" copy. Included here so you can read what synthesis attempted. (This is the synthesizer's own output, gated by the candidate contract — not the unprotected GPT baseline; that one is intentionally NOT included in this PDF, consistent with the F-002 baseline lock.)</p>
<pre><code>${escapeHtml(ac.finalOutput ?? "")}</code></pre>

<div class="pagebreak"></div>
<h1>Appendix C — User-facing public response</h1>
<pre><code>${escapeHtml(JSON.stringify({
  publicationState: viewer.publicationState,
  publicOutcome: viewer.publicOutcome,
  publicResponse: viewer.publicResponse,
}, null, 2))}</code></pre>

</body></html>`;

writeFileSync(HTML_OUT, html);
console.log(`HTML written: ${HTML_OUT}`);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: "load" });
  await page.pdf({
    path: PDF_OUT,
    format: "Letter",
    printBackground: true,
    margin: { top: "18mm", right: "18mm", bottom: "18mm", left: "18mm" },
  });
  await browser.close();
  console.log(`PDF written:  ${PDF_OUT}`);
})().catch(e => { console.error("PDF FATAL:", e); process.exit(1); });
