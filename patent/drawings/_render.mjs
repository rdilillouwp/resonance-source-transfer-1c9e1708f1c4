import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
const dir = 'patent/drawings';
const svgs = fs.readdirSync(dir).filter(f => f.endsWith('.svg')).sort();
const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
for (const svg of svgs) {
  const content = fs.readFileSync(path.join(dir, svg), 'utf8');
  const html = `<!doctype html><html><head><style>@page{size:Letter;margin:1in}html,body{margin:0;padding:0;background:white}svg{display:block;width:100%;height:auto;max-height:9in}</style></head><body>${content}</body></html>`;
  await page.setContent(html, { waitUntil: 'load' });
  const out = path.join(dir, svg.replace(/\.svg$/, '.pdf'));
  await page.pdf({ path: out, format: 'Letter', printBackground: false, preferCSSPageSize: true });
  console.log('wrote', out);
}
await browser.close();
