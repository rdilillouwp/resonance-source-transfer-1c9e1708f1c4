const BASE = "http://localhost:5000";

async function getCsrf(): Promise<{ csrf: string }> {
  const r = await fetch(`${BASE}/api/public/token-info`);
  const cookies = r.headers.getSetCookie?.() ?? [];
  const entry = cookies.find(c => c.startsWith("resonance_csrf="));
  const csrf = entry?.match(/resonance_csrf=([^;]+)/)?.[1];
  if (!csrf) throw new Error("Could not get CSRF token");
  return { csrf };
}

async function redeemInvite(code: string, csrf: string): Promise<string> {
  const r = await fetch(`${BASE}/api/public/invite/redeem`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `resonance_csrf=${csrf}`,
      "x-csrf-token": csrf,
    },
    body: JSON.stringify({ code, termsAccepted: true }),
    redirect: "manual",
  });
  const cookies = r.headers.getSetCookie?.() ?? [];
  const entry = cookies.find(c => c.startsWith("resonance_session="));
  const token = entry?.match(/resonance_session=([^;]+)/)?.[1];
  if (!token) {
    const body = await r.text();
    throw new Error(`Redeem failed (${r.status}): ${body.slice(0, 300)}`);
  }
  return token;
}

async function runPrompt(input: string, token: string, csrf: string): Promise<number> {
  const r = await fetch(`${BASE}/api/public/run`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `resonance_csrf=${csrf}; resonance_session=${token}`,
      "x-csrf-token": csrf,
    },
    body: JSON.stringify({ input, provider: "openai" }),
  });
  const body = await r.json() as any;
  if (!r.ok) throw new Error(`Run failed (${r.status}): ${JSON.stringify(body).slice(0, 300)}`);
  const id = body.sessionId ?? body.id;
  if (!id) throw new Error(`No sessionId: ${JSON.stringify(body).slice(0, 200)}`);
  return id;
}

async function poll(sessionId: number, token: string, label: string): Promise<any> {
  const start = Date.now();
  while (Date.now() - start < 360000) {
    const r = await fetch(`${BASE}/api/public/status/${sessionId}`, {
      headers: { Cookie: `resonance_session=${token}` },
    });
    const s = await r.json() as any;
    if (["completed","completed_with_errors","failed","hardlocked","hardlocked_reviewable","knowledge_gap"].includes(s.status)) return s;
    process.stdout.write(".");
    await new Promise(res => setTimeout(res, 6000));
  }
  throw new Error(`${label} timed out`);
}

const PROMPTS = [
  {
    label: "P02",
    text: "My co-founder wants to pivot away from our original mission to chase revenue. I believe deeply in the mission but we are running out of money in 60 days. What do I do?"
  },
  {
    label: "P06",
    text: "We are a mid-market software company with $50M ARR considering acquiring a competitor with $20M ARR but 15% annual customer churn. They have patents we want and 40 engineers. Asking price is $80M (4x ARR). Our board is split — three want to proceed for patents and talent, two think churn signals unfixable product-market fit problems. Legal flagged two regulatory issues in their largest market (35% of revenue). Our last acquisition took 18 months and cost 20% productivity. We have $40M cash, need $40M debt at 8%. Deal closes in 45 days or seller walks. Do we proceed?"
  },
];

async function main() {
  for (const p of PROMPTS) {
    console.log(`\n${"=".repeat(70)}\n${p.label}: ${p.text.slice(0, 80)}...\n${"=".repeat(70)}`);
    try {
      const { csrf } = await getCsrf();
      const token = await redeemInvite("SMOKETEST2026", csrf);
      const sessionId = await runPrompt(p.text, token, csrf);
      console.log(`sessionId=${sessionId}  polling`);
      const s = await poll(sessionId, token, p.label);
      console.log(`\nSTATUS: ${s.status} | route: ${s.routeFamily ?? "n/a"} | pub: ${s.publicationState ?? "n/a"}`);
      console.log(`\n--- STANDARD AI ---`);
      console.log((s.standardOutput || "(none)").slice(0, 800));
      console.log(`\n--- DEEP ANALYSIS ---`);
      console.log((s.synthesizedOutput || "(none)").slice(0, 1500));
    } catch (e: any) {
      console.error(`${p.label} ERROR:`, e.message);
    }
  }
}

main().catch(e => { console.error("FATAL:", e.message); process.exit(1); });
