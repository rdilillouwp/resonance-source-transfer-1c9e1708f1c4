import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Source directory for the artefacts is overridable via PERSONA_SRC_DIR
// so the same builder can produce a combined bundle for follow-up reruns
// (e.g. exports/persona-stress-test-2026-04-28-rerun) without clobbering
// the original task's PDF. The PDF basename is overridable via
// PERSONA_PDF_NAME for the same reason.
const SRC_DIR = path.resolve(
  process.env.PERSONA_SRC_DIR
    ? process.env.PERSONA_SRC_DIR
    : path.join(__dirname, "../../exports/persona-stress-test-2026-04-28"),
);
const PDF_NAME = process.env.PERSONA_PDF_NAME ?? "Task-1164-Persona-Stress-Test.pdf";
const OUT_HTML = path.join(SRC_DIR, "_combined.html");
const OUT_PDF = path.join(SRC_DIR, PDF_NAME);

function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderInline(s) {
  let out = esc(s);
  out = out.replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`);
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  return out;
}

function renderMarkdown(md) {
  const lines = md.split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (/^```/.test(line)) {
      const lang = line.slice(3).trim();
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      out.push(`<pre class="code"${lang ? ` data-lang="${esc(lang)}"` : ""}><code>${esc(buf.join("\n"))}</code></pre>`);
      continue;
    }

    // Heading
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const lvl = h[1].length;
      out.push(`<h${lvl}>${renderInline(h[2])}</h${lvl}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^---+\s*$/.test(line)) {
      out.push("<hr/>");
      i++;
      continue;
    }

    // Table (must have header + separator)
    if (/^\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\|[\s|:-]+\|\s*$/.test(lines[i + 1])) {
      const header = line.slice(1, -1).split("|").map((c) => c.trim());
      i += 2;
      const rows = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) {
        rows.push(lines[i].slice(1, -1).split("|").map((c) => c.trim()));
        i++;
      }
      let html = "<table><thead><tr>";
      for (const h of header) html += `<th>${renderInline(h)}</th>`;
      html += "</tr></thead><tbody>";
      for (const r of rows) {
        html += "<tr>";
        for (const c of r) html += `<td>${renderInline(c)}</td>`;
        html += "</tr>";
      }
      html += "</tbody></table>";
      out.push(html);
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      out.push(`<blockquote>${renderMarkdown(buf.join("\n"))}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^[-*]\s+/, ""));
        i++;
      }
      out.push("<ul>" + items.map((it) => `<li>${renderInline(it)}</li>`).join("") + "</ul>");
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\d+\.\s+/, ""));
        i++;
      }
      out.push("<ol>" + items.map((it) => `<li>${renderInline(it)}</li>`).join("") + "</ol>");
      continue;
    }

    // Blank line
    if (/^\s*$/.test(line)) {
      i++;
      continue;
    }

    // Paragraph (collect until blank)
    const buf = [line];
    i++;
    while (
      i < lines.length &&
      !/^\s*$/.test(lines[i]) &&
      !/^#{1,6}\s/.test(lines[i]) &&
      !/^```/.test(lines[i]) &&
      !/^---+\s*$/.test(lines[i]) &&
      !/^[-*]\s+/.test(lines[i]) &&
      !/^\d+\.\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^\|.*\|\s*$/.test(lines[i])
    ) {
      buf.push(lines[i]);
      i++;
    }
    out.push(`<p>${renderInline(buf.join(" "))}</p>`);
  }
  return out.join("\n");
}

function jsonAsCodeBlock(title, jsonPath) {
  const raw = fs.readFileSync(jsonPath, "utf8");
  let formatted = raw;
  try {
    formatted = JSON.stringify(JSON.parse(raw), null, 2);
  } catch {}
  return `\n\n## ${title}\n\nSource file: \`${path.basename(jsonPath)}\`\n\n\`\`\`json\n${formatted}\n\`\`\`\n`;
}

const reportMd = fs.readFileSync(path.join(SRC_DIR, "REPORT.md"), "utf8");

// Try to inline BUG_REPORT.md if present (Task #1164-R adds this artefact;
// the original Task #1164 may not have one).
const bugReportPath = path.join(SRC_DIR, "BUG_REPORT.md");
const bugReportMd = fs.existsSync(bugReportPath) ? fs.readFileSync(bugReportPath, "utf8") : null;

// Per the original Task #1164 contract, `failureMode` (the A/B/C/D
// internal failure taxonomy) must never appear in any user-facing
// deliverable — including this PDF. `_state.json` is the only file
// allowed to contain it. To honor the contract for the combined PDF
// bundle we deliberately exclude `_state.json` from Part 2 below; the
// raw file is still available alongside the PDF in the output
// directory for anyone who needs to inspect attempt-level history.

