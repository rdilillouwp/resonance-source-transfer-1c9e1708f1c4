// Task #2392: Uniqueness enforcement test for the durable publication record.
//
// Verifies that the write-once invariant is upheld by the DB-backed publication
// store: a second call to publishAnswer() for the same session is rejected with
// PublicationAlreadyExistsError rather than silently replacing the first record.
//
// Test coverage:
//   1. First publishAnswer() succeeds and returns a valid SessionPublication.
//   2. Second publishAnswer() for the same session throws PublicationAlreadyExistsError
//      because getActivePublicationRecord() returns the existing record.
//   3. Race-condition path: when getActivePublicationRecord() returns null but
//      createPublicationRecord() throws a PG unique constraint violation (23505),
//      publishAnswer() maps that to PublicationAlreadyExistsError.
//   4. getPublication() returns null when no record exists.
//   5. getPublication() returns the mapped SessionPublication when a record exists.
//   6. publishFromSession() returns the existing publication on a second call
//      without creating a second record.

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Storage mock ─────────────────────────────────────────────────────────────
// vi.mock() is hoisted to the top of the file by vitest, which means any
// variables it references from module scope must also be hoisted.
// vi.hoisted() creates values in a hoisted context so they are available
// when the vi.mock() factory executes.

const {
  mockGetActivePublicationRecord,
  mockCreatePublicationRecord,
  mockDeactivatePublicationRecord,
  mockWriteOutputFinalizationLedger,
} = vi.hoisted(() => ({
  mockGetActivePublicationRecord: vi.fn(),
  mockCreatePublicationRecord: vi.fn(),
  mockDeactivatePublicationRecord: vi.fn(),
  mockWriteOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../../server/storage", () => ({
  storage: {
    getActivePublicationRecord: mockGetActivePublicationRecord,
    createPublicationRecord: mockCreatePublicationRecord,
    deactivatePublicationRecord: mockDeactivatePublicationRecord,
    writeOutputFinalizationLedger: mockWriteOutputFinalizationLedger,
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

// Suppress fire-and-forget audit log calls.
vi.mock("../../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

// ── Imports (after mock declarations) ────────────────────────────────────────
import {
  publishAnswer,
  getPublication,
  publishFromSession,
  PublicationAlreadyExistsError,
} from "../../../server/lib/runtime/publication";
import type { PublicationRecord } from "@shared/schema";
import type { SelectedAnswer, AnswerProvenance } from "../../../server/lib/runtime/types";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const SESSION_ID = 42;

const SELECTED_ANSWER: SelectedAnswer = {
  artifactId: "art-001",
  content: "The canonical answer body.",
  selectionReason: "only_viable_candidate",
  policy: {
    eligibleStatuses: ["passed"],
    producerPriority: ["synthesis"],
    minContentLength: 10,
  },
  rejectedCandidates: [],
};

const PROVENANCE: AnswerProvenance = {
  selectedArtifactId: "art-001",
  artifactLineage: ["art-001"],
  selectionReason: "only_viable_candidate",
  transformations: [],
};

function makeRecord(overrides: Partial<PublicationRecord> = {}): PublicationRecord {
  return {
    id: 1,
    sessionId: SESSION_ID,
    publicationId: "pub-uuid-001",
    selectedArtifactId: "art-001",
    internalBodyHash: null,
    renderedBody: "The canonical answer body.",
    renderedBodyHash: null,
    publicationTransforms: PROVENANCE as unknown as Record<string, unknown>,
    publicationState: null,
    publishedAt: new Date("2026-01-01T00:00:00.000Z"),
    publicationVersion: 1,
    isActive: true,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("publication write-once uniqueness", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("publishAnswer", () => {
    it("succeeds on the first call for a session", async () => {
      mockGetActivePublicationRecord.mockResolvedValue(null);
      mockCreatePublicationRecord.mockResolvedValue(makeRecord());

      const result = await publishAnswer(SESSION_ID, SELECTED_ANSWER, PROVENANCE);

      expect(result.sessionId).toBe(SESSION_ID);
      expect(result.content).toBe(SELECTED_ANSWER.content);
      expect(result.benchmarkPayload).toBe(SELECTED_ANSWER.content);
      expect(result.answerId).toBe("art-001");
      expect(mockCreatePublicationRecord).toHaveBeenCalledOnce();
    });

    it("throws PublicationAlreadyExistsError on a second call for the same session", async () => {
      // First call succeeds.
      mockGetActivePublicationRecord.mockResolvedValueOnce(null);
      mockCreatePublicationRecord.mockResolvedValueOnce(makeRecord());
      await publishAnswer(SESSION_ID, SELECTED_ANSWER, PROVENANCE);

      // Second call: getActivePublicationRecord returns the existing record.
      mockGetActivePublicationRecord.mockResolvedValueOnce(makeRecord());

      await expect(
        publishAnswer(SESSION_ID, SELECTED_ANSWER, PROVENANCE),
      ).rejects.toThrow(PublicationAlreadyExistsError);
    });

    it("includes the session ID in the thrown error", async () => {
      mockGetActivePublicationRecord.mockResolvedValue(makeRecord());

      const err = await publishAnswer(SESSION_ID, SELECTED_ANSWER, PROVENANCE).catch(
        (e: unknown) => e,
      );

      expect(err).toBeInstanceOf(PublicationAlreadyExistsError);
      expect((err as PublicationAlreadyExistsError).sessionId).toBe(SESSION_ID);
    });

    it("maps a DB 23505 unique constraint violation to PublicationAlreadyExistsError (race path)", async () => {
      // Both the read and the write race: the pre-insert check returns null
      // (no active record visible yet), but by the time the INSERT executes a
      // concurrent writer has already committed a row, causing the unique index
      // violation.
      mockGetActivePublicationRecord.mockResolvedValue(null);

      const pgConflict = Object.assign(new Error("duplicate key value"), {
        code: "23505",
      });
      mockCreatePublicationRecord.mockRejectedValue(pgConflict);

      await expect(
        publishAnswer(SESSION_ID, SELECTED_ANSWER, PROVENANCE),
      ).rejects.toThrow(PublicationAlreadyExistsError);
    });

    it("rethrows non-uniqueness DB errors unchanged", async () => {
      mockGetActivePublicationRecord.mockResolvedValue(null);

      const ioError = Object.assign(new Error("connection reset"), {
        code: "08006",
      });
      mockCreatePublicationRecord.mockRejectedValue(ioError);

      await expect(
        publishAnswer(SESSION_ID, SELECTED_ANSWER, PROVENANCE),
      ).rejects.toThrow("connection reset");
    });
  });

  describe("getPublication", () => {
    it("returns null when no active publication record exists", async () => {
      mockGetActivePublicationRecord.mockResolvedValue(null);
      const result = await getPublication(SESSION_ID);
      expect(result).toBeNull();
    });

    it("returns a mapped SessionPublication when an active record exists", async () => {
      mockGetActivePublicationRecord.mockResolvedValue(makeRecord());
      const result = await getPublication(SESSION_ID);

      expect(result).not.toBeNull();
      expect(result!.publicationId).toBe("pub-uuid-001");
      expect(result!.sessionId).toBe(SESSION_ID);
      expect(result!.content).toBe("The canonical answer body.");
      expect(result!.benchmarkPayload).toBe(result!.content);
    });
  });

  describe("publishFromSession", () => {
    it("returns the existing publication without creating a second record", async () => {
      const existing = makeRecord();
      mockGetActivePublicationRecord.mockResolvedValue(existing);

      const result = await publishFromSession({
        id: SESSION_ID,
        publicationState: "certified",
        publicationReasonCode: "VALID_DECISION",
        status: "completed",
        finalStatus: "certified",
        outputStatus: "delivered",
      });

      expect(result).not.toBeNull();
      expect(result!.publicationId).toBe(existing.publicationId);
      expect(mockCreatePublicationRecord).not.toHaveBeenCalled();
    });

    it("does not expose an existing record when the current terminal tuple is unsealed", async () => {
      mockGetActivePublicationRecord.mockResolvedValue(makeRecord());

      const result = await publishFromSession({
        id: SESSION_ID,
        publicationState: null,
        status: "finalizing",
        finalStatus: null,
        outputStatus: null,
      });

      expect(result).toBeNull();
      expect(mockCreatePublicationRecord).not.toHaveBeenCalled();
    });

    it("returns null when the session has no canonical final answer", async () => {
      mockGetActivePublicationRecord.mockResolvedValue(null);

      const result = await publishFromSession({
        id: SESSION_ID,
        adaptiveIntelligence: null,
        publicationState: "certified",
        publicationReasonCode: "VALID_DECISION",
        status: "completed",
        finalStatus: "certified",
        outputStatus: "delivered",
      });

      expect(result).toBeNull();
      expect(mockCreatePublicationRecord).not.toHaveBeenCalled();
    });

    it("does not create a publication before the terminal tuple is sealed", async () => {
      mockGetActivePublicationRecord.mockResolvedValue(null);

      const result = await publishFromSession(
        {
          id: SESSION_ID,
          adaptiveIntelligence: { finalPublicAnswer: "provisional bytes" },
          publicationState: null,
          status: "finalizing",
          finalStatus: null,
          outputStatus: null,
        },
        "provisional bytes",
      );

      expect(result).toBeNull();
      expect(mockCreatePublicationRecord).not.toHaveBeenCalled();
    });

    it("does not publish an answer for a withheld terminal tuple", async () => {
      mockGetActivePublicationRecord.mockResolvedValue(null);

      const result = await publishFromSession(
        {
          id: SESSION_ID,
          adaptiveIntelligence: { finalPublicAnswer: "must not be released" },
          publicationState: "withheld",
          status: "knowledge_gap",
          finalStatus: "knowledge_gap",
          outputStatus: "withheld",
        },
        "must not be released",
      );

      expect(result).toBeNull();
      expect(mockCreatePublicationRecord).not.toHaveBeenCalled();
    });

    it("returns the concurrently-created publication when two sealed readers race", async () => {
      // publishFromSession read: no row yet. publishAnswer pre-insert read: still
      // no row. INSERT then loses the unique-index race. The final read sees the
      // winning publication and must be returned rather than surfacing a 500.
      mockGetActivePublicationRecord
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(makeRecord());
      mockCreatePublicationRecord.mockRejectedValueOnce(
        Object.assign(new Error("duplicate key value"), { code: "23505" }),
      );

      const result = await publishFromSession(
        {
          id: SESSION_ID,
          publicationState: "certified",
          publicationReasonCode: "VALID_DECISION",
          status: "completed",
          finalStatus: "certified",
          outputStatus: "delivered",
        },
        "The canonical answer body.",
      );

      expect(result?.publicationId).toBe("pub-uuid-001");
      expect(mockGetActivePublicationRecord).toHaveBeenCalledTimes(3);
    });

    it("creates a publication using deliveredContent when provided", async () => {
      mockGetActivePublicationRecord.mockResolvedValue(null);
      const deliveredRecord = makeRecord({ renderedBody: "explicit delivered content" });
      mockCreatePublicationRecord.mockResolvedValue(deliveredRecord);

      const result = await publishFromSession(
        {
          id: SESSION_ID,
          adaptiveIntelligence: null,
          publicationState: "certified",
          publicationReasonCode: "VALID_DECISION",
          status: "completed",
          finalStatus: "certified",
          outputStatus: "delivered",
        },
        "explicit delivered content",
      );

      expect(result).not.toBeNull();
      expect(mockCreatePublicationRecord).toHaveBeenCalledOnce();
    });
  });

  describe("uniqueness invariant — two active records for the same session are impossible", () => {
    it("rejects a second insert for the same session when the first is still active", async () => {
      // Simulate two concurrent callers: both pass the pre-insert read (null),
      // but the second insert triggers the DB partial unique index violation.
      mockGetActivePublicationRecord.mockResolvedValue(null);
      mockCreatePublicationRecord
        .mockResolvedValueOnce(makeRecord())
        .mockRejectedValueOnce(
          Object.assign(new Error("duplicate key value"), { code: "23505" }),
        );

      const first = await publishAnswer(SESSION_ID, SELECTED_ANSWER, PROVENANCE);
      expect(first).toBeDefined();

      await expect(
        publishAnswer(SESSION_ID, SELECTED_ANSWER, PROVENANCE),
      ).rejects.toThrow(PublicationAlreadyExistsError);
    });
  });
});
