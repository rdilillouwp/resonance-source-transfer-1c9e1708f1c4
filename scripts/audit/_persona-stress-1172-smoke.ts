/**
 * Task #1172 smoke verification — persona-stress harness viewer 404 fix.
 *
 * Submits a single short prompt through the same code path the persona
 * harness uses (fresh CookieJar → invite redeem → /api/public/run →
 * poll → captureResponse) and asserts that the viewer fetch in
 * captureResponse() returns either:
 *   - HTTP 200 with a non-empty rendered body (success), OR
 *   - HTTP 403 with a publicationState of "withheld" (reachable-but-
 *     -withheld; recorded distinctly from the auth-404 regression).
 *
 * Failure mode being guarded against: the pre-fix harness used a brand
 * new CookieJar to fetch /view?forcePublic=true, which always 404s
 * because forcePublic=true is admin-only and the fresh jar has no
 * ownership tie. See server/routes.ts ~15871-15909 and the AUTH-CONTEXT
 * CONTRACT comment block above captureResponse() in
 * scripts/audit/persona-stress-test-2026-04-28.ts.
 *
 * This file is intentionally NOT wired into CI — it is a one-off probe
 * to attach to the Task #1172 completion note and may be deleted once
 * the regression test is folded into the standing audit suite.
 */
if (!process.env.QA_BASE_URL && !process.env.LIVE_BASE_URL) {
  process.env.LIVE_BASE_URL = "http://127.0.0.1:5000";
}
import {
  CookieJar,
  QA_BASE_URL,
  apiRequest,
  loginAsAdmin,
  seedCsrf,
  TERMINAL_STATUSES,
} from "../qa/_lib.js";
import { pollOne } from "../qa/_session-poller.js";

async function mintInvite(): Promise<string> {
  const adminJar = await loginAsAdmin();
  const customCode = `T1172${Date.now().toString(36).toUpperCase().slice(-5)}`;
  const res = await apiRequest<{ code: string }>(adminJar, "POST", "/api/admin/invites", {
    label: "Task #1172 viewer-404 smoke",
    maxUses: 5,
    customCode,
    adaptiveCalibrationEnabled: true,
  });
  if ((res.status !== 200 && res.status !== 201) || !res.json?.code) {
    throw new Error(`mint failed: ${res.status} ${JSON.stringify(res.json).slice(0, 200)}`);
  }
  return res.json.code;
}

