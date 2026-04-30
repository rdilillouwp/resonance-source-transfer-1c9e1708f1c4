#!/usr/bin/env tsx
/**
 * Task #1202 Phase A — operator CLI for minting per-IP / per-day
 * X-Validation-Bypass tokens.
 *
 * Usage:
 *   VALIDATION_BYPASS_SECRET=... tsx scripts/qa/mint-validation-token.ts --ip 1.2.3.4
 *   VALIDATION_BYPASS_SECRET=... tsx scripts/qa/mint-validation-token.ts --ip 1.2.3.4 --day 2026-04-30
 *
 * Output (stdout): the hex token. Nothing else — so the caller can pipe
 * directly into `export VALIDATION_BYPASS_TOKEN=$(…)`.
 *
 * The TTL is built into the HMAC payload (UTC day). A token minted today
 * stops working tomorrow without any expiry tracking on this side. The
 * secret never leaves stdin / env — it is never echoed and never written
 * to disk by this script.
 *
 * IP discovery: the operator must determine their own egress IP (the IP
 * the production load balancer sees when their harness connects). For
 * Replit operators that's the workspace egress; for local-machine
 * operators it's typically the public IP at https://ifconfig.me. The IP
 * MUST exactly match what `getClientIp` in server/routes.ts derives from
 * `x-forwarded-for` on the incoming request — case sensitive, no port.
 */
import { computeValidationBypassToken, utcDay } from "../../server/lib/validation-bypass.js";

function parseArgs(argv: string[]): { ip?: string; day?: string; help?: boolean } {
  const out: { ip?: string; day?: string; help?: boolean } = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ip" && argv[i + 1]) {
      out.ip = argv[++i];
    } else if (a === "--day" && argv[i + 1]) {
      out.day = argv[++i];
    } else if (a === "--help" || a === "-h") {
      out.help = true;
    } else {
      console.error(`unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return out;
}

function usage(): void {
  console.error("Usage: VALIDATION_BYPASS_SECRET=… tsx scripts/qa/mint-validation-token.ts --ip <client-ip> [--day YYYY-MM-DD]");
}

function main(): void {
  const args = parseArgs(process.argv);
  if (args.help) {
    usage();
    process.exit(0);
  }
  const secret = process.env.VALIDATION_BYPASS_SECRET;
  if (!secret) {
    console.error("ERROR: VALIDATION_BYPASS_SECRET is not set in the environment.");
    console.error("       This must match the secret configured on the production server.");
    usage();
    process.exit(3);
  }
  if (!args.ip) {
    console.error("ERROR: --ip <client-ip> is required.");
    usage();
    process.exit(2);
  }
  const day = args.day ?? utcDay();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    console.error(`ERROR: --day must be YYYY-MM-DD, got: ${day}`);
    process.exit(2);
  }
  const token = computeValidationBypassToken(secret, args.ip, day);
  // Print the token alone on stdout so the operator can capture it via:
  //   export VALIDATION_BYPASS_TOKEN=$(VALIDATION_BYPASS_SECRET=… tsx … --ip …)
  process.stdout.write(token + "\n");
  // Diagnostics on stderr — won't pollute the captured token value.
  console.error(`[mint-validation-token] ip=${args.ip} day=${day} tokenIdPrefix=${token.slice(0, 8)} (valid for UTC day ${day} only)`);
}

main();
