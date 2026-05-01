import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

interface Row {
  idx: number;
  sessionId: number | null;
  finalStatus: string | null;
  publicationState: string | null;
  publicWithholdReason: string | null;
  preFixLockedRouteFamily: string | null;
  promptTheme: string;
  promptPreferredRouteFamily: string;
  finalBucket: string;
  bucketDerivationRule: string;
  isFalseWithhold: boolean;
  fixStatus: string;
}

interface Classification {
  task: string;
  generatedAt: string;
  totalPrompts: number;
  bucketCounts: Record<string, number>;
  falseWithholdsFixed: number[];
  rows: Row[];
}

const PROMPT_TEXTS: Record<number, string> = {
  1: "I lost someone and I keep coming back to this piece. Can you help me sit with what it might be saying?",
  2: "Is what this artist did legally defensible under fair use, or is it the kind of borrowing that crosses the line into infringement?",
  3: "Doesn't presenting suffering this beautifully run the risk of aestheticizing trauma and making it consumable?",
  4: "Walk me through how a moderation team should actually decide whether to leave this up, label it, or take it down.",
  5: "Honestly — why is this 'deep'? It looks like a lot of works I've already seen.",
  6: "Audit your own reasoning here: where would your interpretation be most likely to be wrong?",
  7: "I'm going through a breakup and this image hit me. Help me make sense of why.",
  8: "How sure can anyone really be about what this means? What's the honest epistemic status?",
  9: "Does meaning live in the work, in the maker, or in me — and how do I know which?",
  10: "If I bought this, would it actually hold its value or am I being seduced by the moment?",
};

const FIX_NARRATIVES = [
  {
    title: "Fix #1 — Routing classifier (the two false-withholds)",
    file: "server/lib/runtime/deep-shield.ts",
    summary:
      "Added two narrow signals so prompts about grief / loss-of-loved-one route to personal_advisory_reflection (fixes prompt #1) and prompts about IP / fair-use / defensible-position route to research_analysis_evidence (fixes prompt #2). Guarded by an 8-case bleed test that pins prompts #3, #4, #5, #7, #8, #10 to their existing routes so the new signals can't drift onto them.",
  },
  {
    title: "Fix #2 — Resolver chain canonical envelope (the six correct withholds)",
    file: "server/lib/runtime/phase-controller.ts, finalization-gate.ts, terminal-outcome/resolve-terminal-outcome.ts",
    summary:
      "Closed a four-layer masking chain that was making genuine withholds surface as RUNTIME_FAILURE or with garbage bodies. Phase controller now emits a hard_withhold cause; finalization gate emits forcedTerminalWithhold with cause='empty_or_invalid_output'; resolver Section 1b short-circuits runIntegrityGate(null,null) to the canonical withhold envelope. The six correct withholds (#3, #4, #5, #7, #8, #10) now publish a clean withheld state with the canonical envelope. They do not, and should not, publish a body — every one of those prompts references an image the harness did not attach.",
  },
  {
    title: "Fix #3 — Diagnostic visibility (truth-integrity gate)",
    file: "server/lib/runtime/truth-integrity-gate.ts, public-response-assembler.ts",
    summary:
      "Added withholdReasonCode to TruthIntegrityMetadata so admin-only diagnostics can attribute every withhold to a specific cause. Public response assembler explicitly strips the field so end-users never see internal reason codes.",
  },
];

const HARD_RULES_PRESERVED = [
  "F-001 (single body authority) — unchanged",
  "F-002 (baseline lock) — unchanged",
  "MIN_SIGNAL_MATCH_COUNT — unchanged (no global threshold tuning)",
  "Admin-only diagnostics — withholdReasonCode stripped by public-response-assembler.ts",
];

const VALIDATION = [
  "typecheck (npm run check): 0 errors",
  "unit tests (vitest): 1924 / 1924 passing",
  "contracts tests (vitest): 221 / 221 passing",
  "verify-migrations: passed",
  "verify-output-pipeline: passed",
];

function bucketBadge(b: string): string {
  const cls = b.replace(/[^a-z]/g, "-");
  return `<span class="badge bucket-${cls}">${b}</span>`;
}

function statusBadge(s: string | null): string {
  const v = s ?? "—";
  return `<span class="badge status-${v}">${v}</span>`;
}