const combinedMd = [
  "# Task #1164 — Persona Stress-Test Combined Bundle",
  "",
  "This single document combines the user-facing artifacts produced by the persona stress-test run:",
  "",
  "1. `REPORT.md` — full narrative report",
  bugReportMd ? "2. `BUG_REPORT.md` — bug-report appendix" : null,
  `${bugReportMd ? "3" : "2"}. \`rerun.json\` — final selected attempt per prompt (machine-readable)`,
  `${bugReportMd ? "4" : "3"}. \`consistency.json\` — primary vs consistency-check side-by-side (prompts 6 & 9)`,
  `${bugReportMd ? "5" : "4"}. \`responses.json\` — full rendered + raw bodies for each prompt`,
  "",
  "Per the Task #1164 contract, `_state.json` (which carries the internal A/B/C/D failure-mode taxonomy) is intentionally not bundled into this PDF. The raw `_state.json` file is available alongside this PDF in the output directory for anyone who needs to inspect attempt-level history.",
  "",
  "---",
  "",
  "# Part 1 — REPORT.md",
  "",
  reportMd,
  bugReportMd ? "\n\n---\n\n# Part 2 — BUG_REPORT.md\n\n" + bugReportMd : "",
  "",
  "---",
  "",
  `# Part ${bugReportMd ? "3" : "2"} — Machine-Readable Artifacts`,
  jsonAsCodeBlock("rerun.json", path.join(SRC_DIR, "rerun.json")),
  jsonAsCodeBlock("consistency.json", path.join(SRC_DIR, "consistency.json")),
  jsonAsCodeBlock("responses.json", path.join(SRC_DIR, "responses.json")),
].filter((line) => line !== null).join("\n");

const body = renderMarkdown(combinedMd);

const html = `<!doctype html>
<html><head><meta charset="utf-8"/>
<title>Task #1164 — Persona Stress-Test Combined Bundle</title>
<style>
  @page { size: Letter; margin: 0.75in 0.7in; }
  html, body { font-family: -apple-system, "Helvetica Neue", Arial, sans-serif; color: #1a1a1a; font-size: 10.5pt; line-height: 1.45; }
  body { padding: 0; margin: 0; }
  h1 { font-size: 22pt; border-bottom: 2px solid #222; padding-bottom: 4px; margin-top: 28px; page-break-after: avoid; }
  h2 { font-size: 15pt; margin-top: 22px; border-bottom: 1px solid #999; padding-bottom: 2px; page-break-after: avoid; }
  h3 { font-size: 12.5pt; margin-top: 16px; page-break-after: avoid; }
  h4 { font-size: 11pt; margin-top: 12px; page-break-after: avoid; }
  p { margin: 6px 0; }
  ul, ol { margin: 6px 0; padding-left: 24px; }
  li { margin: 2px 0; }
  hr { border: none; border-top: 1px dashed #999; margin: 18px 0; }
  blockquote { border-left: 3px solid #ccc; padding: 4px 12px; color: #444; margin: 8px 0; background: #fafafa; }
  code { font-family: "SF Mono", Menlo, Consolas, monospace; font-size: 9pt; background: #f3f3f3; padding: 1px 4px; border-radius: 3px; }
  pre.code { background: #f6f8fa; border: 1px solid #d0d7de; border-radius: 5px; padding: 10px 12px; overflow: auto; font-size: 8.5pt; line-height: 1.35; page-break-inside: auto; white-space: pre-wrap; word-wrap: break-word; }
  pre.code code { background: transparent; padding: 0; font-size: 8.5pt; }
  table { border-collapse: collapse; margin: 10px 0; font-size: 9pt; width: 100%; page-break-inside: avoid; }
  th, td { border: 1px solid #bbb; padding: 4px 7px; text-align: left; vertical-align: top; }
  th { background: #eef1f4; }
  a { color: #0a58ca; text-decoration: none; }
  strong { color: #111; }
</style>
</head><body>
${body}
</body></html>`;

fs.writeFileSync(OUT_HTML, html);
console.log(`Wrote ${OUT_HTML} (${html.length} chars)`);

const chromium = "/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium";
execFileSync(chromium, [
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  "--no-pdf-header-footer",
  `--print-to-pdf=${OUT_PDF}`,
  `file://${OUT_HTML}`,
], { stdio: "inherit" });

console.log(`Wrote ${OUT_PDF} (${fs.statSync(OUT_PDF).size} bytes)`);
