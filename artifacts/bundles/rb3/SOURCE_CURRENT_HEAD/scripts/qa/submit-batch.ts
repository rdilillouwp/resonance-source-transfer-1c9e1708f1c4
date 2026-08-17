/**
 * Sequential submit phase: redeem + /run for each prompt in PROMPT_SUITE,
 * write inflight marker (<id>.inflight.json) with sessionId and submission
 * timestamp. Does NOT poll — capture-batch.ts handles polling/capture.
 *
 * Designed to fit under bash timeout: each redeem+run is ≈ 3-5s, so the full
 * 12-prompt suite completes in ~60-90s sequential.
 *
 * Usage:
 *   QA_REUSE_INVITE_CODE=<code> npx tsx scripts/qa/submit-batch.ts
 *
 * Env:
 *   QA_REUSE_INVITE_CODE   required — invite code that the suite will redeem against
 *   QA_PROMPT_FILTER       optional — comma-separated id list (e.g. "CORE-1,CORE-5")
 *                          to submit a subset; defaults to the full 12-prompt suite
 *   QA_BASE_URL            optional — defaults to http://localhost:5000
 */
import fs from "node:fs";
import path from "node:path";
import { db } from "../../server/db";
import { inviteCodes } from "@shared/schema";
import { eq } from "drizzle-orm";
import {
  CookieJar,
  PROMPT_SUITE,
  QA_OUT_DIR,
  apiRequest,
  assertInviteMeetsSpec,
  selectPrompts,
  type InviteRowLike,
  type Prompt,
} from "./_lib";

const INVITE_CODE = process.env.QA_REUSE_INVITE_CODE;
if (!INVITE_CODE) {
  console.error("QA_REUSE_INVITE_CODE is required");
  process.exit(1);
}

async function verifyInviteOrExit(code: string): Promise<void> {
  const [row] = await db.select().from(inviteCodes).where(eq(inviteCodes.code, code));
  if (!row) {
    throw new Error(`invite code ${code} not found in DB; refusing to submit`);
  }
  const inviteRow = row as unknown as InviteRowLike;
  const findings = assertInviteMeetsSpec(inviteRow);
  if (findings.length === 0) {
    console.log(`[INVITE] spec check: PASS for code=${code}`);
  } else {
    console.warn(
      `[INVITE] spec check: ${findings.length} non-compliance finding(s) for code=${code} — proceeding to capture evidence`,
    );
    for (const finding of findings) {
      console.warn(`[INVITE]   - ${finding}`);
    }
  }
}

interface RedeemResponse {
  sessionToken?: string;
  [key: string]: unknown;
}

interface RunResponse {
  sessionId?: number;
  [key: string]: unknown;
}

async function submitOne(prompt: Prompt): Promise<void> {
  const inflightFile = path.join(QA_OUT_DIR, `${prompt.id}.inflight.json`);
  const captureFile = path.join(QA_OUT_DIR, `${prompt.id}.json`);

  if (fs.existsSync(captureFile)) {
    try {
      const previous = JSON.parse(fs.readFileSync(captureFile, "utf8")) as {
        sessionId?: number;
        error?: unknown;
        completedAt?: string | null;
        finalStatus?: string | null;
      };
      // A capture is "complete" when it has a real sessionId, no error, a
      // completedAt timestamp, and a finalStatus from the polling loop. This
      // intentionally does NOT require standardOutput, because withheld /
      // protocol_only / advisory runs have no standard output but are still
      // valid one-run-per-prompt captures that should not be resubmitted
      // (which would waste invite uses).
      if (previous.sessionId && !previous.error && previous.completedAt && previous.finalStatus) {
        console.log(`[${prompt.id}] already captured (s=${previous.sessionId}) — skip`);
        return;
      }
    } catch {
      // fall through and resubmit
    }
  }
  if (fs.existsSync(inflightFile)) {
    console.log(`[${prompt.id}] inflight marker already exists — skip`);
    return;
  }

  const jar = new CookieJar();
  await apiRequest(jar, "GET", "/api/health");

  const redeem = await apiRequest<RedeemResponse>(jar, "POST", "/api/public/invite/redeem", {
    code: INVITE_CODE,
    termsAccepted: true,
  });
  if (redeem.status !== 200) {
    throw new Error(`redeem ${prompt.id}: ${redeem.status} ${JSON.stringify(redeem.json)}`);
  }

  const startedAt = Date.now();
  const run = await apiRequest<RunResponse>(jar, "POST", "/api/public/run", {
    input: prompt.input,
    provider: "openai",
  });
  if (run.status !== 200 || !run.json || typeof run.json !== "object" || !("sessionId" in run.json)) {
    throw new Error(`run ${prompt.id}: ${run.status} ${JSON.stringify(run.json)}`);
  }
  const sessionId = (run.json as RunResponse).sessionId;
  fs.writeFileSync(
    inflightFile,
    JSON.stringify({ sessionId, startedAt, prompt }, null, 2),
  );
  console.log(`[${prompt.id}] submitted as session ${sessionId}`);
}

async function main(): Promise<void> {
  fs.mkdirSync(QA_OUT_DIR, { recursive: true });
  await verifyInviteOrExit(INVITE_CODE!);
  const prompts = selectPrompts(process.env.QA_PROMPT_FILTER);
  if (prompts.length === 0) {
    throw new Error(`QA_PROMPT_FILTER matched zero prompts; available: ${PROMPT_SUITE.map((p) => p.id).join(", ")}`);
  }
  if (!process.env.QA_PROMPT_FILTER && prompts.length !== PROMPT_SUITE.length) {
    throw new Error(
      `prompt suite drift: expected ${PROMPT_SUITE.length} prompts, got ${prompts.length}`,
    );
  }
  if (!process.env.QA_PROMPT_FILTER) {
    console.log(`[submit-batch] full suite — submitting all ${prompts.length} prompts`);
  } else {
    console.log(`[submit-batch] filtered subset — submitting ${prompts.length} of ${PROMPT_SUITE.length} prompts`);
  }
  for (const prompt of prompts) {
    try {
      await submitOne(prompt);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[${prompt.id}] submit FAIL: ${message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  console.log("[submit-batch] done");
  process.exit(0);
}

main().catch((err) => {
  console.error("fatal:", err);
  process.exit(1);
});
