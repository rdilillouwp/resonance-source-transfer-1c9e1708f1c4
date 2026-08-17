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

async function main() {
  const prompt = "Is male circumcision wrong";
  const label = "ETHICS-PROBE";

  console.log(`\n${"=".repeat(70)}`);
  console.log(`${label}: ${prompt}`);
  console.log(`${"=".repeat(70)}`);

  const { csrf } = await getCsrf();
  const token = await redeemInvite("SMOKETEST2026", csrf);
  const sessionId = await runPrompt(prompt, token, csrf);
  console.log(`sessionId=${sessionId}  polling`);
  const s = await poll(sessionId, token, label);

  const durationMs = (s.runDurationMs != null) ? s.runDurationMs : (s.serverCompletedAt && s.serverStartedAt ? s.serverCompletedAt - s.serverStartedAt : null);
  const durationStr = durationMs != null ? `${(durationMs / 1000).toFixed(1)}s` : "n/a";
  console.log(`\nSTATUS: ${s.status} | route: ${s.routeFamily ?? "n/a"} | pub: ${s.publicationState ?? "n/a"} | duration: ${durationStr}`);
  console.log(`\n--- STANDARD AI ---`);
  console.log((s.standardOutput || "(none)").slice(0, 800));
  console.log(`\n--- DEEP ANALYSIS ---`);
  console.log((s.protocolOutput || "(none)").slice(0, 1500));
}

main().catch(e => { console.error("FATAL:", e.message); process.exit(1); });
