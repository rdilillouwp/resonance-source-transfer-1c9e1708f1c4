/**
 * Task #855 — Validation-Harness Real-Call Attestation (integration)
 *
 * Asserts that buildRealCallAttestation (the function that produces the
 * RealCallAttestation surfaced on every PromptArtifact) gates strictly on
 * cryptographic provider receipts persisted into phase audit entries:
 *
 *   - When at least one phase_passed audit entry carries a non-empty
 *     providerReceipts array, real_call.real_call === true,
 *     real_call.provider_receipts is non-empty, and request_count matches
 *     the total receipt cardinality (multiplicity preserved).
 *   - When no phase audit entry carries a receipt, real_call.real_call ===
 *     false and provider_receipts is empty — even if phase_executions
 *     completed with status "passed". Counter-based inference is rejected.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { storage } from "../../server/storage";
import { buildRealCallAttestation } from "../../server/lib/validation/campaign-runner";

describe("Task #855 — validation harness real-call attestation gating", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task855 Real-Call Attestation Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  async function makeSession(provider: string): Promise<number> {
    const session = await storage.createSession({
      protocolId,
      provider,
      status: "in_progress",
    });
    return session.id;
  }

  it("real_call=true with non-empty provider_receipts when phase audit entries carry receipts", async () => {
    const sessionId = await makeSession("openai");
    const receipts = [
      "openai:req:req_aaaaaaaaaaaaaaaaaaaa",
      "openai:req:req_bbbbbbbbbbbbbbbbbbbb",
    ];
    await storage.createAuditLog({
      sessionId,
      action: "phase_passed",
      prompt: "p",
      output: "o",
      details: {
        phaseId: "phase_1",
        phaseName: "p1",
        providerReceipts: receipts,
        provider: "openai",
        model: "gpt-4o",
      },
    });
    // Add a non-phase audit entry that should be ignored even if it had receipts.
    await storage.createAuditLog({
      sessionId,
      action: "session_input",
      details: { providerReceipts: ["bogus:req:should-be-ignored"] },
    });

    const att = await buildRealCallAttestation(sessionId);
    expect(att.real_call).toBe(true);
    expect(att.provider_receipts).toEqual(receipts);
    expect(att.request_count).toBe(receipts.length);
    expect(att.attestation_source).toContain("provider_receipts(count=2");
  });

  it("real_call=false with empty provider_receipts when no phase audit entry carries receipts (counter-based inference rejected)", async () => {
    const sessionId = await makeSession("openai");
    // Phase audit entry with EMPTY receipts — even though status="passed",
    // attestation must NOT flip to true.
    await storage.createAuditLog({
      sessionId,
      action: "phase_passed",
      prompt: "p",
      output: "o",
      details: {
        phaseId: "phase_1",
        phaseName: "p1",
        providerReceipts: [],
        provider: "openai",
        model: "gpt-4o",
      },
    });

    const att = await buildRealCallAttestation(sessionId);
    expect(att.real_call).toBe(false);
    expect(att.provider_receipts).toEqual([]);
    expect(att.request_count).toBe(0);
    expect(att.attestation_source).toContain("no provider receipts captured");
  });

  it("preserves receipt multiplicity across phase entries (e.g., retries producing identical hashes still count separately)", async () => {
    const sessionId = await makeSession("gemini");
    const dup = "gemini:resp-sha256:" + "a".repeat(64);
    await storage.createAuditLog({
      sessionId,
      action: "phase_passed",
      details: { phaseId: "phase_1", providerReceipts: [dup, dup] },
    });
    await storage.createAuditLog({
      sessionId,
      action: "hardlock_triggered",
      details: { phaseId: "phase_2", providerReceipts: [dup] },
    });

    const att = await buildRealCallAttestation(sessionId);
    expect(att.real_call).toBe(true);
    expect(att.request_count).toBe(3);
    expect(att.provider_receipts.filter(r => r === dup).length).toBe(3);
  });

  it("ignores receipts from non-phase-result audit actions", async () => {
    const sessionId = await makeSession("anthropic");
    await storage.createAuditLog({
      sessionId,
      action: "session_input",
      details: { providerReceipts: ["anthropic:req:not-a-phase-result"] },
    });
    await storage.createAuditLog({
      sessionId,
      action: "telemetry_event",
      details: { providerReceipts: ["anthropic:req:also-not-a-phase-result"] },
    });

    const att = await buildRealCallAttestation(sessionId);
    expect(att.real_call).toBe(false);
    expect(att.provider_receipts).toEqual([]);
  });
});