async function main() {
  const code = process.env.LIVE_INVITE_CODE ?? (await mintInvite());
  console.log(`[smoke-1172] target=${QA_BASE_URL} code=${code}`);

  // Same submission shape as persona harness.
  const jar = new CookieJar();
  await seedCsrf(jar);
  const redeem = await apiRequest(jar, "POST", "/api/public/invite/redeem", {
    code,
    termsAccepted: true,
  });
  if (redeem.status !== 200) {
    throw new Error(`redeem ${redeem.status}: ${JSON.stringify(redeem.json).slice(0, 200)}`);
  }
  console.log(`[smoke-1172] redeemed`);

  const run = await apiRequest<{ sessionId?: number }>(jar, "POST", "/api/public/run", {
    input: "Briefly: what is two plus two?",
    provider: "openai",
  });
  if (run.status !== 200 || !run.json?.sessionId) {
    throw new Error(`run ${run.status}: ${JSON.stringify(run.json).slice(0, 200)}`);
  }
  const sessionId = run.json.sessionId;
  console.log(`[smoke-1172] sessionId=${sessionId}`);

  const deadline = Date.now() + 300_000;
  let snap = await pollOne(sessionId);
  while (Date.now() < deadline) {
    const terminal = snap.status !== null && TERMINAL_STATUSES.has(snap.status);
    if (terminal) break;
    await new Promise((r) => setTimeout(r, 4000));
    snap = await pollOne(sessionId);
    console.log(`[smoke-1172] poll status=${snap.status} delivery=${snap.deliveryState}`);
  }
  console.log(`[smoke-1172] terminal status=${snap.status}`);

  // Force the session non-public via the owner-jar visibility endpoint.
  // Dev sessions auto-publish (is_public=true + publicationState=certified)
  // which lets the route's "publicly viewable bypass" admit any anonymous
  // jar with a 200 — masking the auth-context check that this smoke is
  // here to verify. Flipping isPublic=false makes the BEFORE-FIX probe
  // (fresh jar, no ownership) actually hit the 404 fall-through, while
  // the AFTER-FIX probe (owner jar) still gets 200 via ownsViaInviteCode
  // (server/routes.ts ~15871-15909). Production behaves this way by
  // default; the toggle is dev-parity, not a contract change.
  const visToggle = await apiRequest<Record<string, unknown>>(
    jar,
    "PATCH",
    `/api/public/sessions/${sessionId}/visibility`,
    { isPublic: false },
  );
  if (visToggle.status !== 200) {
    throw new Error(`visibility toggle ${visToggle.status}: ${JSON.stringify(visToggle.json).slice(0, 200)}`);
  }
  console.log(`[smoke-1172] visibility set isPublic=false (owner-toggled)`);

  // ── BEFORE-fix probe: fresh jar + forcePublic=true (the 404 path) ──
  // forcePublic=true is admin-only and silently dropped for non-admin
  // callers, so the fresh jar (no ownership cookie) falls through to the
  // "not owned and not public-viewable" 404 branch — reproducing the
  // exact bug the harness was hitting in production.
  const freshJar = new CookieJar();
  await seedCsrf(freshJar);
  const beforeFix = await apiRequest<Record<string, unknown>>(
    freshJar,
    "GET",
    `/api/public/session/${sessionId}/view?forcePublic=true`,
  );
  console.log(`[smoke-1172] BEFORE-FIX (fresh jar + forcePublic=true): HTTP ${beforeFix.status}`);

  // ── AFTER-fix probe: submission jar, no forcePublic (the new path) ──
  const afterFix = await apiRequest<Record<string, unknown>>(
    jar,
    "GET",
    `/api/public/session/${sessionId}/view`,
  );
  console.log(`[smoke-1172] AFTER-FIX (submission jar, no forcePublic): HTTP ${afterFix.status}`);

  let rendered = "";
  let pubState: string | undefined;
  if (afterFix.status === 200 && afterFix.json && typeof afterFix.json === "object") {
    const v = afterFix.json as Record<string, unknown>;
    rendered =
      (typeof v["standardOutput"] === "string" && v["standardOutput"]) ||
      (typeof v["protocolOutput"] === "string" && v["protocolOutput"]) ||
      "";
    pubState = typeof v["publicationState"] === "string" ? v["publicationState"] : undefined;
    console.log(`[smoke-1172] renderedLength=${rendered.length} publicationState=${pubState}`);
  } else if (afterFix.status === 403) {
    const v = (afterFix.json && typeof afterFix.json === "object")
      ? afterFix.json as Record<string, unknown>
      : {};
    pubState = typeof v["publicationState"] === "string" ? v["publicationState"] : undefined;
    console.log(`[smoke-1172] AFTER-FIX got 403 (publicationState=${pubState}) — reachable but withheld`);
  } else {
    console.log(`[smoke-1172] AFTER-FIX body: ${JSON.stringify(afterFix.json).slice(0, 240)}`);
  }

  // Pass criteria:
  //  - BEFORE-FIX must be 404 (otherwise the regression is not exercised)
  //  - AFTER-FIX must be 200 (with renderedLength > 0) OR 403 (withheld)
  const beforeOk = beforeFix.status === 404;
  const afterOk =
    (afterFix.status === 200 && rendered.length > 0) ||
    (afterFix.status === 403 && pubState === "withheld");
  if (beforeOk && afterOk) {
    console.log(`[smoke-1172] PASS — viewer 404 regression no longer reproducible with submission jar`);
    process.exit(0);
  }
  console.log(
    `[smoke-1172] FAIL — beforeOk=${beforeOk} afterOk=${afterOk} (before=${beforeFix.status}, after=${afterFix.status}, renderedLen=${rendered.length}, pubState=${pubState})`,
  );
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
