/**
 * Fail-closed contract for GET /api/sessions/:id/public-response.
 *
 * `endpointState` is the delivery authority. Only `published` may carry
 * answer/publication bytes, and those bytes must agree exactly. Terminal
 * failure/withholding/integrity states are explicit successful poll responses,
 * not ambiguous null payloads that a collector could mistake for still running.
 */

import { z } from "zod";

const PublicationStateSchema = z.enum(["certified", "advisory", "withheld", "failed"]);
const NullishSchema = z.null().optional();
const NonBlankStringSchema = z.string().refine((value) => value.trim().length > 0, "must not be blank");

const PublicProofSchema = z
  .object({
    runId: z.string().nullable().optional(),
    executionHash: z.string().nullable().optional(),
  })
  .nullable()
  .optional();

const CommonFields = {
  adaptiveIntelligence: z
    .object({ publicProof: PublicProofSchema })
    .nullable()
    .optional(),
};

const PendingPollSchema = z.object({
  ...CommonFields,
  endpointState: z.literal("pending"),
  status: z.enum([
    "in_progress",
    "running",
    "finalizing",
    "awaiting_clarification",
    "interrupted",
    "queued",
    "pending",
  ]),
  publicationState: NullishSchema,
  publicResponse: NullishSchema,
  publication: NullishSchema,
  artifactDocument: NullishSchema,
});

const PublishedPollSchema = z.object({
  ...CommonFields,
  endpointState: z.literal("published"),
  status: z.enum(["completed", "completed_with_errors"]),
  publicationState: z.enum(["certified", "advisory"]),
  publicResponse: z.object({
    answer: NonBlankStringSchema,
    presentation: z
      .object({ resolvedPublicAnswer: NonBlankStringSchema.nullable().optional() })
      .nullable()
      .optional(),
  }),
  publication: z.object({
    publicationId: z.union([NonBlankStringSchema, z.number().finite()]),
    content: NonBlankStringSchema,
    publicationState: z.enum(["certified", "advisory"]).nullable().optional(),
  }),
  artifactDocument: z.unknown().optional(),
});

const TerminalFailedPollSchema = z.object({
  ...CommonFields,
  endpointState: z.literal("terminal_failed"),
  status: z.literal("failed"),
  publicationState: z.literal("failed"),
  publicResponse: NullishSchema,
  publication: NullishSchema,
  artifactDocument: NullishSchema,
});

const TerminalWithheldPollSchema = z.object({
  ...CommonFields,
  endpointState: z.literal("terminal_withheld"),
  status: z.enum(["hardlocked", "hardlocked_reviewable", "knowledge_gap"]),
  publicationState: z.literal("withheld"),
  publicResponse: NullishSchema,
  publication: NullishSchema,
  artifactDocument: NullishSchema,
});

const TerminalIntegrityErrorPollSchema = z.object({
  ...CommonFields,
  endpointState: z.literal("terminal_integrity_error"),
  status: NonBlankStringSchema,
  publicationState: PublicationStateSchema.nullable().optional(),
  publicResponse: NullishSchema,
  publication: NullishSchema,
  artifactDocument: NullishSchema,
});

export const SessionPollResponseSchema = z
  .discriminatedUnion("endpointState", [
    PendingPollSchema,
    PublishedPollSchema,
    TerminalFailedPollSchema,
    TerminalWithheldPollSchema,
    TerminalIntegrityErrorPollSchema,
  ])
  .superRefine((payload, ctx) => {
    if (payload.endpointState !== "published") return;

    const expectedStatus: string[] = payload.publicationState === "certified"
      ? ["completed"]
      : ["completed_with_errors"];
    if (!expectedStatus.includes(payload.status)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["status"],
        message: `publicationState=${payload.publicationState} is incompatible with status=${payload.status}`,
      });
    }

    if (
      payload.publication.publicationState != null &&
      payload.publication.publicationState !== payload.publicationState
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["publication", "publicationState"],
        message: "publication record state must match the sealed session publication state",
      });
    }

    if (payload.publication.content !== payload.publicResponse.answer) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["publication", "content"],
        message: "publication bytes must exactly match publicResponse.answer",
      });
    }

    const resolved = payload.publicResponse.presentation?.resolvedPublicAnswer;
    if (typeof resolved === "string" && resolved !== payload.publication.content) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["publicResponse", "presentation", "resolvedPublicAnswer"],
        message: "resolved public answer must exactly match immutable publication bytes",
      });
    }
  });

export type SessionPollResponse = z.infer<typeof SessionPollResponseSchema>;
