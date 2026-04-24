/**
 * Final Live Experience QA — single-document bundler.
 *
 * Combines every artifact produced by Task #1044 into a single, self-contained
 * HTML file the user can download in one click:
 *
 *   - The 8-section narrative report (markdown -> rendered HTML)
 *   - All 14 walkthrough screenshots (embedded as base64, no external refs)
 *   - All 12 per-prompt capture envelopes + /view payloads (collapsed JSON)
 *   - The invite metadata (_invite.json)
 *
 * Output: .local/qa/final-live/FINAL_LIVE_EXPERIENCE_QA_BUNDLE.html
 */
import fs from "node:fs";
import path from "node:path";
import { PROMPT_SUITE } from "./_lib";

const ROOT = ".local/qa/final-live";
const REPORT = path.join(ROOT, "FINAL_LIVE_EXPERIENCE_QA_REPORT.md");
const CAPTURES = path.join(ROOT, "captures");
const SCREENSHOTS = path.join(ROOT, "screenshots");
const OUT = path.join(ROOT, "FINAL_LIVE_EXPERIENCE_QA_BUNDLE.html");

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Minimal but sturdy markdown -> HTML for the report's actual feature set. */
function renderMarkdown(md: string): string {
  const lines = md.split("\n");
  const out: string[] = [];
  let inFence = false;
  let fenceLang = "";
  let fenceBuf: string[] = [];
  let inList = false;
  let inOrderedList = false;
  let listBuf: string[] = [];
  let inTable = false;
  let tableHeader: string[] = [];
  let tableRows: string[][] = [];
  let tableSepSeen = false;
  let paraBuf: string[] = [];

  const flushPara = (): void => {
    if (paraBuf.length === 0) return;
    out.push(`<p>${renderInline(paraBuf.join(" "))}</p>`);
    paraBuf = [];
  };
  const flushList = (): void => {
    if (!inList) return;
    const tag = inOrderedList ? "ol" : "ul";
    out.push(`<${tag}>`);
    for (const item of listBuf) out.push(`<li>${renderInline(item)}</li>`);
    out.push(`</${tag}>`);
    listBuf = [];
    inList = false;
    inOrderedList = false;
  };
  const flushTable = (): void => {
    if (!inTable) return;
    out.push('<table><thead><tr>');
    for (const h of tableHeader) out.push(`<th>${renderInline(h.trim())}</th>`);
    out.push("</tr></thead><tbody>");
    for (const row of tableRows) {
      out.push("<tr>");
      for (const c of row) out.push(`<td>${renderInline(c.trim())}</td>`);
      out.push("</tr>");
    }
    out.push("</tbody></table>");
    inTable = false;
    tableHeader = [];
    tableRows = [];
    tableSepSeen = false;
  };

  function renderInline(text: string): string {
    let s = escapeHtml(text);
    s = s.replace(/`([^`]+)`/g, (_m, c) => `<code>${c}</code>`);
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
    return s;
  }

  for (const raw of lines) {
    const line = raw.replace(/\r$/, "");

    if (inFence) {
      if (/^```/.test(line)) {
        out.push(
          `<pre class="code"${fenceLang ? ` data-lang="${escapeHtml(fenceLang)}"` : ""}><code>${escapeHtml(fenceBuf.join("\n"))}</code></pre>`,
        );
        inFence = false;
        fenceBuf = [];
        fenceLang = "";
      } else {
        fenceBuf.push(line);
      }
      continue;
    }
    const fenceMatch = /^```(\w*)\s*$/.exec(line);
    if (fenceMatch) {
      flushPara();
      flushList();
      flushTable();
      inFence = true;
      fenceLang = fenceMatch[1] ?? "";
      continue;
    }

    if (/^\s*\|(.+)\|\s*$/.test(line)) {
      const cells = line.trim().slice(1, -1).split("|");
      if (!inTable) {
        flushPara();
        flushList();
        inTable = true;
        tableHeader = cells;
        tableSepSeen = false;
      } else if (!tableSepSeen && cells.every((c) => /^\s*:?-+:?\s*$/.test(c))) {
        tableSepSeen = true;
      } else {
        tableRows.push(cells);
      }
      continue;
    }
    if (inTable) flushTable();

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushPara();
      flushList();
      const level = heading[1].length;
      const text = heading[2];
      const id = text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      out.push(`<h${level} id="${id}">${renderInline(text)}</h${level}>`);
      continue;
    }

    const ulMatch = /^\s*[-*+]\s+(.*)$/.exec(line);
    const olMatch = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (ulMatch || olMatch) {
      flushPara();
      const wantOrdered = !!olMatch;
      if (inList && wantOrdered !== inOrderedList) flushList();
      inList = true;
      inOrderedList = wantOrdered;
      listBuf.push((ulMatch ? ulMatch[1] : olMatch![1]) ?? "");
      continue;
    }

    if (line.trim() === "") {
      flushPara();
      flushList();
      continue;
    }
    if (/^---+\s*$/.test(line)) {
      flushPara();
      flushList();
      out.push("<hr/>");
      continue;
    }
    paraBuf.push(line);
  }
  flushPara();
  flushList();
  flushTable();
  if (inFence) {
    out.push(`<pre class="code"><code>${escapeHtml(fenceBuf.join("\n"))}</code></pre>`);
  }
  return out.join("\n");
}

function readJsonSafe(filePath: string): string {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return `// failed to read ${filePath}: ${message}`;
  }
}

function inlineImage(absPath: string): string {
  const ext = path.extname(absPath).toLowerCase();
  const mime =
    ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "application/octet-stream";
  const buf = fs.readFileSync(absPath);
  return `data:${mime};base64,${buf.toString("base64")}`;
}

