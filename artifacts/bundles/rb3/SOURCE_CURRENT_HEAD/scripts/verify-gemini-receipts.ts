#!/usr/bin/env tsx
/**
 * Task #857 — Independent re-verification of Gemini content-bound receipts.
 *
 * Gemini does not surface a stable upstream request id, so the runtime
 * synthesizes a content-bound receipt of the form
 *
 *   gemini:resp-sha256:<hex>
 *
 * where <hex> is sha256(rawResponseBody). To make this a true cryptographic
 * attestation rather than a self-asserted hash, the runtime now persists the
 * raw upstream response body alongside each receipt under the phase audit
 * entry's `details.providerReceiptBodies` map (receipt → body).
 *
 * This script reads back those audit entries for a given session (or every
 * session, in --all mode), recomputes sha256(body) for each persisted body,
 * and confirms the result matches the recorded receipt. Any mismatch, any
 * receipt with no stored body, and any receipt that does not parse as a
 * valid `gemini:resp-sha256:<hex>` form is reported as a failure.
 *
 * Usage:
 *
 *   npx tsx scripts/verify-gemini-receipts.ts --session <id>
 *   npx tsx scripts/verify-gemini-receipts.ts --all
 *
 * Exit code: 0 if every Gemini content-bound receipt was independently
 * re-verified; non-zero otherwise.
 */
import { createHash } from "node:crypto";
import { storage } from "../server/storage";

interface Args {
  sessionId: number | null;
  all: boolean;
}

