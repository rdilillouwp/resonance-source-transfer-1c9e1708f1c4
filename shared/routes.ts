import { z } from 'zod';
import { insertProtocolSchema, insertSessionSchema, protocols, sessions, phaseExecutions, auditLogs } from './schema';
export type { InsertProtocol, CreateSessionRequest } from './schema';

export const errorSchemas = {
  validation: z.object({ message: z.string(), field: z.string().optional() }),
  notFound: z.object({ message: z.string() }),
  internal: z.object({ message: z.string() }),
};

export const api = {
  protocols: {
    list: {
      method: 'GET' as const,
      path: '/api/protocols' as const,
      responses: {
        200: z.array(z.custom<typeof protocols.$inferSelect>()),
      },
    },
    get: {
      method: 'GET' as const,
      path: '/api/protocols/:id' as const,
      responses: {
        200: z.custom<typeof protocols.$inferSelect>(),
        404: errorSchemas.notFound,
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/protocols' as const,
      input: insertProtocolSchema,
      responses: {
        201: z.custom<typeof protocols.$inferSelect>(),
        400: errorSchemas.validation,
      },
    }
  },
  sessions: {
    list: {
      method: 'GET' as const,
      path: '/api/sessions' as const,
      responses: {
        200: z.array(z.custom<typeof sessions.$inferSelect>()),
      },
    },
    get: {
      method: 'GET' as const,
      path: '/api/sessions/:id' as const,
      responses: {
        200: z.custom<typeof sessions.$inferSelect>(),
        404: errorSchemas.notFound,
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/sessions' as const,
      input: insertSessionSchema.extend({
        subjectInput: z.string().min(1, "Subject input is required"),
      }),
      responses: {
        201: z.custom<typeof sessions.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
    execute: {
      method: 'POST' as const,
      path: '/api/sessions/:id/execute' as const,
      input: z.object({ input: z.string().optional() }),
      responses: {
        200: z.object({
          session: z.custom<typeof sessions.$inferSelect>(),
          phaseExecution: z.custom<typeof phaseExecutions.$inferSelect>(),
          logs: z.array(z.custom<typeof auditLogs.$inferSelect>()),
        }),
        400: errorSchemas.validation,
        404: errorSchemas.notFound,
      },
    }
  },
  logs: {
    list: {
      method: 'GET' as const,
      path: '/api/logs' as const,
      input: z.object({ sessionId: z.string().optional() }).optional(),
      responses: {
        200: z.array(z.custom<typeof auditLogs.$inferSelect>()),
      },
    },
  },
};

export function buildUrl(path: string, params?: Record<string, string | number>): string {
  let url = path;
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (url.includes(`:${key}`)) {
        url = url.replace(`:${key}`, String(value));
      }
    });
  }
  return url;
}

export type ProtocolResponse = z.infer<typeof api.protocols.list.responses[200]>;
export type SessionResponse = z.infer<typeof api.sessions.get.responses[200]>;
export type LogsResponse = z.infer<typeof api.logs.list.responses[200]>;