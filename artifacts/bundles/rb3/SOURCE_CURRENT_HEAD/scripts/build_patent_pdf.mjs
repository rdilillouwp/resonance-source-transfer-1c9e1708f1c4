#!/usr/bin/env node
import { chromium } from 'playwright';
import { readFile, mkdir, rm } from 'fs/promises';
import { existsSync } from 'fs';
import { spawnSync } from 'child_process';
import path from 'path';

const ROOT = process.cwd();
const PATENT = path.join(ROOT, 'patent');
const OUT_DIR = path.join(ROOT, 'exports');
const TMP = path.join(ROOT, '.tmp_pdf_build');

const ORDER = [
  { kind: 'cover' },
  { kind: 'doc', path: 'README.md',                              title: '1. README' },
  { kind: 'doc', path: 'INTAKE.md',                              title: '2. Intake' },
  { kind: 'doc', path: 'SELF_AUDIT.md',                          title: '3. Self Audit' },
  { kind: 'doc', path: 'specification/abstract.md',              title: '4. Abstract' },
  { kind: 'doc', path: 'specification/specification.txt',        title: '5. Specification (canonical filing source)' },
  { kind: 'doc', path: 'specification/claims-trimmed.md',        title: '6. Claims (trimmed, as filed)' },
  { kind: 'doc', path: 'specification/claims-full-50.md',        title: '7. Claims (full 50, alternate)' },
  { kind: 'doc', path: 'drawings/drawings-index.md',             title: '8. Drawings Index' },
  { kind: 'figs',                                                 title: '9. Drawings — Figures 1 through 10' },
  { kind: 'doc', path: 'forms/ADS_AIA14.md',                     title: '10. Form ADS (AIA/14)' },
  { kind: 'doc', path: 'forms/ADS_AIA14_companion.md',           title: '10a. ADS Companion Notes' },
  { kind: 'doc', path: 'forms/OATH_AIA01.md',                    title: '11. Form Oath/Declaration (AIA/01)' },
  { kind: 'doc', path: 'forms/OATH_AIA01_companion.md',          title: '11a. Oath Companion Notes' },
  { kind: 'doc', path: 'forms/MICRO_ENTITY_SB15A.md',            title: '12. Micro Entity Cert (SB/15A)' },
  { kind: 'doc', path: 'forms/MICRO_ENTITY_SB15A_companion.md',  title: '12a. Micro Entity Companion Notes' },
  { kind: 'doc', path: 'forms/IDS_SB08.md',                      title: '13. IDS (SB/08)' },
  { kind: 'doc', path: 'forms/IDS_SB08_companion.md',            title: '13a. IDS Companion Notes' },
  { kind: 'doc', path: 'prior_art/PRIOR_ART_REPORT.md',          title: '14. Prior Art Report' },
  { kind: 'doc', path: 'prior_art/cited_references.md',          title: '15. Cited References' },
  { kind: 'doc', path: 'prior_art/search_log.md',                title: '16. Search Log' },
  { kind: 'doc', path: 'filing/PATENT_CENTER_WALKTHROUGH.md',    title: '17. Patent Center Walkthrough' },
  { kind: 'doc', path: 'filing/FEE_CALCULATION.md',              title: '18. Fee Calculation' },
  { kind: 'doc', path: 'filing/COVER_CHECKLIST.md',              title: '19. Cover Checklist' },
  { kind: 'doc', path: 'COVER_CHECKLIST.md',                     title: '19a. Cover Checklist (root)' },
  { kind: 'doc', path: 'attorney_consult_email.md',              title: '20. Attorney Consult Email' },
  { kind: 'doc', path: 'drawings/_DRAWING_NOTES.md',             title: '21. Drawing Notes' },
];

const escHtml = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