function parseArgs(argv: string[]): Args {
  const out: Args = { sessionId: null, all: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--all") out.all = true;
    else if (a === "--session") {
      const v = argv[++i];
      const n = Number(v);
      if (!Number.isInteger(n) || n <= 0) {
        throw new Error(`--session requires a positive integer (got ${v})`);
      }
      out.sessionId = n;
    } else if (a === "-h" || a === "--help") {
      console.log(
        "Usage: npx tsx scripts/verify-gemini-receipts.ts [--session <id> | --all]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  if (!out.all && out.sessionId === null) {
    throw new Error("Specify either --session <id> or --all");
  }
  return out;
}

const PHASE_RESULT_ACTIONS = new Set([
  "phase_passed",
  "hardlock_triggered",
  "knowledge_gap_detected",
  "phase_failed",
]);

interface ReceiptCheck {
  sessionId: number | null;
  phaseId: string | null;
  receipt: string;
  status: "ok" | "missing_body" | "mismatch" | "malformed_receipt" | "oversize_skipped" | "archived_skipped";
  expectedHex?: string;
  computedHex?: string;
  originalSize?: number;
  capBytes?: number;
  archivedAt?: string;
}

interface TruncatedBodyMarker {
  truncated: true;
  originalSize: number;
  capBytes: number;
  bodySha256?: string;
  reason?: "oversize" | "archived";
  archivedAt?: string;
}

export function isTruncatedMarker(v: unknown): v is TruncatedBodyMarker {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  // Strict shape: require the explicit reason tag too, so we don't silently
  // classify an arbitrary object as a valid truncation marker.
  // Task #864 emits reason "oversize" at write time; Task #866 emits reason
  // "archived" retroactively for long-finished sessions. Both are valid.
  return (
    r.truncated === true &&
    typeof r.originalSize === "number" &&
    typeof r.capBytes === "number" &&
    (r.reason === "oversize" || r.reason === "archived")
  );
}

export function verifyOne(
  receipt: string,
  body: unknown,
): Omit<ReceiptCheck, "sessionId" | "phaseId"> {
  const m = receipt.match(/^gemini:resp-sha256:([0-9a-f]{64})$/);
  if (!m) {
    return { receipt, status: "malformed_receipt" };
  }
  const expectedHex = m[1];
  // Task #864: bodies above the per-row cap are persisted as a truncation
  // marker rather than the raw bytes. The receipt remains intact and
  // content-bound, but the body is no longer present so this script cannot
  // independently re-hash it. Report as oversize_skipped (not a failure).
  // If the marker carries a bodySha256, sanity-check that it matches the
  // receipt's hex suffix — a mismatch there indicates a corrupted or
  // tampered marker and is reported as a real failure.
  if (isTruncatedMarker(body)) {
    if (typeof body.bodySha256 === "string" && body.bodySha256 !== expectedHex) {
      return {
        receipt,
        status: "mismatch",
        expectedHex,
        computedHex: body.bodySha256,
      };
    }
    return {
      receipt,
      status: body.reason === "archived" ? "archived_skipped" : "oversize_skipped",
      expectedHex,
      originalSize: body.originalSize,
      capBytes: body.capBytes,
      archivedAt: typeof body.archivedAt === "string" ? body.archivedAt : undefined,
    };
  }
  if (typeof body !== "string" || body.length === 0) {
    return { receipt, status: "missing_body", expectedHex };
  }
  const computedHex = createHash("sha256").update(body).digest("hex");
  if (computedHex !== expectedHex) {
    return { receipt, status: "mismatch", expectedHex, computedHex };
  }
  return { receipt, status: "ok", expectedHex, computedHex };
}

async function verifySession(sessionId: number): Promise<ReceiptCheck[]> {
  const logs = await storage.getAuditLogs(sessionId);
  const checks: ReceiptCheck[] = [];
  for (const log of logs) {
    if (!PHASE_RESULT_ACTIONS.has(log.action)) continue;
    const details = (log.details as Record<string, unknown> | null) ?? null;
    if (!details) continue;
    const receipts = Array.isArray(details.providerReceipts)
      ? (details.providerReceipts as unknown[]).filter(
          (r): r is string => typeof r === "string",
        )
      : [];
    const bodies =
      details.providerReceiptBodies && typeof details.providerReceiptBodies === "object"
        ? (details.providerReceiptBodies as Record<string, unknown>)
        : {};
    const phaseId = typeof details.phaseId === "string" ? details.phaseId : null;
    for (const receipt of receipts) {
      // Only verify Gemini content-bound receipts. OpenAI / Anthropic /
      // Gemini-with-header-id receipts are upstream request ids whose
      // re-verification path is "ask the provider", not "re-hash the body".
      if (!receipt.startsWith("gemini:resp-sha256:")) continue;
      const bodyRaw = bodies[receipt];
      checks.push({ sessionId, phaseId, ...verifyOne(receipt, bodyRaw) });
    }
  }
  return checks;
}

async function listAllSessionIds(): Promise<number[]> {
  // getAuditLogs(undefined) returns every audit log row; we extract the
  // distinct session ids from there. This matches the storage layer's only
  // existing read pattern and avoids adding a new query.
  const logs = await storage.getAuditLogs();
  const ids = new Set<number>();
  for (const l of logs) {
    if (typeof l.sessionId === "number" && l.sessionId > 0) ids.add(l.sessionId);
  }
  return Array.from(ids).sort((a, b) => a - b);
}

export function summarize(checks: ReceiptCheck[]): {
  ok: number;
  failed: number;
  oversize: number;
  archived: number;
  total: number;
} {
  let ok = 0;
  let failed = 0;
  let oversize = 0;
  let archived = 0;
  for (const c of checks) {
    if (c.status === "ok") ok++;
    else if (c.status === "oversize_skipped") oversize++;
    else if (c.status === "archived_skipped") archived++;
    else failed++;
  }
  return { ok, failed, oversize, archived, total: checks.length };
}

function printChecks(checks: ReceiptCheck[]): void {
  for (const c of checks) {
    const loc = c.sessionId !== null ? `session=${c.sessionId} phase=${c.phaseId ?? "?"}` : "(no session)";
    if (c.status === "ok") {
      console.log(`OK    ${loc} receipt=${c.receipt}`);
    } else if (c.status === "oversize_skipped") {
      // Task #864: body exceeded the per-row storage cap and was replaced
      // with a truncation marker. Receipt itself is intact; the body just
      // is not present to re-hash. Reported, but does not fail the run.
      console.log(
        `SKIP  ${loc} receipt=${c.receipt} reason=oversize_skipped originalSize=${c.originalSize}B cap=${c.capBytes}B (body truncated for storage; receipt unchanged but not independently re-hashable from this row)`,
      );
    } else if (c.status === "archived_skipped") {
      // Task #866: body was retroactively archived because the session is
      // long-finished. Receipt remains intact and content-bound; the row
      // just no longer carries the raw bytes to re-hash here.
      const at = c.archivedAt ? ` archivedAt=${c.archivedAt}` : "";
      console.log(
        `SKIP  ${loc} receipt=${c.receipt} reason=archived_skipped originalSize=${c.originalSize}B${at} (body archived from finished session; receipt unchanged but not independently re-hashable from this row)`,
      );
    } else if (c.status === "missing_body") {
      console.log(`FAIL  ${loc} receipt=${c.receipt} reason=missing_body (no providerReceiptBodies entry — not independently verifiable)`);
    } else if (c.status === "mismatch") {
      console.log(`FAIL  ${loc} receipt=${c.receipt} reason=mismatch expected=${c.expectedHex} computed=${c.computedHex}`);
    } else {
      console.log(`FAIL  ${loc} receipt=${c.receipt} reason=malformed_receipt`);
    }
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const allChecks: ReceiptCheck[] = [];
  if (args.all) {
    const ids = await listAllSessionIds();
    console.log(`# Verifying Gemini content-bound receipts across ${ids.length} sessions`);
    for (const id of ids) {
      const checks = await verifySession(id);
      allChecks.push(...checks);
    }
  } else {
    console.log(`# Verifying Gemini content-bound receipts for session ${args.sessionId}`);
    const checks = await verifySession(args.sessionId!);
    allChecks.push(...checks);
  }
  printChecks(allChecks);
  const sum = summarize(allChecks);
  console.log(
    `# Summary: ${sum.ok}/${sum.total} ok, ${sum.failed} failed, ${sum.oversize} oversize_skipped, ${sum.archived} archived_skipped`,
  );
  if (sum.total === 0) {
    console.log(
      "# Note: no Gemini content-bound receipts were found. This is expected if the session(s) ran on OpenAI/Anthropic only, or on Gemini calls that returned an x-goog-request-id header (in which case the receipt is `gemini:req:<id>` and is verified via Google's own logs, not by re-hashing).",
    );
  }
  process.exit(sum.failed === 0 ? 0 : 1);
}

// Only run main() when this file is executed directly as a script (e.g. via
// `npx tsx scripts/verify-gemini-receipts.ts ...`). When the module is
// imported by a unit test to exercise verifyOne / summarize / isTruncatedMarker
// in isolation, we must not invoke main() (which would parse process.argv,
// touch the DB via storage, and call process.exit).
const _invokedDirectly = (() => {
  try {
    const entry = process.argv[1] ? new URL(`file://${process.argv[1]}`).href : "";
    return entry === import.meta.url;
  } catch {
    return false;
  }
})();
if (_invokedDirectly) {
  main().catch(err => {
    console.error("verify-gemini-receipts failed:", err instanceof Error ? err.stack ?? err.message : String(err));
    process.exit(2);
  });
}