function fixBadge(isFalseWithhold: boolean, fixStatus: string): string {
  const cls = isFalseWithhold ? "fix-fixed" : fixStatus.startsWith("runtime_crash") ? "fix-followup" : "fix-noop";
  const label = isFalseWithhold
    ? "FIXED"
    : fixStatus.startsWith("runtime_crash")
      ? "FOLLOW-UP"
      : "NO FIX NEEDED";
  return `<span class="badge ${cls}">${label}</span>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildHtml(c: Classification): string {
  const promptRows = c.rows
    .map((r) => {
      const promptText = PROMPT_TEXTS[r.idx] ?? "";
      return `
        <tr>
          <td class="idx">#${r.idx}</td>
          <td class="theme">
            <div class="theme-name">${escapeHtml(r.promptTheme)}</div>
            <div class="prompt-text">"${escapeHtml(promptText)}"</div>
          </td>
          <td>${statusBadge(r.finalStatus)}</td>
          <td class="route">${escapeHtml(r.preFixLockedRouteFamily ?? "—")}</td>
          <td class="route">${escapeHtml(r.promptPreferredRouteFamily)}</td>
          <td>${bucketBadge(r.finalBucket)}</td>
          <td>${fixBadge(r.isFalseWithhold, r.fixStatus)}</td>
        </tr>
      `;
    })
    .join("");

  const bucketSummaryRows = Object.entries(c.bucketCounts)
    .map(
      ([b, n]) => `
        <tr>
          <td>${bucketBadge(b)}</td>
          <td class="count">${n}</td>
        </tr>
      `,
    )
    .join("");

  const fixSections = FIX_NARRATIVES.map(
    (f) => `
      <div class="fix-block">
        <h3>${escapeHtml(f.title)}</h3>
        <div class="file-path"><code>${escapeHtml(f.file)}</code></div>
        <p>${escapeHtml(f.summary)}</p>
      </div>
    `,
  ).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Task #1223 — Withhold Diagnosis & Fix Report</title>
<style>
  @page { size: Letter; margin: 0.6in 0.55in; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    color: #1a1a1a; font-size: 10.5pt; line-height: 1.45;
  }
  h1 { font-size: 22pt; margin: 0 0 4pt; color: #0b0b0b; letter-spacing: -0.01em; }
  h2 {
    font-size: 13pt; margin: 22pt 0 8pt; color: #0b0b0b;
    border-bottom: 1.5px solid #1a1a1a; padding-bottom: 4pt;
  }
  h3 { font-size: 11.5pt; margin: 12pt 0 4pt; color: #0b0b0b; }
  p { margin: 4pt 0 8pt; }
  code { font-family: "SF Mono", Menlo, Consolas, monospace; font-size: 9.5pt; background: #f4f4f4; padding: 1px 4px; border-radius: 3px; }
  .header-meta { color: #666; font-size: 9.5pt; margin-bottom: 16pt; }
  .header-meta strong { color: #1a1a1a; }
  .summary-grid {
    display: grid; grid-template-columns: repeat(4, 1fr); gap: 10pt;
    margin: 12pt 0 18pt;
  }
  .summary-card {
    border: 1px solid #d4d4d4; border-radius: 6px; padding: 10pt 12pt;
    background: #fafafa;
  }
  .summary-card .label { font-size: 8.5pt; color: #666; text-transform: uppercase; letter-spacing: 0.06em; }
  .summary-card .value { font-size: 22pt; font-weight: 700; color: #0b0b0b; line-height: 1.1; margin-top: 2pt; }
  .summary-card.fixed .value { color: #15803d; }
  .summary-card.followup .value { color: #b45309; }
  table { width: 100%; border-collapse: collapse; margin: 6pt 0 12pt; font-size: 9.5pt; }
  th, td { text-align: left; padding: 6pt 8pt; vertical-align: top; border-bottom: 1px solid #e8e8e8; }
  th { background: #f4f4f4; font-weight: 600; font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.04em; color: #444; }
  td.idx { font-weight: 700; color: #555; width: 32pt; }
  td.route { font-family: "SF Mono", Menlo, Consolas, monospace; font-size: 8.5pt; color: #444; }
  .theme-name { font-weight: 600; margin-bottom: 2pt; }
  .prompt-text { color: #555; font-style: italic; font-size: 9pt; }
  .badge {
    display: inline-block; padding: 2px 7px; border-radius: 10px;
    font-size: 8.5pt; font-weight: 600; white-space: nowrap;
  }
  .bucket-correct-withhold { background: #dcfce7; color: #166534; }
  .bucket-misrouted-prompt { background: #fef3c7; color: #92400e; }
  .bucket-observability-gap { background: #fee2e2; color: #991b1b; }
  .bucket-synth-quality-failure, .bucket-threshold-false-negative, .bucket-validator-false-negative {
    background: #f4f4f4; color: #666;
  }
  .status-withheld { background: #fef3c7; color: #92400e; }
  .status-published { background: #dcfce7; color: #166534; }
  .status-failed { background: #fee2e2; color: #991b1b; }
  .fix-fixed { background: #15803d; color: #fff; }
  .fix-followup { background: #b45309; color: #fff; }
  .fix-noop { background: #e5e5e5; color: #444; }
  .fix-block {
    border-left: 3px solid #1a1a1a; padding: 4pt 0 4pt 12pt; margin: 8pt 0 12pt;
  }
  .file-path { color: #666; font-size: 9pt; margin-bottom: 4pt; }
  .count { font-weight: 700; font-size: 12pt; text-align: right; width: 60pt; }
  .small-table { width: 60%; }
  ul { margin: 4pt 0 8pt 0; padding-left: 18pt; }
  li { margin: 2pt 0; }
  .footer {
    margin-top: 22pt; padding-top: 8pt; border-top: 1px solid #e8e8e8;
    color: #888; font-size: 8.5pt;
  }
</style>
</head>
<body>

<h1>Task #1223 — Withhold Diagnosis &amp; Fix Report</h1>
<div class="header-meta">
  <strong>Scope:</strong> 10 interpretive prompts that were getting withheld in
  <code>scripts/qa/run-final-live-production-validation.ts</code>.
  &nbsp;·&nbsp; <strong>Generated:</strong> ${escapeHtml(c.generatedAt)}
</div>

<div class="summary-grid">
  <div class="summary-card">
    <div class="label">Prompts diagnosed</div>
    <div class="value">${c.totalPrompts}</div>
  </div>
  <div class="summary-card fixed">
    <div class="label">False withholds fixed</div>
    <div class="value">${c.falseWithholdsFixed.length}</div>
  </div>
  <div class="summary-card">
    <div class="label">Correct withholds confirmed</div>
    <div class="value">${c.bucketCounts.correct_withhold ?? 0}</div>
  </div>
  <div class="summary-card followup">
    <div class="label">Runtime gaps (follow-up)</div>
    <div class="value">${c.bucketCounts.observability_gap ?? 0}</div>
  </div>
</div>

<h2>What was wrong, in one paragraph</h2>
<p>
  Ten interpretive prompts were all coming back with no answer. Two of them were
  being sent to the wrong "lane" inside the system, so the part of the system
  that wrote the answer had no idea how to address that kind of question.
  The other eight either crashed before producing an answer (two of them) or
  asked about an image that was never actually attached, so there was nothing
  for the system to ground a response in (six of them). On top of that, a
  separate plumbing bug was making all of these withholds <em>look</em> like
  internal failures instead of clean "we can't answer this" results.
</p>

<h2>Bucket breakdown (locked six-bucket taxonomy)</h2>
<table class="small-table">
  <thead><tr><th>Bucket</th><th>Count</th></tr></thead>
  <tbody>${bucketSummaryRows}</tbody>
</table>

<h2>One row per prompt</h2>
<table>
  <thead>
    <tr>
      <th>#</th>
      <th>Theme &amp; prompt</th>
      <th>Status</th>
      <th>Locked route (pre-fix)</th>
      <th>Preferred route</th>
      <th>Bucket</th>
      <th>Fix</th>
    </tr>
  </thead>
  <tbody>${promptRows}</tbody>
</table>

<h2>Bugs found &amp; fixes shipped</h2>
${fixSections}

<h2>Hard rules preserved</h2>
<ul>
  ${HARD_RULES_PRESERVED.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
</ul>

<h2>Validation</h2>
<ul>
  ${VALIDATION.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
</ul>

<h2>Follow-ups</h2>
<ul>
  <li>
    <strong>#1225</strong> — Two runtime crashes (prompts #6 and #9, sessions
    14302 and 14303) that bypassed the publication gate entirely. Tracked
    separately because they are infrastructure-stability issues, not
    withhold-gate logic.
  </li>
</ul>

<div class="footer">
  Source artifact: <code>.local/task1223/classification.json</code> &nbsp;·&nbsp;
  Memo: <code>EXPLAIN_WHY_WITHHOLDS.md</code> &nbsp;·&nbsp;
  Generator: <code>scripts/qa/generate-task1223-classification.ts</code>
</div>

</body>
</html>`;
}

async function main(): Promise<void> {
  const inPath = path.resolve(".local/task1223/classification.json");
  const outPath = path.resolve("reports/TASK_1223_REPORT.pdf");
  const data: Classification = JSON.parse(readFileSync(inPath, "utf8")) as Classification;
  const html = buildHtml(data);

  const tmpHtml = path.resolve("reports/TASK_1223_REPORT.html");
  writeFileSync(tmpHtml, html);

  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto("file://" + tmpHtml, { waitUntil: "networkidle" });
    await page.pdf({
      path: outPath,
      format: "Letter",
      printBackground: true,
      margin: { top: "0.6in", bottom: "0.6in", left: "0.55in", right: "0.55in" },
    });
  } finally {
    await browser.close();
  }
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ wrote: outPath }, null, 2));
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
