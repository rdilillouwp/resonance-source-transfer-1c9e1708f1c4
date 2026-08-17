import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";

const BASE = process.env.BASE_URL ?? "http://localhost:5000";
const INVITE = process.env.QA_INVITE_CODE!;
const SESSION_ID = Number(process.env.QA_SESSION_ID!);
const OUT = process.env.QA_OUT!;

if (!INVITE || !SESSION_ID || !OUT) {
  console.error("set QA_INVITE_CODE, QA_SESSION_ID, QA_OUT");
  process.exit(2);
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ baseURL: BASE });
  const page = await ctx.newPage();
  await page.goto("/", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForTimeout(500);
  const navExec = page.locator('[data-testid="nav-execution"]').first();
  await navExec.waitFor({ state: "visible", timeout: 8000 });
  await navExec.click();
  const gate = page.locator('[data-testid="modal-invite-gate"]');
  await gate.waitFor({ state: "visible", timeout: 8000 });
  await page.fill('[data-testid="input-invite-code"]', INVITE);
  const termsBox = page.locator('[data-testid="checkbox-terms-consent"]');
  if (await termsBox.count()) {
    const checked = await termsBox.isChecked().catch(() => false);
    if (!checked) await termsBox.check({ timeout: 2000 }).catch(() => undefined);
  }
  await page.click('[data-testid="button-unlock-access"]');
  await page.waitForTimeout(2500);
  const resp = await page.request.get(`${BASE}/api/public/session/${SESSION_ID}/view?forcePublic=true`);
  const status = resp.status();
  let body: unknown = null;
  try { body = await resp.json(); } catch { body = await resp.text(); }
  await writeFile(OUT, JSON.stringify({ httpStatus: status, body }, null, 2));
  console.log(`status=${status} written=${OUT}`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
