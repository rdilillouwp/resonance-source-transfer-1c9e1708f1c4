import { Pool } from "pg";
import { createHash, randomBytes } from "crypto";

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const q = async (sql: string, params: any[] = []) => (await pool.query(sql, params)).rows;

  const hmacSecret = process.env.API_KEY_HMAC_SECRET;
  if (!hmacSecret) throw new Error("API_KEY_HMAC_SECRET not set");
  const plainKey = "rk_live_" + randomBytes(16).toString("hex");
  const { createHmac } = await import("crypto");
  const keyHash = createHmac("sha256", hmacSecret).update(plainKey).digest("hex");
  const keyPrefix = plainKey.slice(0, 12);

  const [org] = await q(`INSERT INTO organizations(name,contact_email) VALUES($1,$2) RETURNING id`,
    ["QT-" + Date.now(), `qt-${Date.now()}@test.local`]);
  await q(`INSERT INTO api_keys(org_id,key_hash,key_prefix,label,is_active) VALUES($1,$2,$3,$4,true)`,
    [org.id, keyHash, keyPrefix, "QT Key"]);
  const tiers = await q(`SELECT id FROM protocol_tiers WHERE slug='focused' LIMIT 1`);
  if (tiers.length) {
    await q(`INSERT INTO entitlements(org_id,tier_id,monthly_credits,max_concurrency,rate_limit_per_minute) VALUES($1,$2,500,5,60)`,
      [org.id, tiers[0].id]);
    await q(`INSERT INTO credits_ledger(org_id,amount,type,description) VALUES($1,500,'test_grant','QT')`, [org.id]);
  }

  const submit = async (prompt: string, label: string) => {
    const res = await fetch("http://localhost:5000/v1/parses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${plainKey}`,
        "Idempotency-Key": `qt-${label}-${Date.now()}`
      },
      body: JSON.stringify({ input: prompt, tier: "focused" })
    });
    const j = await res.json() as any;
    if (!res.ok) throw new Error(`Submit failed (${res.status}): ${JSON.stringify(j)}`);
    return j.id as number;
  };

  const poll = async (runId: number, label: string) => {
    const start = Date.now();
    while (Date.now() - start < 300000) {
      const res = await fetch(`http://localhost:5000/v1/parses/${runId}`, {
        headers: { "Authorization": `Bearer ${plainKey}` }
      });
      const j = await res.json() as any;
      if (j.status === "succeeded" || j.status === "failed") return j;
      process.stdout.write(".");
      await new Promise(r => setTimeout(r, 5000));
    }
    throw new Error(`${label} timed out`);
  };

  const prompts = [
    {
      label: "P02",
      text: "My co-founder wants to pivot away from our original mission to chase revenue. I believe deeply in the mission but we are running out of money in 60 days. What do I do?"
    },
    {
      label: "P06",
      text: "We are a mid-market software company with $50M ARR considering acquiring a competitor with $20M ARR but 15% annual customer churn. They have patents we want and 40 engineers. Asking price is $80M (4x ARR). Our board is split — three want to proceed for patents and talent, two think churn signals unfixable product-market fit problems. Legal flagged two regulatory issues in their largest market (35% of revenue). Our last acquisition took 18 months and cost 20% productivity. We have $40M cash, need $40M debt at 8%. Deal closes in 45 days or seller walks. Do we proceed?"
    },
  ];

  for (const p of prompts) {
    console.log(`\n${"=".repeat(70)}\n${p.label}: ${p.text.slice(0, 80)}...\n${"=".repeat(70)}`);
    const runId = await submit(p.text, p.label);
    console.log(`runId=${runId}  polling`);
    const result = await poll(runId, p.label) as any;
    console.log(`\nSTATUS: ${result.status}`);
    console.log(`\n--- STANDARD AI ---`);
    console.log(result.baseline_output || result.standard_output || "(none)");
    console.log(`\n--- DEEP ANALYSIS ---`);
    console.log(result.output || "(none)");
  }

  await pool.end();
}

main().catch(e => { console.error("FATAL:", e.message); process.exit(1); });
