#!/usr/bin/env node
import { chromium } from 'playwright';
import { readFileSync } from 'fs';
import path from 'path';

const CHROMIUM = '/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium';
const ROOT = process.cwd();

const MAP = {
  FIG_09: 'patent/diagrams/formal/FIG_09_Adaptive_Routing_and_Phase_Classification.svg',
  FIG_10: 'patent/diagrams/formal/FIG_10_Multi-Perspective_Analysis_Engine.svg',
  FIG_11: 'patent/diagrams/formal/FIG_11_Deterministic_Cognitive_Pipeline.svg',
  FIG_13: 'patent/diagrams/formal/FIG_13_ADES_Artifact_Delivery.svg',
  FIG_15: 'patent/diagrams/formal/FIG_15_Falsifiability_and_Attachment_Pipeline.svg',
  FIG_18: 'patent/diagrams/formal/FIG_18_Non-Disclosure_Layer_Semantic_Verifier.svg',
};

const HTML_WRAP = (svg) => `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>html,body{margin:0;padding:0;background:white;}
svg{display:block;margin:0 auto;max-width:100%;height:auto;}
@page{size:Letter;margin:0.5in;}</style></head><body>${svg}</body></html>`;

async function main() {
  const browser = await chromium.launch({ executablePath: CHROMIUM, args: ['--no-sandbox'] });
  for (const [name, svgPath] of Object.entries(MAP)) {
    const svg = readFileSync(path.join(ROOT, svgPath), 'utf8');
    const page = await browser.newPage();
    await page.setContent(HTML_WRAP(svg), { waitUntil: 'load' });
    const out = path.join(ROOT, 'patent/drawings/formal_pdf', `${name}.pdf`);
    await page.pdf({ path: out, format: 'Letter', printBackground: false,
      margin: { top: '0.5in', bottom: '0.5in', left: '0.5in', right: '0.5in' } });
    await page.close();
    console.log(`  ✓ ${name}.pdf rendered`);
  }
  await browser.close();
}
main().catch(e => { console.error(e); process.exit(1); });
