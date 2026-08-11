#!/usr/bin/env tsx
/**
 * Canonical production build.
 *
 * Builds the client into dist/public, bundles the server into dist/index.js,
 * and writes a current-commit build identity into dist/build-info.json. The
 * command exits non-zero on either client or server build failure.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(rootDir, "dist");

function git(args: string[]): string {
  try {
    return execFileSync("git", args, {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}

function sha256File(file: string): string {
  try {
    return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return "unknown";
  }
}

async function main(): Promise<void> {
  const checkoutSha = git(["rev-parse", "HEAD"]);
  const environmentSha = process.env.COMMIT_SHA?.trim() || null;
  if (checkoutSha !== "unknown" && environmentSha && environmentSha !== checkoutSha) {
    throw new Error(
      `COMMIT_SHA does not match the source checkout: env=${environmentSha} checkout=${checkoutSha}`,
    );
  }
  const gitSha = checkoutSha !== "unknown" ? checkoutSha : environmentSha ?? "unknown";
  const gitBranch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
  const packageJson = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8")) as {
    version?: string;
  };

  if (!gitSha || gitSha === "unknown") {
    throw new Error("Production build requires a resolvable git commit");
  }

  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });
  process.env.NODE_ENV = "production";
  process.env.COMMIT_SHA = gitSha;

  await viteBuild({ configFile: path.join(rootDir, "vite.config.ts") });
  await esbuild({
    absWorkingDir: rootDir,
    entryPoints: ["server/index.ts"],
    outfile: "dist/index.js",
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    packages: "external",
    // `packages: external` intentionally keeps third-party dependencies out of
    // the bundle, but the repository's TypeScript path alias is source code,
    // not a package. Resolve it explicitly so dist/index.js never contains an
    // unresolvable runtime import such as `@shared/schema`.
    alias: {
      "@shared": path.join(rootDir, "shared"),
    },
    sourcemap: true,
    logLevel: "info",
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
    },
    banner: {
      js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
    },
  });

  const serverBundle = path.join(distDir, "index.js");
  const clientIndex = path.join(distDir, "public", "index.html");
  if (!fs.existsSync(serverBundle) || !fs.existsSync(clientIndex)) {
    throw new Error("Production build did not produce the required server/client artifacts");
  }

  const buildInfo = {
    gitSha,
    gitBranch,
    buildTimestamp: new Date().toISOString(),
    packageVersion: packageJson.version ?? "unknown",
    packageLockHash: sha256File(path.join(rootDir, "package-lock.json")),
    serverBundleHash: sha256File(serverBundle),
    clientIndexHash: sha256File(clientIndex),
  };
  fs.writeFileSync(path.join(distDir, "build-info.json"), `${JSON.stringify(buildInfo, null, 2)}\n`, "utf8");
  process.stdout.write(`[BUILD] client=dist/public server=dist/index.js commit=${gitSha}\n`);
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
