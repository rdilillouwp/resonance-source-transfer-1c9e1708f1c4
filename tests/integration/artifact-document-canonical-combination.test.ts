/**
 * Task #2258 — `updateSessionArtifactDocument` canonical-combination guard.
 *
 * Prior to this fix, `updateSessionArtifactDocument` performed a raw
 * `db.update(sessions)` write and never called `assertCanonicalCombination`
 * (server/storage.ts:201), so it was not accounted for in the file's own
 * "only place the matrix is enforced" claim or its documented side-door list
 * (server/storage.ts:226). This test forces a session row into a forbidden
 * (status, finalStatus, outputStatus) combination via a raw update (bypassing
 * the storage layer, the way a bug or an unrelated writer might), then
 * verifies that `updateSessionArtifactDocument` now refuses to write against
 * that row instead of silently attaching an artifact document to a
 * corrupted session.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { eq } from "drizzle-orm";
import { storage } from "../../server/storage";
import { db } from "../../server/db";
import { sessions } from "../../shared/schema";
import type { ArtifactDocument } from "../../shared/artifact-contract";

const FIXTURE_DOCUMENT = {} as ArtifactDocument;
const FIXTURE_FALSIFIABILITY = { condition: null, timeframe: null, conclusionId: null };

describe("Task #2258 — updateSessionArtifactDocument canonical-combination guard", () => {
  let protocolId: number;

  beforeAll(async () => {
    const protocol = await storage.createProtocol({
      name: "Task2258 Artifact Document Canonical Combination Protocol",
      version: "1.0",
      description: "fixture",
      definition: { phases: [{ id: "phase_1", name: "p1" }] },
    });
    protocolId = protocol.id;
  });

  it("rejects the write when the row's (status, finalStatus, outputStatus) is a forbidden combination", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });

    // Force a forbidden terminal combination directly, bypassing every
    // storage-layer guard — this simulates a corrupted row from a bug or an
    // unrelated writer, not a legitimate transition.
    await db
      .update(sessions)
      .set({
        status: "completed",
        finalStatus: "advisory",
        outputStatus: "delivered",
        publicationState: "advisory",
      })
      .where(eq(sessions.id, session.id));

    await expect(
      storage.updateSessionArtifactDocument(session.id, FIXTURE_DOCUMENT, FIXTURE_FALSIFIABILITY),
    ).rejects.toThrow(/CANONICAL-STATE-MACHINE/);
  });

  it("permits the write when the row's combination is canonical", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });

    await db
      .update(sessions)
      .set({
        status: "completed",
        finalStatus: "certified",
        outputStatus: "delivered",
        publicationState: "certified",
      })
      .where(eq(sessions.id, session.id));

    await expect(
      storage.updateSessionArtifactDocument(session.id, FIXTURE_DOCUMENT, FIXTURE_FALSIFIABILITY),
    ).resolves.toBeUndefined();

    const [updated] = await db.select().from(sessions).where(eq(sessions.id, session.id));
    expect(updated?.artifactDocument).toEqual(FIXTURE_DOCUMENT);
  });

  it("still permits the write on a non-terminal (in_progress) row, matching the matrix's own non-terminal exemption", async () => {
    const session = await storage.createSession({
      protocolId,
      provider: "openai",
      status: "in_progress",
    });

    await expect(
      storage.updateSessionArtifactDocument(session.id, FIXTURE_DOCUMENT, FIXTURE_FALSIFIABILITY),
    ).resolves.toBeUndefined();
  });
});
