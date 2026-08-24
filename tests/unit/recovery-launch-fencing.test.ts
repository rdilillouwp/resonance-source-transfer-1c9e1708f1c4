import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../..");
const source = (file: string) => fs.readFileSync(path.join(repoRoot, file), "utf8");

describe("interrupted recovery launch fencing", () => {
  it("does not let the admin endpoint bypass the interrupted claim authority", () => {
    const routes = source("server/routes.ts");
    const start = routes.indexOf('app.post("/api/admin/sessions/:id/force-resume"');
    const end = routes.indexOf('app.post("/api/admin/sessions/:id/force-fail"', start);
    const endpoint = routes.slice(start, end);

    expect(endpoint).toContain("resumeInterruptedSessionCore(sessionId)");
    expect(endpoint).not.toMatch(/runSequentialLoop\(|updateSessionStatus\(|touchSessionHeartbeat\(/);
  });

  it("stops a recovered outer loop before preflight and post-loop mutations when superseded", () => {
    const routes = source("server/routes.ts");
    const start = routes.indexOf("async function runSequentialLoop(");
    const end = routes.indexOf("\nasync function ", start + 1);
    const loop = routes.slice(start, end);

    expect(loop).toContain("stopIfRecoveryAuthorityLost");
    expect(loop).toContain('stopIfRecoveryAuthorityLost("preflight")');
    expect(loop).toContain('stopIfRecoveryAuthorityLost("post-executor pass")');
    expect(loop).toContain('stopIfRecoveryAuthorityLost("post-loop")');
    expect(loop).toContain("touchLastPhaseCompletedIfGenerationMatches");
  });
});