import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  assertValidProviderJsonSchema,
  InvalidProviderRequestContractError,
  isDeterministicProviderRequestContractError,
} from "../../../server/lib/runtime/provider-request-contract";
import { getPhaseFamily, resolvePhaseFamily } from "../../../server/lib/runtime/decision-route-authority";

const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("system-wide runtime authority repair", () => {
  it("rejects invalid provider JSON Schema before dispatch", () => {
    expect(() => assertValidProviderJsonSchema({ type: "object", properties: { x: { type: "never" } } }))
      .toThrow(InvalidProviderRequestContractError);
    expect(() => assertValidProviderJsonSchema({
      type: "object",
      properties: { status: { const: "available" } },
    })).toThrow(InvalidProviderRequestContractError);
    expect(() => assertValidProviderJsonSchema({ type: "object", properties: { x: { type: "string" } } }))
      .not.toThrow();
    expect(() => assertValidProviderJsonSchema({
      type: "object",
      properties: { status: { type: "string", const: "available" } },
    })).not.toThrow();
  });

  it("treats invalid-schema responses as deterministic request defects", () => {
    expect(isDeterministicProviderRequestContractError({ status: 400, message: "Invalid JSON schema: unsupported type never" })).toBe(true);
    expect(isDeterministicProviderRequestContractError({ status: 429, message: "rate limit" })).toBe(false);
  });

  it("uses the canonical family resolver for ethics phases", () => {
    expect(resolvePhaseFamily("ethics_phase_1")).toBe("decision");
    expect(getPhaseFamily("ethics_phase_10")).toBe("decision");
  });

  it("contains no active type-never provider schema", () => {
    expect(source("server/lib/runtime/phase-applicability-contract.ts")).not.toContain('type: "never"');
  });

  it("uses UTF-8 bytes for publication length", () => {
    const storage = source("server/storage.ts");
    expect(storage).toContain('final_public_body_len: Buffer.byteLength(exactPublicBody, "utf8")');
    expect(storage).not.toContain("final_public_body_len: exactPublicBody.length");
  });

  it("supports the first authoritative benchmark methodology without numeric deltas", () => {
    const gate = source("scripts/release-gate-canary-contract.ts");
    expect(gate).toContain('historicalStatus === "no_baseline"');
    expect(gate).toContain('historicalStatus === "prompt_continuity_only"');
    expect(gate).toContain("non-comparable historical methodology must expose null deltas");
  });

  it("surfaces failed and degraded phase evidence", () => {
    const routes = source("server/routes.ts");
    expect(routes).toContain('new Set(["phase_passed", "phase_degraded", "phase_failed", "phase_timed_out", "phase_timeout"])');
    expect(routes).toContain("rawPhaseResultEventCount");
  });
});
