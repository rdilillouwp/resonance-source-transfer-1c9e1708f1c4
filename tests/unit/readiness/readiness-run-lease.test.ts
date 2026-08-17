import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  acquireReadinessRunLease,
  defaultReadinessLeasePath,
  releaseReadinessRunLease,
  updateReadinessRunLease,
} from "../../../scripts/readiness/readiness-run-lease";

const tempRoots: string[] = [];
afterEach(() => {
  for (const root of tempRoots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function tempRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "resonance-readiness-lease-"));
  tempRoots.push(root);
  return root;
}

describe("readiness run lease", () => {
  it("prevents a second live owner from starting a competing readiness run", () => {
    const root = tempRoot();
    const first = acquireReadinessRunLease({ root, head: "abc", baseUrl: "http://127.0.0.1:5055" });
    expect(() => acquireReadinessRunLease({ root, head: "abc", baseUrl: "http://127.0.0.1:5055" }))
      .toThrow("READINESS_LEASE_HELD");
    releaseReadinessRunLease(first);
  });

  it("persists resumable managed-server/canary ownership metadata", () => {
    const root = tempRoot();
    const lease = acquireReadinessRunLease({ root, head: "abc", baseUrl: "http://127.0.0.1:5055" });
    updateReadinessRunLease(lease, { managedServerPid: 12345, canaryInFlight: true, interrupted: true });
    const persisted = JSON.parse(fs.readFileSync(defaultReadinessLeasePath(root), "utf8"));
    expect(persisted.managedServerPid).toBe(12345);
    expect(persisted.canaryInFlight).toBe(true);
    expect(persisted.interrupted).toBe(true);
    releaseReadinessRunLease(lease);
  });
});
