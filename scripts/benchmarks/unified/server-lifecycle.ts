import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { joinUrl, requestJson, sleep } from "./http";
import type { ServerMode } from "./types";

export class BenchmarkServer {
  private child: ChildProcess | null = null;
  private readonly abortController = new AbortController();
  private stopped = false;

  constructor(
    private readonly options: {
      mode: ServerMode;
      baseUrl: string;
      outputDir: string;
      expectedCommitHash: string;
      startupTimeoutMs?: number;
    },
  ) {}

  get signal(): AbortSignal {
    return this.abortController.signal;
  }

  async start(): Promise<void> {
    if (this.options.mode === "external") {
      await this.waitUntilReady();
      return;
    }

    const url = new URL(this.options.baseUrl);
    if (!isLoopbackHost(url.hostname)) {
      throw new Error("Managed server mode is only allowed for a loopback base URL");
    }
    const port = url.port || (url.protocol === "https:" ? "443" : "80");
    fs.mkdirSync(this.options.outputDir, { recursive: true });
    const logPath = path.join(this.options.outputDir, "server.log");
    const log = fs.openSync(logPath, "a");
    this.child = spawn("npm", ["run", "dev"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: port,
        NODE_ENV: "development",
      },
      stdio: ["ignore", log, log],
      detached: false,
    });
    fs.closeSync(log);
    this.child.once("error", (cause: Error) => {
      if (this.stopped) return;
      this.abortController.abort(new Error(`Managed RESONANCE server could not start: ${cause.message}`));
    });
    this.child.once("exit", (code: number | null, signal: NodeJS.Signals | null) => {
      if (this.stopped) return;
      const error = new Error(
        `Managed RESONANCE server exited before the benchmark finished (code=${String(code)}, signal=${String(signal)})`,
      );
      this.abortController.abort(error);
    });
    await this.waitUntilReady();
  }

  private async waitUntilReady(): Promise<void> {
    const deadline = Date.now() + (this.options.startupTimeoutMs ?? 10 * 60_000);
    let lastError: Error | null = null;
    while (Date.now() < deadline) {
      if (this.signal.aborted) throw abortReason(this.signal, "managed server stopped");
      try {
        const response = await requestJson<{ status?: string; reason?: string; deployedCommit?: string }>({
          url: joinUrl(this.options.baseUrl, "/healthz/ready"),
          signal: this.signal,
        });
        if (response.status === 200 && response.body?.status === "ready") {
          assertReadyCommit(response.body, this.options.expectedCommitHash);
          return;
        }
        lastError = new Error(
          `Readiness returned ${response.status}: ${response.body?.reason ?? response.body?.status ?? "unknown"}`,
        );
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
      }
      await sleep(1_000);
    }
    throw new Error(`RESONANCE did not become ready before the opening-inspection deadline: ${lastError?.message ?? "unknown"}`);
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (!this.child || this.child.exitCode !== null) return;
    this.child.kill("SIGTERM");
    const exited = await Promise.race([
      new Promise<boolean>((resolve) => this.child?.once("exit", () => resolve(true))),
      sleep(10_000).then(() => false),
    ]);
    if (!exited && this.child.exitCode === null) this.child.kill("SIGKILL");
  }
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1";
}

function abortReason(signal: AbortSignal, fallback: string): Error {
  return signal.reason instanceof Error ? signal.reason : new Error(fallback);
}


export function assertReadyCommit(
  body: { deployedCommit?: unknown },
  expectedCommitHash: string,
): void {
  const deployedCommit = typeof body.deployedCommit === "string"
    ? body.deployedCommit.trim()
    : "";
  if (!deployedCommit) throw new Error("Ready restaurant did not expose deployedCommit");
  if (deployedCommit !== expectedCommitHash) {
    throw new Error(
      `Ready restaurant commit mismatch: expected ${expectedCommitHash}, received ${deployedCommit}`,
    );
  }
}
