import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("public-run durable acceptance lifecycle wiring", () => {
  const routesSource = readFileSync(resolve(process.cwd(), "server/routes.ts"), "utf8");
  const start = routesSource.indexOf('app.post("/api/public/run"');
  const end = routesSource.indexOf('app.post("/api/public/session/:id/interaction-signal"', start);
  const publicRun = routesSource.slice(start, end);

  it("observes transport abort/close before and after durable acceptance", () => {
    expect(publicRun).toContain('req.once("aborted"');
    expect(publicRun).toContain('res.once("close"');
    expect(publicRun).toContain("publicRunLifecycle.observeDisconnect()");
  });

  it("marks durable acceptance immediately after transactional session creation", () => {
    const createIndex = publicRun.indexOf("storage.createSessionWithAuditLogs");
    const acceptedIndex = publicRun.indexOf("publicRunLifecycle.markDurablyAccepted(session.id)");
    const executionIndex = publicRun.indexOf("runSessionToCompletion");

    expect(createIndex).toBeGreaterThan(-1);
    expect(acceptedIndex).toBeGreaterThan(createIndex);
    expect(executionIndex).toBeGreaterThan(acceptedIndex);
  });

  it("does not abort durable background execution on client detach", () => {
    const disconnectBlockStart = publicRun.indexOf("const observePublicRunDisconnect");
    const disconnectBlockEnd = publicRun.indexOf("try {", disconnectBlockStart);
    const disconnectBlock = publicRun.slice(disconnectBlockStart, disconnectBlockEnd);

    expect(disconnectBlock).not.toContain("abortSessionExecution");
    expect(publicRun).toContain("executionContinues: true");
  });

  it("restores the debit when cancellation occurs before session creation", () => {
    expect(publicRun).toContain('restoreRunDebit("client_disconnect_pre_acceptance", "no_artifact")');
  });
});
