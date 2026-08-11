/**
 * shared/session-poll-schema.ts
 *
 * Zod schema for the GET /api/sessions/:id/public-response poll endpoint.
 * Used by:
 *  - server/routes.ts: parse the assembled response object before res.json()
 *    so field-shape regressions surface as 500 at write time, not silent nulls.
 *  - Benchmark collectors: parse each poll body immediately after receipt so
 *    any field-name mismatch throws with a descriptive error before undefined
 *    values silently corrupt the output record.
 *
 * All fields other than `status` are nullable/optional — the server can
 * legitimately omit them before finalization is complete.
 */

import { z } from "zod";

export const SessionPollResponseSchema = z.object({
  status: z.string(),
  publicationState: z.string().nullable().optional(),
  publicResponse: z
    .object({
      answer: z.string().nullable().optional(),
      presentation: z
        .object({
          resolvedPublicAnswer: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
  publication: z
    .object({
      publicationId: z.union([z.string(), z.number()]).nullable().optional(),
      content: z.string().nullable().optional(),
      publicationState: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  artifactDocument: z.unknown().optional(),
  adaptiveIntelligence: z
    .object({
      publicProof: z
        .object({
          runId: z.string().nullable().optional(),
          executionHash: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
});

export type SessionPollResponse = z.infer<typeof SessionPollResponseSchema>;
