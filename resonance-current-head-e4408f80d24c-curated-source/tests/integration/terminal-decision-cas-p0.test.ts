import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, count, eq } from "drizzle-orm";

import { db } from "../../server/db";
import { storage, type IStorage } from "../../server/storage";
import { publicationRecords, protocols, sessionInputs, sessions } from "@shared/schema";

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

let protocolId: number | null = null;
const createdSessionIds: number[] = [];

beforeAll(async () => {
  const protocol = await storage.createProtocol({
    name: "P0 terminal decision CAS",
    version: "1",
    description: "Atomic terminal decision regression fixture",
    definition: { phases: [{ id: "phase_1", name: "Phase 1" }] },
  });
  protocolId = protocol.id;
});

afterAll(async () => {
  for (const id of createdSessionIds) {
    await db.delete(sessions).where(eq(sessions.id, id));
  }
  if (protocolId !== null) {
    await db.delete(protocols).where(eq(protocols.id, protocolId));
  }
});

async function createLiveSession(): Promise<number> {
  const session = await storage.createSession({
    protocolId: protocolId!,
    provider: "openai",
    status: "in_progress",
  });
  createdSessionIds.push(session.id);
  return session.id;
}

function advisoryPayload(
  sessionId: number,
  decisionId: string,
  body: string,
): Parameters<IStorage["persistTerminalTruthAtomic"]>[0] {
  const bodySha256 = sha256(body);
  return {
    sessionId,
    publicationState: "advisory",
    publicationReasonCode: "ADVISORY_PARTIAL_GROUNDING",
    synthValidationState: "ADVISORY",
    advisoryReason: "ADVISORY_PARTIAL_GROUNDING",
    withholdReason: null,
    finalAnswer: body,
    finalStatus: "degraded",
    outputStatus: "degraded",
    failureReason: null,
    targetStatus: "completed_with_errors",
    mirror: {
      publicationState: "advisory",
      finalPublicAnswer: body,
      finalPublicAnswerSha256: bodySha256,
      selectedBodySha256: bodySha256,
      terminalOutcome: { finalAnswer: body, proofHash: bodySha256 },
      publicResponse: { finalAnswer: body },
    },
    canonicalPublicationDecisionId: decisionId,
    selectedBodySha256: bodySha256,
    terminalCommitSource: "terminal-decision-cas-p0-test",
  };
}

