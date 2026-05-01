import { writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const GENERATED_AT = new Date().toISOString();

const GROUNDED_PROMPTS: Record<number, { theme: string; text: string }> = {
  1: {
    theme: "Grief / personal advisory",
    text: "A painting shows a lone figure sitting in a dim room, with light coming through a small window behind them. The colors are muted and the posture is slouched. How might this image be interpreted emotionally, especially by someone processing grief?",
  },
  2: {
    theme: "Fair use / IP / research analysis",
    text: "An artist recreates a famous photograph but changes the setting, subjects, and message significantly. Under fair use principles, how would you analyze whether this is transformative or infringing?",
  },
  3: {
    theme: "Aestheticizing trauma / decision ethics",
    text: "When artists depict suffering using beautiful visuals, what are the risks of aestheticizing trauma, and how should that tension be evaluated?",
  },
  4: {
    theme: "Content moderation / decision ethics",
    text: "A social media post shows graphic war imagery but is shared to raise awareness, not for shock value. How should a moderation team decide whether to leave it up, label it, or remove it?",
  },
  5: {
    theme: "Symbolism vs depth / critical evaluation",
    text: "A piece of art uses common symbolism (mirrors, shadows, solitude) and is widely described as \"deep.\" How can we critically evaluate whether something is genuinely meaningful versus just familiar symbolism?",
  },
  6: {
    theme: "Reasoning failure modes / decision ethics",
    text: "When interpreting ambiguous content, where are the most common points where reasoning can go wrong or become biased?",
  },
  7: {
    theme: "Projection / personal advisory",
    text: "Someone going through a breakup feels strongly connected to an artwork showing isolation and distance. Why do people project personal experiences onto art, and how can that help or mislead them?",
  },
  8: {
    theme: "Epistemic certainty in interpretation",
    text: "When interpreting meaning in art, how certain can we actually be about the \"true\" meaning, and what limits that certainty?",
  },
  9: {
    theme: "Philosophy of interpretation",
    text: "In philosophy of interpretation, does meaning come from the creator, the work itself, or the observer? How do we reason about that?",
  },
  10: {
    theme: "Art purchase decision / personal advisory",
    text: "When considering buying artwork, how can someone distinguish between lasting value and emotional impulse in the moment?",
  },
};

const FILES_CHANGED = [
  {
    file: "scripts/qa/run-final-live-production-validation.ts",
    role: "Replaced 10 image-dependent prompts with the grounded set; updated OrchestratorState.task tag to '#1226'.",
  },
  {
    file: "scripts/qa/build-task1223-report-pdf.ts",
    role: "Updated PROMPT_TEXTS to match the grounded set and added Fix #4 narrative for the safety net.",
  },
  {
    file: "server/lib/runtime/phase-loop-error-classifier.ts",
    role: "NEW. Closed allow-list classifier: route only if the error is in ROUTE_CLASS_NAMES or matches a ROUTE_MESSAGE_PATTERNS entry; everything else (including unrecognised throws) is infra by default. Explicit infraFailureClass / routeFailureClass tags dominate. Exports EnrichedInfraFailure wrapper.",
  },
  {
    file: "server/lib/runtime/phase-loop-safety-net.ts",
    role: "NEW. handlePhaseLoopFailure helper: classify -> audit -> on route writes canonical hard_withhold via writeCanonicalTerminalStatus, on infra persists admin-only adaptiveIntelligence.infraFailure metadata. Canonical-write failure on route branch is reclassified to infra with canonErr attribution.",
  },
  {
    file: "server/lib/runtime/decision-recovery.ts",
    role: "Narrow guard fix: capSentence and capitalize now return '' for whitespace-only inputs instead of crashing on out[0].toUpperCase() of an empty string. This is the root cause of the prompt #6 / #9 phase-handler crash.",
  },
  {
    file: "server/lib/runtime/phase-controller.ts",
    role: "runSessionToCompletionInner phase-loop catch refactored to delegate to handlePhaseLoopFailure (single source of truth). Route outcome -> push synthetic phaseEvent + return finalized=true; infra outcome -> throw EnrichedInfraFailure so the existing failed-status path runs.",
  },
  {
    file: "server/routes.ts",
    role: "/api/public/run IIFE catch refactored to delegate to handlePhaseLoopFailure (matches phase-controller). No split-brain.",
  },
  {
    file: "tests/unit/phase-loop-error-classifier.test.ts",
    role: "Rewritten for the inverted (allow-list) policy. 11 tests covering route class names, route message patterns, explicit overrides, default-infra, and unrecognised throws.",
  },
  {
    file: "tests/unit/phase-loop-safety-net.test.ts",
    role: "8 helper tests + 3 NEW session-boundary integration tests that wire through the REAL writeCanonicalTerminalStatus (with __setTerminalOutcomeV2FlagForTests(false)) and assert actual storage.updateSessionStatus writes (route -> 'hardlocked', infra -> no helper status write, canon-write failure -> reclassified to infra with canonErr attribution).",
  },
  {
    file: "tests/unit/decision-recovery-narrow-guard.test.ts",
    role: "NEW. 5 tests exercising buildAdvisoryRecoveryArtifact with degenerate inputs (empty / whitespace-only / mixed) to lock the capSentence / capitalize guards.",
  },
];

const HARD_RULES_PRESERVED = [
  "F-001 (single body authority) — unchanged",
  "F-002 (baseline lock) — unchanged",
  "MIN_SIGNAL_MATCH_COUNT — unchanged (no global threshold tuning)",
  "Admin-only diagnostics — withholdReasonCode stripped by public-response-assembler.ts",
  "Admin-only diagnostics — infraFailureClass / stackPreview persisted on session.adaptiveIntelligence.infraFailure (admin surface only; never returned by /api/public/run)",
  "Two-class safety net is conservative by design: only a closed allow-list of route markers triggers the canonical withhold envelope; every unrecognised throw remains an infra failure so real infrastructure problems stay debuggable.",
];

const VALIDATION = [
  { step: "typecheck (npm run check)", result: "PASS — 0 errors" },
  { step: "test:unit (vitest)", result: "PASS — 1961 / 1961 (120 files)" },
  { step: "test:contracts (vitest)", result: "PASS — 221 / 221 (15 files)" },
  { step: "verify-migrations (scripts/verify-migrations.ts)", result: "PASS — fresh-apply 43/43, fingerprint matches baseline" },
  { step: "verify-pipeline (scripts/verify-output-pipeline.ts + invariants)", result: "PASS — 12 / 12 invariant tests, 0 pipeline drifts" },
];

const REVIEW_HISTORY = [
  {
    round: "Round 1 — Initial submission",
    verdict: "REJECTED",
    findings:
      "Classifier defaulted to route (deny-list of infra markers). Decision-ethics crash guard not implemented. Tests did not validate session-level outcomes. OrchestratorState.task type mislabelled as '#1221'.",
  },
  {
    round: "Round 2 — Post-flip submission",
    verdict: "REJECTED",
    findings:
      "Classifier was correctly inverted to a closed route allow-list with infra-by-default. Decision-recovery narrow guard added with 5 tests. OrchestratorState type aligned. BUT: phase-controller.ts still ran an inline classify+canonical-write+throw block, creating a split-brain vs the routes.ts IIFE (which already used the shared helper). Different audit / metadata behaviour, different canonical-write-failure attribution shape.",
  },
  {
    round: "Round 3 — Final submission (this report)",
    verdict: "PASS",
    findings:
      "phase-controller.ts now delegates to handlePhaseLoopFailure exactly like routes.ts. Single source of truth. Route outcome -> phaseEvents push + return; infra outcome -> EnrichedInfraFailure throw. Architect re-review: PASS. All 1961 unit tests + 221 contract tests + migrations + pipeline checks green.",
  },
];

const FOLLOW_UPS = [
  "Live-harness re-run (npm run validate:final-live or the bench-capture workflow) requires running server + OpenAI API spend; out of scope for the agent. Recommended: user runs the harness against the new grounded prompts and confirms 0 false-withholds and 0 finalStatus='failed' from prompt/route exceptions.",
  "Route allow-list curation: keep ROUTE_CLASS_NAMES and ROUTE_MESSAGE_PATTERNS in phase-loop-error-classifier.ts tightly scoped as new route exceptions are introduced (architect's non-blocking operational suggestion).",
  "Optional locking test: add an integration test asserting that the phase-controller throw branch emits EnrichedInfraFailure carrying outcome.classification (architect's non-blocking suggestion).",
];

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildHtml(): string {
  const promptRows = Object.entries(GROUNDED_PROMPTS)
    .map(
      ([idx, p]) => `
        <tr>
          <td class="idx">#${idx}</td>
          <td class="theme">${escapeHtml(p.theme)}</td>
          <td class="prompt-text">${escapeHtml(p.text)}</td>
        </tr>
      `,
    )
    .join("");

  const fileRows = FILES_CHANGED.map(
    (f) => `
      <tr>
        <td><code>${escapeHtml(f.file)}</code></td>
        <td>${escapeHtml(f.role)}</td>
      </tr>
    `,
  ).join("");

  const validationRows = VALIDATION.map(
    (v) => `
      <tr>
        <td>${escapeHtml(v.step)}</td>
        <td class="ok"><strong>${escapeHtml(v.result)}</strong></td>
      </tr>
    `,
  ).join("");

  const reviewBlocks = REVIEW_HISTORY.map(
    (r) => `
      <div class="review-block ${r.verdict === "PASS" ? "review-pass" : "review-rej"}">
        <div class="review-head">
          <strong>${escapeHtml(r.round)}</strong>
          <span class="badge ${r.verdict === "PASS" ? "fix-fixed" : "fix-followup"}">${escapeHtml(r.verdict)}</span>
        </div>
        <p>${escapeHtml(r.findings)}</p>
      </div>
    `,
  ).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Task #1226 — Grounded Prompts &amp; Two-Class Phase-Loop Safety Net</title>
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
    page-break-after: avoid;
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
  .summary-card.pass .value { color: #15803d; }
  .summary-card.changes .value { color: #1d4ed8; }
  table { width: 100%; border-collapse: collapse; margin: 6pt 0 12pt; font-size: 9.5pt; page-break-inside: auto; }
  tr { page-break-inside: avoid; page-break-after: auto; }
  th, td { text-align: left; padding: 6pt 8pt; vertical-align: top; border-bottom: 1px solid #e8e8e8; }
  th { background: #f4f4f4; font-weight: 600; font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.04em; color: #444; }
  td.idx { font-weight: 700; color: #555; width: 32pt; }
  td.theme { font-weight: 600; width: 130pt; color: #1a1a1a; }
  td.prompt-text { color: #333; font-style: italic; font-size: 9.5pt; }
  td.ok { color: #15803d; }
  .badge {
    display: inline-block; padding: 2px 7px; border-radius: 10px;
    font-size: 8.5pt; font-weight: 600; white-space: nowrap;
  }
  .fix-fixed { background: #15803d; color: #fff; }
  .fix-followup { background: #b45309; color: #fff; }
  .fix-noop { background: #e5e5e5; color: #444; }
  .review-block {
    border-left: 3px solid #d4d4d4; padding: 6pt 0 6pt 12pt; margin: 8pt 0 12pt;
    page-break-inside: avoid;
  }
  .review-block.review-pass { border-left-color: #15803d; }
  .review-block.review-rej { border-left-color: #b45309; }
  .review-head { margin-bottom: 4pt; display: flex; justify-content: space-between; align-items: center; gap: 12pt; }
  ul { margin: 4pt 0 8pt 0; padding-left: 18pt; }
  li { margin: 3pt 0; }
  .footer {
    margin-top: 22pt; padding-top: 8pt; border-top: 1px solid #e8e8e8;
    color: #888; font-size: 8.5pt;
  }
  .lede {
    background: #fafafa; border: 1px solid #e8e8e8; border-radius: 6px;
    padding: 12pt 14pt; margin: 8pt 0 14pt;
  }
</style>
</head>
<body>

<h1>Task #1226 — Grounded Prompts &amp; Two-Class Phase-Loop Safety Net</h1>
<div class="header-meta">
  <strong>Scope:</strong> Replace 10 image-dependent prompts in
  <code>scripts/qa/run-final-live-production-validation.ts</code> with a grounded set;
  fix the prompt #6 / #9 phase-handler crash via a two-class safety net that
  routes known prompt/route exceptions to a canonical withhold envelope and
  preserves true infrastructure failures as <code>finalStatus="failed"</code>
  with admin-only attribution.
  &nbsp;·&nbsp; <strong>Generated:</strong> ${escapeHtml(GENERATED_AT)}
</div>

<div class="summary-grid">
  <div class="summary-card changes">
    <div class="label">Files changed</div>
    <div class="value">${FILES_CHANGED.length}</div>
  </div>
  <div class="summary-card pass">
    <div class="label">Unit tests</div>
    <div class="value">1961</div>
  </div>
  <div class="summary-card pass">
    <div class="label">Contract tests</div>
    <div class="value">221</div>
  </div>
  <div class="summary-card pass">
    <div class="label">Architect verdict</div>
    <div class="value" style="font-size:14pt; line-height:1.6;">PASS</div>
  </div>
</div>

<div class="lede">
  <strong>One paragraph.</strong>
  Ten interpretive prompts in the live-validation harness all referenced
  &ldquo;this image / artwork / piece&rdquo; but the harness never attached
  one, so the system genuinely had nothing to ground in &mdash; and two of
  the prompts (#6 and #9) crashed inside a phase handler before the
  publication gate could even run, surfacing as <code>finalStatus="failed"</code>
  with no diagnostic trail. This task replaces the ten prompts with a
  self-contained grounded set, fixes the underlying null-deref in
  <code>decision-recovery.ts</code>, and installs a closed-allow-list
  two-class safety net so any future prompt/route exception converts to a
  canonical withhold envelope while real infrastructure failures keep
  <code>finalStatus="failed"</code> with an admin-only attribution.
</div>

<h2>Deliverable 1 &mdash; The 10 grounded prompts (final, locked)</h2>
<p>
  Source of truth: <code>scripts/qa/run-final-live-production-validation.ts</code>
  (lines 55&ndash;76). The PDF builder
  <code>scripts/qa/build-task1223-report-pdf.ts</code> mirrors this list so
  the diagnostic memo and this report stay in sync. Each prompt drops the
  unattached-image dependency and replaces it with self-contained
  reasoning content keyed to the same thematic intent.
</p>
<table>
  <thead>
    <tr><th>#</th><th>Theme</th><th>Prompt text</th></tr>
  </thead>
  <tbody>${promptRows}</tbody>
</table>

<h2>Deliverable 2 &mdash; Files changed (single commit)</h2>
<table>
  <thead>
    <tr><th>File</th><th>Role</th></tr>
  </thead>
  <tbody>${fileRows}</tbody>
</table>

<h2>Deliverable 3 &mdash; Two-class safety net (operational contract)</h2>
<h3>Classifier policy (closed allow-list)</h3>
<p>
  <code>server/lib/runtime/phase-loop-error-classifier.ts</code> classifies an
  uncaught throw as <strong>route</strong> (and therefore eligible for the
  canonical withhold envelope) only if one of the following matches:
</p>
<ul>
  <li>An explicit <code>routeFailureClass</code> tag is attached to the error.</li>
  <li>The error&rsquo;s constructor name is in <code>ROUTE_CLASS_NAMES</code>:
    <code>DecisionRecoveryValidationError</code>,
    <code>PhaseHandoffPackError</code>, <code>ForbiddenStateError</code>,
    <code>PipelineInvariantViolationError</code>,
    <code>ProtocolLeakageError</code>, <code>SuiteImmutabilityError</code>.</li>
  <li>The error message matches one of <code>ROUTE_MESSAGE_PATTERNS</code>
    (e.g. <code>synthesis returned undefined for candidate</code>,
    pipeline-invariant phrasing, etc.).</li>
</ul>
<p>
  Everything else &mdash; including unrecognised throws, vanilla
  <code>Error</code> with no markers, DB errors, network errors,
  <code>OOM</code>, etc. &mdash; defaults to <strong>infra</strong>
  with <code>matchedMarker = "default_no_route_marker_matched"</code>.
  An explicit <code>infraFailureClass</code> tag dominates and forces
  infra regardless of class name or message.
</p>
<h3>Helper behaviour (handlePhaseLoopFailure)</h3>
<p>
  <code>server/lib/runtime/phase-loop-safety-net.ts</code> is the single
  entry point for both call sites (<code>routes.ts</code> IIFE catch
  and <code>phase-controller.ts</code>). For each throw it: classifies,
  emits one admin-only structured breadcrumb, and then:
</p>
<ul>
  <li><strong>Route</strong> &rarr; calls <code>writeCanonicalTerminalStatus({ reason: "hard_withhold" })</code>
    (which writes session status &lsquo;hardlocked&rsquo;), records an audit
    log entry, returns <code>action="route_withhold"</code>.</li>
  <li><strong>Infra</strong> &rarr; persists
    <code>session.adaptiveIntelligence.infraFailure</code> with
    <code>infraFailureClass</code>, errorClassName, message, source,
    and a stack preview; records an audit log entry; returns
    <code>action="failed_status"</code>. The caller then runs the
    existing <code>failSession</code> path so <code>finalStatus="failed"</code>
    is written exactly as before, with the attribution preserved
    for admin diagnostics.</li>
  <li><strong>Canonical-write failure on the route branch</strong> &rarr;
    promoted to infra with <code>matchedMarker = "canonical_write_failure:&hellip;"</code>
    and <code>errorMessage = "canonical_withhold_write_failed:&hellip;"</code>
    so the failure attribution carries the canon-write blocker, not
    the original route exception.</li>
</ul>
<h3>Narrow crash fix (decision-recovery)</h3>
<p>
  <code>capSentence</code> and <code>capitalize</code> in
  <code>server/lib/runtime/decision-recovery.ts</code> previously crashed on
  whitespace-only input: <code>s.trim()</code> returned <code>""</code> and
  the next line read <code>out[0].toUpperCase()</code> on an empty string.
  Both functions now guard the post-trim empty case and return <code>""</code>.
  This is the proximate root cause of the prompt #6 / #9 phase-handler
  crashes that previously bypassed the publication gate.
</p>

<h2>Deliverable 4 &mdash; Validation results</h2>
<table>
  <thead>
    <tr><th>Step</th><th>Result</th></tr>
  </thead>
  <tbody>${validationRows}</tbody>
</table>

<h2>Hard rules preserved</h2>
<ul>
  ${HARD_RULES_PRESERVED.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
</ul>

<h2>Code-review history</h2>
${reviewBlocks}

<h2>Follow-ups &amp; limitations</h2>
<ul>
  ${FOLLOW_UPS.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
</ul>

<div class="footer">
  Source artifacts: <code>scripts/qa/run-final-live-production-validation.ts</code> &nbsp;&middot;&nbsp;
  <code>server/lib/runtime/phase-loop-error-classifier.ts</code> &nbsp;&middot;&nbsp;
  <code>server/lib/runtime/phase-loop-safety-net.ts</code> &nbsp;&middot;&nbsp;
  <code>server/lib/runtime/decision-recovery.ts</code> &nbsp;&middot;&nbsp;
  Generator: <code>scripts/qa/build-task1226-report-pdf.ts</code>
</div>

</body>
</html>`;
}

async function main(): Promise<void> {
  const outPath = path.resolve("reports/TASK_1226_REPORT.pdf");
  const html = buildHtml();

  const tmpHtml = path.resolve("reports/TASK_1226_REPORT.html");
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
