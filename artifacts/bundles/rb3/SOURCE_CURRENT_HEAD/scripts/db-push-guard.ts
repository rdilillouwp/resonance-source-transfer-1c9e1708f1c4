#!/usr/bin/env tsx
import { spawnSync } from "node:child_process";

const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const GREEN = "\x1b[32m";
const BOLD = "\x1b[1m";
const RESET = "\x1b[0m";

function fail(msg: string): never {
  console.error(`${RED}${BOLD}[db:push BLOCKED]${RESET} ${msg}`);
  process.exit(1);
}

function warn(msg: string) {
  console.warn(`${YELLOW}${BOLD}[db:push WARNING]${RESET} ${msg}`);
}

function info(msg: string) {
  console.log(`${GREEN}[db:push]${RESET} ${msg}`);
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  fail("DATABASE_URL is not set. Refusing to run drizzle-kit push without a target database.");
}

const nodeEnv = (process.env.NODE_ENV ?? "").toLowerCase();
const allow = process.env.ALLOW_PRODUCTION_DB_PUSH === "true";

let host = "";
let dbName = "";
try {
  const parsed = new URL(databaseUrl);
  host = parsed.hostname;
  dbName = parsed.pathname.replace(/^\//, "");
} catch {
  fail(`DATABASE_URL is not a valid URL. Refusing to run drizzle-kit push.`);
}

const PROD_HOST_MARKERS = [
  "prod",
  "production",
  "live",
];

const looksLikeProdHost = PROD_HOST_MARKERS.some((m) => host.toLowerCase().includes(m))
  || PROD_HOST_MARKERS.some((m) => dbName.toLowerCase().includes(m));

const replitDeployment = process.env.REPLIT_DEPLOYMENT === "1"
  || process.env.REPLIT_DEPLOYMENT === "true";

const isProduction = nodeEnv === "production" || looksLikeProdHost || replitDeployment;

if (isProduction && !allow) {
  console.error("");
  fail(
    [
      "Refusing to run `drizzle-kit push` against what looks like a PRODUCTION database.",
      "",
      `  NODE_ENV         = ${nodeEnv || "(unset)"}`,
      `  DATABASE_URL host = ${host}`,
      `  DATABASE_URL db   = ${dbName}`,
      `  REPLIT_DEPLOYMENT = ${process.env.REPLIT_DEPLOYMENT ?? "(unset)"}`,
      "",
      "Production schema changes MUST go through migration files:",
      "  1. Update shared/schema.ts in development",
      "  2. Generate a migration:   npx drizzle-kit generate",
      "  3. Review the SQL file in migrations/",
      "  4. Deploy — `npm run db:migrate` is run automatically at deploy time",
      "",
      "If you absolutely know what you are doing and need to bypass this guard,",
      "re-run with: ALLOW_PRODUCTION_DB_PUSH=true npm run db:push",
    ].join("\n"),
  );
}

const isInteractive = process.stdout.isTTY && process.stdin.isTTY;
const confirmed = process.env.CONFIRM_DB_PUSH === "true" || allow;

if (!confirmed) {
  warn(
    [
      "`drizzle-kit push` will sync shared/schema.ts directly to the database",
      "and BYPASS the migration history. This is only safe for local development.",
      "",
      `  Target host: ${host}`,
      `  Target db:   ${dbName}`,
      "",
      "If this is your local dev database, continue. To suppress this warning,",
      "re-run with: CONFIRM_DB_PUSH=true npm run db:push",
    ].join("\n"),
  );

  if (isInteractive) {
    info("Pausing 5 seconds — press Ctrl+C to abort...");
    const start = Date.now();
    while (Date.now() - start < 5000) {
      spawnSync(process.execPath, ["-e", "setTimeout(()=>{}, 200)"], { stdio: "ignore" });
    }
  }
}

info(`Running drizzle-kit push against ${host}/${dbName}...`);
const result = spawnSync("npx", ["drizzle-kit", "push", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: process.env,
});

process.exit(result.status ?? 1);