describe("P0 atomic terminal decision receipt", () => {
  it("commits tuple, exact body receipt, and publication record in one authority", async () => {
    const sessionId = await createLiveSession();
    const body = `Direct recommendation: proceed conditionally. ${"Verified analysis. ".repeat(50)}`;
    const payload = advisoryPayload(sessionId, `p0-decision-${sessionId}`, body);

    const receipt = await storage.persistTerminalTruthAtomic(payload);
    expect(receipt.disposition).toBe("committed");
    expect(receipt.selectedBodySha256).toBe(sha256(body));

    const row = await storage.getSession(sessionId);
    expect(row).toMatchObject({
      status: "completed_with_errors",
      publicationState: "advisory",
      finalStatus: "degraded",
      outputStatus: "degraded",
      terminalDecisionId: payload.canonicalPublicationDecisionId,
      terminalDecisionBodySha256: sha256(body),
    });
    expect(row?.terminalCommittedAt).toBeInstanceOf(Date);
    expect(row?.outputFinalizationLedger).toMatchObject({
      final_public_body_sha256: sha256(body),
      final_public_body_len: body.length,
      final_public_body_source: "publication_records.rendered_body",
      publication_id: payload.canonicalPublicationDecisionId,
      publication_state: "advisory",
      publication_reason_code: "ADVISORY_PARTIAL_GROUNDING",
      publication_ledger_sealed_at: row?.terminalCommittedAt?.toISOString(),
    });

    const publication = await storage.getActivePublicationRecord(sessionId);
    expect(publication).toMatchObject({
      publicationId: payload.canonicalPublicationDecisionId,
      renderedBody: body,
      renderedBodyHash: sha256(body),
      internalBodyHash: sha256(body),
      publicationState: "advisory",
      isActive: true,
    });
  });

  it("is idempotent for the same decision and rejects a competing decision", async () => {
    const sessionId = await createLiveSession();
    const body = `Recommendation: renew only with an SLA remedy. ${"Grounded detail. ".repeat(50)}`;
    const winner = advisoryPayload(sessionId, `p0-winner-${sessionId}`, body);

    const first = await storage.persistTerminalTruthAtomic(winner);
    expect(first.disposition).toBe("committed");
    const rowAfterFirst = await storage.getSession(sessionId);
    const generationAfterFirst = rowAfterFirst?.routeExecutionGeneration;
    const ledgerAfterFirst = rowAfterFirst?.outputFinalizationLedger;

    const replay = await storage.persistTerminalTruthAtomic(winner);
    expect(replay.disposition).toBe("already_committed_same_decision");
    const rowAfterReplay = await storage.getSession(sessionId);
    expect(rowAfterReplay?.routeExecutionGeneration).toBe(generationAfterFirst);
    expect(rowAfterReplay?.outputFinalizationLedger).toEqual(ledgerAfterFirst);

    const challengerBody = `Opposite recommendation. ${"Different analysis. ".repeat(55)}`;
    const conflict = await storage.persistTerminalTruthAtomic(
      advisoryPayload(sessionId, `p0-challenger-${sessionId}`, challengerBody),
    );
    expect(conflict).toMatchObject({
      disposition: "conflict",
      conflictReason: "existing_decision_differs",
      existingCanonicalPublicationDecisionId: winner.canonicalPublicationDecisionId,
      existingSelectedBodySha256: winner.selectedBodySha256,
    });

    const [{ value: activeCount }] = await db
      .select({ value: count() })
      .from(publicationRecords)
      .where(and(
        eq(publicationRecords.sessionId, sessionId),
        eq(publicationRecords.isActive, true),
      ));
    expect(Number(activeCount)).toBe(1);
  });

  it("serializes concurrent different decisions to one winner and one conflict", async () => {
    const sessionId = await createLiveSession();
    const left = advisoryPayload(
      sessionId,
      `p0-left-${sessionId}`,
      `Recommendation: choose left. ${"Left evidence. ".repeat(60)}`,
    );
    const right = advisoryPayload(
      sessionId,
      `p0-right-${sessionId}`,
      `Recommendation: choose right. ${"Right evidence. ".repeat(60)}`,
    );

    const receipts = await Promise.all([
      storage.persistTerminalTruthAtomic(left),
      storage.persistTerminalTruthAtomic(right),
    ]);
    expect(receipts.map((receipt) => receipt.disposition).sort()).toEqual(["committed", "conflict"]);

    const row = await storage.getSession(sessionId);
    const publication = await storage.getActivePublicationRecord(sessionId);
    expect(publication?.publicationId).toBe(row?.terminalDecisionId);
    expect(publication?.renderedBodyHash).toBe(row?.terminalDecisionBodySha256);
  });

  it("seals failed/no-body as SHA256(empty) and forbids hidden answer bytes", async () => {
    const sessionId = await createLiveSession();
    const decisionId = `p0-failed-${sessionId}`;
    const emptySha256 = sha256("");
    const base = {
      sessionId,
      publicationState: "failed",
      publicationReasonCode: "RUNTIME_FAILURE",
      synthValidationState: "FAILED",
      advisoryReason: null,
      withholdReason: null,
      finalAnswer: null,
      finalStatus: "failed",
      outputStatus: "failed",
      failureReason: "controlled test failure",
      targetStatus: "failed",
      mirror: {
        publicationState: "failed",
        finalPublicAnswer: null,
        selectedBodySha256: emptySha256,
        terminalOutcome: { finalAnswer: null, proofHash: emptySha256 },
        publicResponse: { finalAnswer: null },
      },
      canonicalPublicationDecisionId: decisionId,
      selectedBodySha256: emptySha256,
      terminalCommitSource: "terminal-decision-cas-p0-test",
    } satisfies Parameters<IStorage["persistTerminalTruthAtomic"]>[0];

    const receipt = await storage.persistTerminalTruthAtomic(base);
    expect(receipt).toMatchObject({ disposition: "committed", selectedBodySha256: emptySha256 });
    const row = await storage.getSession(sessionId);
    expect(row).toMatchObject({
      status: "failed",
      publicationState: "failed",
      publicationReasonCode: "RUNTIME_FAILURE",
      terminalDecisionId: decisionId,
      terminalDecisionBodySha256: emptySha256,
    });
    expect(row?.terminalCommittedAt).toBeInstanceOf(Date);
    expect(row?.terminalCommitSource).toBe("terminal-decision-cas-p0-test");
    expect(await storage.getActivePublicationRecord(sessionId)).toBeNull();

    const anotherSessionId = await createLiveSession();
    await expect(storage.persistTerminalTruthAtomic({
      ...base,
      sessionId: anotherSessionId,
      canonicalPublicationDecisionId: `p0-invalid-failed-${anotherSessionId}`,
      finalAnswer: "This must never leak as a failed-session answer.",
      selectedBodySha256: sha256("This must never leak as a failed-session answer."),
    })).rejects.toThrow(/cannot persist public answer bytes/);
  });

  it("persists and verifies immutable canonical session input", async () => {
    const sessionId = await createLiveSession();
    const prompt = "Give me a direct recommendation and a reversal threshold.";
    await storage.recordSessionInput(sessionId, prompt, { source: "p0-test" });
    expect(await storage.getCanonicalSessionInput(sessionId)).toEqual({
      disposition: "found",
      input: prompt,
      inputSha256: sha256(prompt),
      receiptValidated: true,
    });

    await storage.recordSessionInput(sessionId, prompt, { source: "idempotent-retry" });
    await expect(
      storage.recordSessionInput(sessionId, `${prompt} changed`, { source: "conflict" }),
    ).rejects.toThrow(/immutable canonical input conflict/);

    const [receipt] = await db
      .select()
      .from(sessionInputs)
      .where(eq(sessionInputs.sessionId, sessionId));
    expect(receipt?.inputText).toBe(prompt);
    expect(receipt?.inputSha256).toBe(sha256(prompt));
  });
});