function buildScreenshotGallery(): string {
  const files = fs
    .readdirSync(SCREENSHOTS)
    .filter((f) => /\.(png|jpe?g)$/i.test(f))
    .sort();
  const cards: string[] = [];
  for (const f of files) {
    const dataUri = inlineImage(path.join(SCREENSHOTS, f));
    cards.push(
      `<figure class="shot"><img alt="${escapeHtml(f)}" src="${dataUri}"/><figcaption>${escapeHtml(f)}</figcaption></figure>`,
    );
  }
  return `<section id="screenshots"><h2>Walkthrough Screenshots (${files.length})</h2><div class="gallery">${cards.join("")}</div></section>`;
}

function buildPromptAppendix(): string {
  const blocks: string[] = [];
  blocks.push('<section id="prompt-appendix"><h2>Per-Prompt Capture Appendix</h2>');
  for (const prompt of PROMPT_SUITE) {
    const capturePath = path.join(CAPTURES, `${prompt.id}.json`);
    const viewPath = path.join(CAPTURES, `${prompt.id}.view.json`);
    const captureJson = readJsonSafe(capturePath);
    const viewJson = readJsonSafe(viewPath);
    blocks.push(
      `<details class="prompt"><summary><strong>${escapeHtml(prompt.id)}</strong> &mdash; ${escapeHtml(prompt.label ?? "")}</summary>` +
        `<div class="prompt-body">` +
        `<h4>Prompt Text</h4><pre class="code"><code>${escapeHtml(prompt.text ?? "")}</code></pre>` +
        `<h4>Session Envelope (DB)</h4><pre class="code"><code>${escapeHtml(captureJson)}</code></pre>` +
        `<h4>Public /view Payload</h4><pre class="code"><code>${escapeHtml(viewJson)}</code></pre>` +
        `</div></details>`,
    );
  }
  blocks.push("</section>");
  return blocks.join("\n");
}

function buildInviteSection(): string {
  const inviteJson = readJsonSafe(path.join(CAPTURES, "_invite.json"));
  return `<section id="invite-meta"><h2>Invite Metadata</h2><pre class="code"><code>${escapeHtml(inviteJson)}</code></pre></section>`;
}

function buildToc(): string {
  return `<nav class="toc"><strong>Contents</strong><ol>
    <li><a href="#report">Narrative Report (8 sections)</a></li>
    <li><a href="#screenshots">Walkthrough Screenshots</a></li>
    <li><a href="#prompt-appendix">Per-Prompt Capture Appendix</a></li>
    <li><a href="#invite-meta">Invite Metadata</a></li>
  </ol></nav>`;
}

function main(): void {
  const reportMd = fs.readFileSync(REPORT, "utf8");
  const reportHtml = renderMarkdown(reportMd);
  const generatedAt = new Date().toISOString();
  const css = `
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 1100px; margin: 0 auto; padding: 24px; line-height: 1.55; color: #1a1a1a; background: #fafafa; }
    header.bundle { border-bottom: 2px solid #222; padding-bottom: 16px; margin-bottom: 24px; }
    header.bundle h1 { margin: 0 0 4px; font-size: 26px; }
    header.bundle .meta { color: #555; font-size: 13px; }
    nav.toc { background: #fff; border: 1px solid #ddd; padding: 12px 16px; border-radius: 6px; margin-bottom: 24px; }
    nav.toc ol { margin: 8px 0 0 20px; padding: 0; }
    h1, h2, h3, h4 { margin-top: 1.6em; }
    h2 { border-bottom: 1px solid #ddd; padding-bottom: 4px; }
    table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 13px; }
    th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f0f0f0; }
    pre.code { background: #1e1e1e; color: #e6e6e6; padding: 12px 14px; border-radius: 6px; overflow-x: auto; font-size: 12px; line-height: 1.4; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    p code, li code, td code { background: #eee; color: #b00; padding: 1px 4px; border-radius: 3px; }
    .gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px; margin-top: 12px; }
    .shot { margin: 0; background: #fff; border: 1px solid #ddd; border-radius: 6px; padding: 8px; }
    .shot img { width: 100%; height: auto; display: block; border-radius: 4px; }
    .shot figcaption { font-size: 12px; color: #444; margin-top: 6px; word-break: break-all; }
    details.prompt { background: #fff; border: 1px solid #ddd; border-radius: 6px; padding: 8px 12px; margin: 8px 0; }
    details.prompt[open] { background: #fcfcfc; }
    details.prompt summary { cursor: pointer; padding: 4px 0; }
    .prompt-body { padding-top: 8px; border-top: 1px dashed #ccc; margin-top: 8px; }
    a { color: #0a58ca; }
  `;

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/>
<title>RESONANCE Final Live Experience QA — Bundle</title>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<style>${css}</style>
</head><body>
<header class="bundle">
  <h1>RESONANCE Protocol — Final Live Experience QA Bundle</h1>
  <div class="meta">Task #1044 &middot; Generated ${escapeHtml(generatedAt)} &middot; Self-contained single-file deliverable (report + ${PROMPT_SUITE.length} prompt captures + screenshots + invite metadata)</div>
</header>
${buildToc()}
<section id="report">
${reportHtml}
</section>
${buildScreenshotGallery()}
${buildPromptAppendix()}
${buildInviteSection()}
</body></html>`;

  fs.writeFileSync(OUT, html, "utf8");
  const sizeKb = Math.round(fs.statSync(OUT).size / 1024);
  console.log(`[BUNDLE] wrote ${OUT} (${sizeKb} KB)`);
}

main();