function inline(s) {
  s = s.replace(/`([^`\n]+)`/g, (_, x) => `<code>${escHtml(x)}</code>`);
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  return s;
}

function mdToHtml(md) {
  const lines = md.split('\n');
  const out = [];
  let inCode = false, codeBuf = [], inList = null, para = [], tableRows = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(escHtml(para.join(' ')))}</p>`); para = []; } };
  const flushList = () => { if (inList) { out.push(`</${inList}>`); inList = null; } };
  const flushTable = () => {
    if (!tableRows.length) return;
    const hdr = tableRows[0];
    const sep = tableRows[1] && tableRows[1].every(c => /^\s*:?-+:?\s*$/.test(c));
    const body = sep ? tableRows.slice(2) : tableRows.slice(1);
    out.push('<table>');
    out.push('<thead><tr>' + hdr.map(c => `<th>${inline(escHtml(c.trim()))}</th>`).join('') + '</tr></thead>');
    out.push('<tbody>');
    for (const r of body) out.push('<tr>' + r.map(c => `<td>${inline(escHtml(c.trim()))}</td>`).join('') + '</tr>');
    out.push('</tbody></table>');
    tableRows = [];
  };

  for (const ln of lines) {
    if (/^```/.test(ln)) {
      flushPara(); flushList(); flushTable();
      if (inCode) { out.push(`<pre><code>${escHtml(codeBuf.join('\n'))}</code></pre>`); codeBuf = []; inCode = false; }
      else { inCode = true; }
      continue;
    }
    if (inCode) { codeBuf.push(ln); continue; }
    if (/^\s*\|.*\|\s*$/.test(ln)) {
      flushPara(); flushList();
      tableRows.push(ln.trim().replace(/^\|/, '').replace(/\|$/, '').split('|'));
      continue;
    } else if (tableRows.length) flushTable();
    if (!ln.trim()) { flushPara(); flushList(); continue; }
    const h = ln.match(/^(#{1,6})\s+(.*)$/);
    if (h) { flushPara(); flushList(); out.push(`<h${h[1].length}>${inline(escHtml(h[2]))}</h${h[1].length}>`); continue; }
    if (/^\s*[-*+]\s+/.test(ln)) {
      flushPara();
      if (inList !== 'ul') { flushList(); out.push('<ul>'); inList = 'ul'; }
      out.push(`<li>${inline(escHtml(ln.replace(/^\s*[-*+]\s+/, '')))}</li>`);
      continue;
    }
    if (/^\s*\d+\.\s+/.test(ln)) {
      flushPara();
      if (inList !== 'ol') { flushList(); out.push('<ol>'); inList = 'ol'; }
      out.push(`<li>${inline(escHtml(ln.replace(/^\s*\d+\.\s+/, '')))}</li>`);
      continue;
    }
    if (/^\s*>\s?/.test(ln)) { flushPara(); flushList(); out.push(`<blockquote>${inline(escHtml(ln.replace(/^\s*>\s?/, '')))}</blockquote>`); continue; }
    if (/^[-_*]{3,}\s*$/.test(ln)) { flushPara(); flushList(); out.push('<hr/>'); continue; }
    para.push(ln);
  }
  flushPara(); flushList(); flushTable();
  if (inCode) out.push(`<pre><code>${escHtml(codeBuf.join('\n'))}</code></pre>`);
  return out.join('\n');
}

const txtToHtml = txt => `<pre class="plain">${escHtml(txt)}</pre>`;

const CSS = `
  @page { size: Letter; margin: 0.9in 0.9in 0.9in 1in; }
  html, body { font-family: "Times New Roman", Times, serif; font-size: 11pt; line-height: 1.55; color: #000; }
  body { margin: 0; padding: 0; }
  h1 { font-size: 20pt; margin: 0 0 12pt; page-break-after: avoid; }
  h2 { font-size: 15pt; margin: 18pt 0 8pt; page-break-after: avoid; }
  h3 { font-size: 13pt; margin: 14pt 0 6pt; page-break-after: avoid; }
  h4, h5, h6 { font-size: 11pt; margin: 10pt 0 4pt; page-break-after: avoid; }
  p { margin: 0 0 8pt; orphans: 3; widows: 3; }
  ul, ol { margin: 0 0 8pt 22pt; padding: 0; }
  li { margin: 0 0 4pt; }
  code { font-family: "DejaVu Sans Mono", "Courier New", monospace; font-size: 9.5pt; background: #f4f4f4; padding: 1px 3px; border-radius: 2px; word-break: break-word; }
  pre { font-family: "DejaVu Sans Mono", "Courier New", monospace; font-size: 9pt; line-height: 1.4; background: #f7f7f7; border: 1px solid #ddd; padding: 8pt; white-space: pre-wrap; word-wrap: break-word; overflow-wrap: anywhere; page-break-inside: auto; }
  pre.plain { background: #fff; border: none; padding: 0; font-size: 10.5pt; line-height: 1.5; font-family: "Times New Roman", Times, serif; white-space: pre-wrap; }
  pre code { background: none; padding: 0; font-size: inherit; }
  table { border-collapse: collapse; width: 100%; margin: 0 0 10pt; font-size: 10pt; page-break-inside: auto; table-layout: fixed; }
  th, td { border: 1px solid #888; padding: 4pt 6pt; text-align: left; vertical-align: top; word-break: break-word; overflow-wrap: anywhere; }
  th { background: #eee; }
  blockquote { border-left: 3px solid #888; padding: 4pt 10pt; margin: 0 0 8pt; color: #333; }
  hr { border: none; border-top: 1px solid #888; margin: 14pt 0; }
  a { color: #000; text-decoration: underline; word-break: break-all; }
  .title-page { text-align: center; padding: 1.5in 0; }
  .title-page h1 { font-size: 28pt; margin-bottom: 24pt; }
  .title-page .sub { font-size: 14pt; margin: 6pt 0; }
  .title-page .meta { margin-top: 0.8in; font-size: 11pt; line-height: 1.7; }
  .toc h2 { margin-top: 0; }
  .toc ol { list-style: decimal; margin-left: 20pt; }
  .doc-header { border-bottom: 1px solid #888; padding-bottom: 4pt; margin-bottom: 14pt; font-size: 10pt; color: #333; text-transform: uppercase; letter-spacing: 0.05em; }
`;

const wrapHtml = body => `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${body}</body></html>`;

function coverHtml(toc) {
  const items = toc.map(t => `<li>${escHtml(t)}</li>`).join('');
  const date = new Date().toISOString().slice(0, 10);
  return `
    <section class="title-page">
      <h1>RESONANCE Protocol</h1>
      <div class="sub">Non-Provisional Utility Patent Application</div>
      <div class="sub">Combined Filing Package</div>
      <div class="meta">
        <div>Claiming priority under 35 U.S.C. § 119(e) to</div>
        <div><strong>U.S. Provisional Application No. 63/804,085</strong></div>
        <div>filed May 12, 2025</div>
        <div style="margin-top:0.5in">Pro Se &mdash; Micro Entity</div>
        <div>Compiled ${date}</div>
      </div>
    </section>
    <section style="page-break-before: always;" class="toc">
      <h2>Table of Contents</h2>
      <ol>${items}</ol>
    </section>
  `;
}

const docHtml = (title, body) => `<div class="doc-header">${escHtml(title)}</div>${body}`;

async function renderToPdf(browser, html, outPath) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.pdf({
    path: outPath,
    format: 'Letter',
    printBackground: true,
    margin: { top: '0.9in', bottom: '0.9in', left: '1in', right: '0.9in' },
    preferCSSPageSize: true,
  });
  await ctx.close();
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  await rm(TMP, { recursive: true, force: true });
  await mkdir(TMP, { recursive: true });

  // Build TOC labels first.
  const tocLabels = [];
  for (const item of ORDER) {
    if (item.kind === 'cover') continue;
    if (item.kind === 'figs') { tocLabels.push(item.title); continue; }
    const full = path.join(PATENT, item.path);
    if (!existsSync(full)) { console.warn('skip missing', item.path); continue; }
    tocLabels.push(item.title);
  }

  const browser = await chromium.launch({
    executablePath: '/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium',
    args: ['--no-sandbox'],
  });

  const pdfList = [];
  let idx = 0;
  for (const item of ORDER) {
    idx++;
    const num = String(idx).padStart(3, '0');
    if (item.kind === 'cover') {
      const out = path.join(TMP, `${num}_cover.pdf`);
      console.log('render cover');
      await renderToPdf(browser, wrapHtml(coverHtml(tocLabels)), out);
      pdfList.push(out);
      continue;
    }
    if (item.kind === 'figs') {
      for (let n = 1; n <= 10; n++) {
        const f = path.join(PATENT, 'drawings', `fig_${String(n).padStart(2, '0')}.pdf`);
        if (existsSync(f)) pdfList.push(f);
      }
      continue;
    }
    const full = path.join(PATENT, item.path);
    if (!existsSync(full)) continue;
    const raw = await readFile(full, 'utf8');
    const body = item.path.endsWith('.txt') ? txtToHtml(raw) : mdToHtml(raw);
    const html = wrapHtml(docHtml(item.title, body));
    const out = path.join(TMP, `${num}_${item.path.replace(/[\/]/g, '_').replace(/\.[^.]+$/, '')}.pdf`);
    console.log('render', item.path);
    await renderToPdf(browser, html, out);
    pdfList.push(out);
  }

  await browser.close();

  const finalPdf = path.join(OUT_DIR, 'RESONANCE_patent_package_combined.pdf');
  console.log('merging', pdfList.length, 'pdfs ->', finalPdf);
  const r = spawnSync('pdfunite', [...pdfList, finalPdf], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('pdfunite failed');
  console.log('done:', finalPdf);
}

main().catch(e => { console.error(e); process.exit(1); });
