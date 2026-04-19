import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
const dir = 'patent/drawings';
const svgs = fs.readdirSync(dir).filter(f => f.endsWith('.svg')).sort();
const browser = await chromium.launch({
  executablePath: '/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium',
  args: ['--no-sandbox','--disable-dev-shm-usage'],
  headless: true,
});
const ctx = await browser.newContext();
const page = await ctx.newPage();
const total = svgs.length;
for (let i = 0; i < total; i++) {
  const svg = svgs[i];
  const sheetN = i + 1;
  const content = fs.readFileSync(path.join(dir, svg), 'utf8');
  const html = `<!doctype html><html><head><style>@page{size:Letter;margin:1in}html,body{margin:0;padding:0;background:white;font-family:Helvetica,Arial,sans-serif}.sheet{position:relative;width:100%;height:9in}.sheetnum{position:absolute;top:0;right:0;font-size:10pt;color:black}svg{display:block;width:100%;height:auto;max-height:8.5in}</style></head><body><div class="sheet"><div class="sheetnum">Sheet ${sheetN} of ${total}</div>${content}</div></body></html>`;
  await page.setContent(html, { waitUntil: 'load' });
  const out = path.join(dir, svg.replace(/\.svg$/, '.pdf'));
  await page.pdf({ path: out, format: 'Letter', printBackground: false, preferCSSPageSize: true });
  console.log('wrote', out);
}
await browser.close();
