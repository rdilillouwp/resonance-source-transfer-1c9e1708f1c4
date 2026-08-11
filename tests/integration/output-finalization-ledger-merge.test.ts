/**
 * Publication-authority integration proof.
 *
 * Finalization and the first public-response reader can overlap after the
 * terminal tuple becomes visible. Both writers therefore update one JSONB
 * ledger with disjoint evidence. This test proves the production storage
 * writer merges atomically rather than replacing the other writer's fields.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { storage } from "../../server/storage";

describe("output finalization ledger — atomic merge", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Output Finalization Ledger Merge Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  async function makeSession(): Promise<number> {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });
    return session.id;
  }

  async function ledger(sessionId: number): Promise<Record<string, unknown>> {
    const session = await storage.getSession(sessionId);
    return (session?.outputFinalizationLedger as Record<string, unknown> | null) ?? {};
  }

  it("preserves finalization evidence when publication bytes are sealed later", async () => {
    const sessionId = await makeSession();

    await storage.writeOutputFinalizationLedger(sessionId, {
      pre_gate_synthesis_body_sha256: "pre-hash",
      post_gate_synthesis_body_sha256: "post-hash",
      terminal_status: "degraded",
      finalization_output_status: "delivered",
      finalized_at: "2026-08-10T00:00:00.000Z",
    });
    await storage.writeOutputFinalizationLedger(sessionId, {
      final_public_body_sha256: "publication-hash",
      final_public_body_len: 321,
      publication_id: "pub-1",
      publication_state: "advisory",
    });

    expect(await ledger(sessionId)).toMatchObject({
      pre_gate_synthesis_body_sha256: "pre-hash",
      post_gate_synthesis_body_sha256: "post-hash",
      terminal_status: "degraded",
      finalization_output_status: "delivered",
      final_public_body_sha256: "publication-hash",
      final_public_body_len: 321,
      publication_id: "pub-1",
      publication_state: "advisory",
    });
  });

  it("does not lose either writer under concurrent disjoint merges", async () => {
    const sessionId = await makeSession();

    await Promise.all([
      storage.writeOutputFinalizationLedger(sessionId, {
        post_gate_synthesis_body_sha256: "post-hash-concurrent",
        terminal_status: "certified",
      }),
      storage.writeOutputFinalizationLedger(sessionId, {
        final_public_body_sha256: "public-hash-concurrent",
        publication_id: "pub-concurrent",
      }),
    ]);

    expect(await ledger(sessionId)).toMatchObject({
      post_gate_synthesis_body_sha256: "post-hash-concurrent",
      terminal_status: "certified",
      final_public_body_sha256: "public-hash-concurrent",
      publication_id: "pub-concurrent",
    });
  });
});
