import { z } from 'zod';
import { insertProtocolSchema, insertSessionSchema, protocols, sessions, phaseExecutions, type AuditLog, type EmergentFunction, type EmergentStressRun, type BillingOrganization, type BillingApiKey, type ProtocolTier, type BillingEvent, type SubscriptionPlan } from './schema';
export type { InsertProtocol, CreateSessionRequest } from './schema';

export const errorSchemas = {
  validation: z.object({ message: z.string(), field: z.string().optional() }),
  notFound: z.object({ message: z.string() }),
  internal: z.object({ message: z.string() }),
};

const stuckSessionSchema = z.object({
  id: z.number(),
  status: z.string(),
  currentPhaseIndex: z.number(),
  provider: z.string(),
  createdAt: z.union([z.string(), z.date()]).nullable(),
  updatedAt: z.union([z.string(), z.date()]).nullable(),
  loopActive: z.boolean(),
});

const ipIntelEntrySchema = z.object({
  city: z.string().nullable().optional(),
  country: z.string().nullable().optional(),
  countryCode: z.string().nullable().optional(),
  isVpn: z.boolean().optional(),
  isHosting: z.boolean().optional(),
  lookupStatus: z.string(),
});

const symbolFrequencyItemSchema = z.object({
  symbol: z.string(),
  count: z.number(),
  sessions: z.number(),
});

const lensBreakdownItemSchema = z.object({
  lens: z.string(),
  count: z.union([z.string(), z.number()]),
  sessions: z.union([z.string(), z.number()]),
});

const creatorInsightSchema = z.object({
  inviteCodeId: z.number(),
  code: z.string(),
  label: z.string().nullable(),
  sessionCount: z.number(),
  dominantSymbols: z.array(z.string()),
  lensProfile: z.record(z.number()),
  lastActive: z.string().nullable(),
});

const perspectiveAnalysisEntrySchema = z.object({
  sessionId: z.number(),
  diagnostics: z.record(z.unknown()),
  createdAt: z.string(),
});

const perspectivePoolEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
});

const emergenceDiagnosticEventSchema = z.object({
  id: z.string(),
  name: z.string(),
  modules: z.array(z.string()),
  meaning: z.string(),
  detected: z.boolean(),
  efId: z.string().nullable(),
  recurrenceCount: z.number(),
});

const pipelineHealthCheckSchema = z.object({
  id: z.string(),
  description: z.string(),
  status: z.enum(['ok', 'warning', 'critical']),
  detail: z.string(),
});

const emergenceStatsSchema = z.object({
  total: z.number(),
  byStatus: z.record(z.number()),
  byBucket: z.record(z.number()),
  byClass: z.record(z.number()),
  avgEcs: z.number(),
  highRiskCount: z.number(),
  seedHits: z.number(),
  totalCompletedSessions: z.number(),
});

const emergenceDiagnosticsSchema = z.object({
  totalCompletedSessions: z.number(),
  healthStatus: z.enum(['healthy', 'partial', 'unverified', 'pending']),
  events: z.array(emergenceDiagnosticEventSchema),
  pipelineHealthChecks: z.array(pipelineHealthCheckSchema),
});

const orgSubscriptionSchema = z.object({
  orgId: z.number(),
  orgName: z.string(),
  planSlug: z.string(),
  planName: z.string(),
  creditsBalance: z.union([z.string(), z.number()]),
  monthlyCreditsUsed: z.number(),
  monthlyCreditsAllowed: z.number(),
  overageChargesAccrued: z.union([z.string(), z.number()]),
  termsAccepted: z.boolean(),
  currentPeriodStart: z.union([z.string(), z.date()]).nullable(),
});

const tierCostRowSchema = z.object({
  tier: z.string(),
  sessionCount: z.number(),
  phaseCount: z.number(),
  totalPromptTokens: z.number(),
  totalCompletionTokens: z.number(),
  avgPromptPerParse: z.number(),
  avgCompletionPerParse: z.number(),
  avgCostPerParse: z.number(),
});

const sequentialRunPhaseSchema = z.object({
  phaseId: z.string(),
  moduleId: z.string(),
  status: z.string(),
  retries: z.number(),
  durationMs: z.number().nullable(),
  outputExcerpt: z.string().nullable(),
});

const sessionEfSchema = z.object({
  efId: z.string(),
  detectionClass: z.string(),
  registryBucket: z.string(),
  approvalStatus: z.string(),
  emergenceConfidenceScore: z.number(),
  behaviorSummary: z.string(),
  observedPhases: z.array(z.string()).optional(),
});

const inviteCodeInfoSchema = z.object({
  id: z.number(),
  code: z.string(),
  label: z.string().nullable(),
  useCount: z.number(),
  maxUses: z.number(),
  isExpired: z.boolean(),
  isFullyUsed: z.boolean(),
});

const sessionContentSchema = z.object({
  userInput: z.string().nullable(),
  finalOutput: z.string().nullable(),
  standardOutput: z.string().nullable(),
  compressionAudit: z.object({
    displayMode: z.string(),
    renderedCompressionLevel: z.string(),
    decisiveReasoningElements: z.array(z.object({ type: z.string(), content: z.string(), weight: z.number() })),
    compressionIntegrityPass: z.boolean(),
    compressedSectionsDiff: z.array(z.string()),
  }).optional(),
});

const synthesizedReportSchema = z.object({
  sections: z.array(z.object({ title: z.string(), content: z.string() })),
  metadata: z.object({ phaseCount: z.number().optional() }).catchall(z.unknown()),
});

const executiveSummarySchema = z.object({
  id: z.number(),
  sessionId: z.number(),
  riskLevel: z.string(),
  keyFindings: z.array(z.string()),
  emergentFlags: z.array(z.string()),
  executionTimeMs: z.number().nullable(),
  modelUsed: z.string().nullable(),
  summaryText: z.string(),
  recommendations: z.array(z.string()).optional(),
});

const runtimeLayerBlockSchema = z.object({
  id: z.string(),
  layer_type: z.enum(['phase_output', 'audit_log', 'repass_directive', 'deployment_guidance', 'emergent_note']),
  layer_title: z.string(),
  source_phase: z.string().nullable(),
  source_scope: z.string(),
  generation_reason: z.string(),
  visibility_level: z.string(),
  content: z.string(),
  locked: z.boolean(),
  timestamp: z.string(),
});

const runtimeLayerSummarySchema = z.object({
  sessionId: z.number(),
  generatedAt: z.string(),
  counts: z.record(z.number()),
  blocks: z.array(runtimeLayerBlockSchema),
});

const fullExportSchema = z.object({
  session: z.record(z.unknown()),
  logs: z.array(z.record(z.unknown())),
  phaseExecutions: z.array(z.record(z.unknown())),
  executiveSummary: z.record(z.unknown()).nullable().optional(),
  runtimeLayers: z.record(z.unknown()).nullable().optional(),
  content: z.record(z.unknown()).nullable().optional(),
});

const ipBanSchema = z.object({
  ip: z.string(),
  createdAt: z.union([z.string(), z.date()]).nullable().optional(),
});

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
        subjectInput: z.string().min(1, "Subject input is required").max(100_000, "Input exceeds maximum length of 100,000 characters"),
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
          logs: z.array(z.custom<AuditLog>()),
        }),
        400: errorSchemas.validation,
        404: errorSchemas.notFound,
      },
    },
    notifyEmail: {
      method: 'PATCH' as const,
      path: '/api/sessions/:id/notify-email' as const,
      input: z.object({ email: z.string().email() }),
      responses: {
        200: z.object({ success: z.boolean() }),
      },
    },
  },
  logs: {
    list: {
      method: 'GET' as const,
      path: '/api/logs' as const,
      input: z.object({ sessionId: z.string().optional() }).optional(),
      responses: {
        200: z.array(z.custom<AuditLog>()),
      },
    },
  },
  admin: {
    bans: {
      list: {
        method: 'GET' as const,
        path: '/api/admin/bans' as const,
        responses: {
          200: z.array(ipBanSchema),
        },
      },
      delete: {
        method: 'DELETE' as const,
        path: '/api/admin/bans/:ip' as const,
        responses: {
          200: z.object({ success: z.boolean() }),
        },
      },
    },
    sessions: {
      delete: {
        method: 'DELETE' as const,
        path: '/api/admin/sessions/:id' as const,
        input: z.object({ banIp: z.boolean().optional() }),
        responses: {
          200: z.object({
            purged: z.boolean(),
            sessionId: z.number(),
            ipBanned: z.boolean(),
            banError: z.string().optional(),
          }),
          404: errorSchemas.notFound,
        },
      },
      bulkPurge: {
        method: 'POST' as const,
        path: '/api/admin/sessions/bulk-purge' as const,
        input: z.object({
          sessionIds: z.array(z.number().int().positive()).min(1).max(100),
        }),
        responses: {
          200: z.object({
            requested: z.number(),
            succeeded: z.number(),
            failed: z.number(),
            results: z.array(z.object({
              sessionId: z.number(),
              ok: z.boolean(),
              reason: z.string().optional(),
            })),
          }),
          400: errorSchemas.validation,
        },
      },
      failureReasons: {
        method: 'GET' as const,
        path: '/api/admin/sessions/failure-reasons' as const,
        responses: {
          200: z.record(z.string()),
        },
      },
      stuck: {
        method: 'GET' as const,
        path: '/api/admin/sessions/stuck' as const,
        responses: {
          200: z.object({
            stuck: z.array(stuckSessionSchema),
            count: z.number(),
            inactivityMinutes: z.number(),
          }),
        },
      },
      forceResume: {
        method: 'POST' as const,
        path: '/api/admin/sessions/:id/force-resume' as const,
        responses: {
          200: z.object({ message: z.string() }),
          404: errorSchemas.notFound,
        },
      },
      forceFail: {
        method: 'POST' as const,
        path: '/api/admin/sessions/:id/force-fail' as const,
        responses: {
          200: z.object({ message: z.string() }),
          404: errorSchemas.notFound,
        },
      },
      overrideHardlock: {
        method: 'POST' as const,
        path: '/api/admin/sessions/:id/override-hardlock' as const,
        input: z.object({ reason: z.string().optional() }),
        responses: {
          200: z.object({ message: z.string() }),
          404: errorSchemas.notFound,
        },
      },
      synthesizedReport: {
        method: 'GET' as const,
        path: '/api/admin/sessions/:id/synthesized-report' as const,
        responses: {
          200: synthesizedReportSchema,
          404: errorSchemas.notFound,
        },
      },
      executiveSummary: {
        method: 'GET' as const,
        path: '/api/admin/sessions/:id/executive-summary' as const,
        responses: {
          200: executiveSummarySchema,
          404: errorSchemas.notFound,
        },
      },
      runtimeLayers: {
        method: 'GET' as const,
        path: '/api/admin/sessions/:id/runtime-layers' as const,
        responses: {
          200: runtimeLayerSummarySchema,
          404: errorSchemas.notFound,
        },
      },
      content: {
        method: 'GET' as const,
        path: '/api/admin/sessions/:id/content' as const,
        responses: {
          200: sessionContentSchema,
          404: errorSchemas.notFound,
        },
      },
      fullExport: {
        method: 'GET' as const,
        path: '/api/admin/sessions/:id/full-export' as const,
        responses: {
          200: fullExportSchema,
          404: errorSchemas.notFound,
        },
      },
    },
    invites: {
      list: {
        method: 'GET' as const,
        path: '/api/admin/invites' as const,
        responses: {
          200: z.array(inviteCodeInfoSchema),
        },
      },
      create: {
        method: 'POST' as const,
        path: '/api/admin/invites' as const,
        input: z.object({
          label: z.string().optional(),
          maxUses: z.number().optional(),
          customCode: z.string().optional(),
          adaptiveCalibrationEnabled: z.boolean().optional(),
        }),
        responses: {
          201: inviteCodeInfoSchema,
          400: errorSchemas.validation,
        },
      },
      update: {
        method: 'PATCH' as const,
        path: '/api/admin/invites/:id' as const,
        input: z.object({ label: z.string().optional(), maxUses: z.number().optional() }),
        responses: {
          200: inviteCodeInfoSchema,
          404: errorSchemas.notFound,
        },
      },
      delete: {
        method: 'DELETE' as const,
        path: '/api/admin/invites/:id' as const,
        responses: {
          200: z.object({ message: z.string() }),
          404: errorSchemas.notFound,
        },
      },
    },
    sequentialRun: {
      get: {
        method: 'GET' as const,
        path: '/api/admin/sequential-run/:id' as const,
        responses: {
          200: z.object({
            sessionId: z.number(),
            status: z.enum(['running', 'completed', 'hardlocked', 'knowledge_gap']),
            currentPhaseIndex: z.number(),
            totalPhases: z.number(),
            phasesCompleted: z.number(),
            phases: z.array(sequentialRunPhaseSchema),
            emergentFunctions: z.array(sessionEfSchema),
            createdAt: z.union([z.string(), z.date()]),
            loopActive: z.boolean(),
          }),
          404: errorSchemas.notFound,
        },
      },
      telemetry: {
        method: 'GET' as const,
        path: '/api/admin/sequential-run/:id/telemetry' as const,
        responses: {
          200: z.object({
            sessionId: z.number(),
            events: z.array(z.object({
              event: z.string(),
              module_id: z.string().optional(),
              module_type: z.string().optional(),
              attempt: z.number().optional(),
              phase_count: z.number().optional(),
              retries: z.number().optional(),
              ef_count: z.number().optional(),
              prompt_tokens: z.number().optional(),
              completion_tokens: z.number().optional(),
              timestamp_ms: z.number().optional(),
              validation_errors: z.array(z.string()).optional(),
            })),
          }),
        },
      },
      resume: {
        method: 'POST' as const,
        path: '/api/admin/sequential-run/:id/resume' as const,
        responses: {
          200: z.object({ message: z.string() }),
          404: errorSchemas.notFound,
        },
      },
    },
    intelligence: {
      batch: {
        method: 'GET' as const,
        path: '/api/admin/intelligence/batch' as const,
        responses: {
          200: z.record(ipIntelEntrySchema),
        },
      },
    },
    symbolIntelligence: {
      get: {
        method: 'GET' as const,
        path: '/api/admin/symbol-intelligence' as const,
        responses: {
          200: z.object({
            symbolFrequency: z.array(symbolFrequencyItemSchema),
            lensBreakdown: z.array(lensBreakdownItemSchema),
            creatorInsights: z.array(creatorInsightSchema),
            totalSessions: z.number(),
          }),
        },
      },
    },
    emergence: {
      functions: {
        method: 'GET' as const,
        path: '/api/admin/emergence/functions' as const,
        responses: {
          200: z.array(z.custom<EmergentFunction>()),
        },
      },
      promoteFunction: {
        method: 'POST' as const,
        path: '/api/admin/emergence/functions/:efId/promote' as const,
        responses: {
          200: z.custom<EmergentFunction>(),
          400: errorSchemas.validation,
          404: errorSchemas.notFound,
        },
      },
      updateFunctionStatus: {
        method: 'PATCH' as const,
        path: '/api/admin/emergence/functions/:efId/status' as const,
        input: z.object({
          status: z.enum(['Approved', 'Rejected', 'Contained', 'Stabilized', 'Observed', 'Candidate']),
          notes: z.string().optional(),
        }),
        responses: {
          200: z.custom<EmergentFunction>(),
          400: errorSchemas.validation,
          404: errorSchemas.notFound,
        },
      },
      stats: {
        method: 'GET' as const,
        path: '/api/admin/emergence/stats' as const,
        responses: {
          200: emergenceStatsSchema,
        },
      },
      diagnostics: {
        method: 'GET' as const,
        path: '/api/admin/emergence/diagnostics' as const,
        responses: {
          200: emergenceDiagnosticsSchema,
        },
      },
      stressTestLatest: {
        method: 'GET' as const,
        path: '/api/admin/emergence/stress-test/latest' as const,
        responses: {
          200: z.union([
            z.custom<EmergentStressRun>(),
            z.object({ runId: z.null() }),
          ]),
        },
      },
      runStressTest: {
        method: 'POST' as const,
        path: '/api/admin/emergence/stress-test' as const,
        input: z.object({
          input: z.string(),
          config: z.object({
            limits: z.record(z.unknown()).optional(),
            selectedBranches: z.array(z.string()).nullable().optional(),
          }).optional(),
        }),
        responses: {
          200: z.object({ runId: z.number(), status: z.literal('running') }),
          400: errorSchemas.validation,
        },
      },
      stopStressTest: {
        method: 'POST' as const,
        path: '/api/admin/emergence/stress-test/:runId/stop' as const,
        responses: {
          200: z.object({ message: z.string() }),
          404: errorSchemas.notFound,
        },
      },
    },
    perspectiveDiagnostics: {
      get: {
        method: 'GET' as const,
        path: '/api/admin/perspective-diagnostics' as const,
        responses: {
          200: z.object({
            analyses: z.array(perspectiveAnalysisEntrySchema),
            perspectivePool: z.array(perspectivePoolEntrySchema),
            totalAnalyses: z.number(),
          }),
        },
      },
    },
    billing: {
      orgs: {
        list: {
          method: 'GET' as const,
          path: '/api/admin/billing/orgs' as const,
          responses: {
            200: z.array(z.custom<BillingOrganization>()),
          },
        },
        create: {
          method: 'POST' as const,
          path: '/api/admin/billing/orgs' as const,
          input: z.object({
            name: z.string(),
            slug: z.string(),
            planName: z.string().optional(),
            contactEmail: z.string().email().optional(),
          }),
          responses: {
            201: z.custom<BillingOrganization>(),
            400: errorSchemas.validation,
          },
        },
        get: {
          method: 'GET' as const,
          path: '/api/admin/billing/orgs/:id' as const,
          responses: {
            200: z.object({
              org: z.custom<BillingOrganization>(),
              keys: z.array(z.custom<Omit<BillingApiKey, 'keyHash'>>()),
              events: z.array(z.custom<BillingEvent>()),
              ledger: z.array(z.record(z.unknown())),
            }),
            404: errorSchemas.notFound,
          },
        },
      },
      keys: {
        list: {
          method: 'GET' as const,
          path: '/api/admin/billing/keys' as const,
          responses: {
            200: z.array(z.custom<Omit<BillingApiKey, 'keyHash'>>()),
          },
        },
        create: {
          method: 'POST' as const,
          path: '/api/admin/billing/keys' as const,
          input: z.object({
            orgId: z.number(),
            label: z.string().optional(),
          }),
          responses: {
            201: z.object({
              key: z.custom<Omit<BillingApiKey, 'keyHash'>>(),
              plaintext: z.string(),
            }),
            400: errorSchemas.validation,
          },
        },
        revoke: {
          method: 'POST' as const,
          path: '/api/admin/billing/keys/:id/revoke' as const,
          responses: {
            200: z.custom<Omit<BillingApiKey, 'keyHash'>>(),
            404: errorSchemas.notFound,
          },
        },
      },
      events: {
        list: {
          method: 'GET' as const,
          path: '/api/admin/billing/events' as const,
          responses: {
            200: z.array(z.custom<BillingEvent>()),
          },
        },
      },
      tiers: {
        list: {
          method: 'GET' as const,
          path: '/api/admin/billing/tiers' as const,
          responses: {
            200: z.array(z.custom<ProtocolTier>()),
          },
        },
        upsert: {
          method: 'POST' as const,
          path: '/api/admin/billing/tiers' as const,
          input: z.object({
            slug: z.string(),
            name: z.string(),
            phaseRange: z.string(),
            creditCost: z.string(),
          }),
          responses: {
            200: z.custom<ProtocolTier>(),
            400: errorSchemas.validation,
          },
        },
      },
      tierCosts: {
        get: {
          method: 'GET' as const,
          path: '/api/admin/billing/tier-costs' as const,
          responses: {
            200: z.object({
              tierCosts: z.array(tierCostRowSchema),
              inputRate: z.number(),
              outputRate: z.number(),
            }),
          },
        },
      },
      subscriptionPlans: {
        list: {
          method: 'GET' as const,
          path: '/api/admin/billing/subscription-plans' as const,
          responses: {
            200: z.array(z.custom<SubscriptionPlan>()),
          },
        },
        create: {
          method: 'POST' as const,
          path: '/api/admin/billing/subscription-plans' as const,
          input: z.object({
            name: z.string(),
            slug: z.string(),
            monthlyCredits: z.number(),
            monthlyPrice: z.string(),
          }).passthrough(),
          responses: {
            201: z.custom<SubscriptionPlan>(),
            400: errorSchemas.validation,
          },
        },
        update: {
          method: 'PATCH' as const,
          path: '/api/admin/billing/subscription-plans/:id' as const,
          input: z.object({}).passthrough(),
          responses: {
            200: z.custom<SubscriptionPlan>(),
            404: errorSchemas.notFound,
          },
        },
      },
      orgSubscriptions: {
        list: {
          method: 'GET' as const,
          path: '/api/admin/billing/org-subscriptions' as const,
          responses: {
            200: z.array(orgSubscriptionSchema),
          },
        },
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

export type AdminSymbolIntelligenceResponse = z.infer<typeof api.admin.symbolIntelligence.get.responses[200]>;
export type AdminEmergenceStatsResponse = z.infer<typeof api.admin.emergence.stats.responses[200]>;
export type AdminEmergenceDiagnosticsResponse = z.infer<typeof api.admin.emergence.diagnostics.responses[200]>;
export type AdminPerspectiveDiagnosticsResponse = z.infer<typeof api.admin.perspectiveDiagnostics.get.responses[200]>;
export type AdminSessionsStuckResponse = z.infer<typeof api.admin.sessions.stuck.responses[200]>;
export type AdminIpIntelBatchResponse = z.infer<typeof api.admin.intelligence.batch.responses[200]>;
export type AdminBillingOrgsResponse = z.infer<typeof api.admin.billing.orgs.list.responses[200]>;
export type AdminBillingKeysResponse = z.infer<typeof api.admin.billing.keys.list.responses[200]>;
export type AdminBillingEventsResponse = z.infer<typeof api.admin.billing.events.list.responses[200]>;
export type AdminBillingTiersResponse = z.infer<typeof api.admin.billing.tiers.list.responses[200]>;
export type AdminBillingSubscriptionPlansResponse = z.infer<typeof api.admin.billing.subscriptionPlans.list.responses[200]>;
export type AdminBillingOrgSubscriptionsResponse = z.infer<typeof api.admin.billing.orgSubscriptions.list.responses[200]>;
export type AdminBillingTierCostsResponse = z.infer<typeof api.admin.billing.tierCosts.get.responses[200]>;
export type AdminInvitesResponse = z.infer<typeof api.admin.invites.list.responses[200]>;
export type AdminSequentialRunResponse = z.infer<typeof api.admin.sequentialRun.get.responses[200]>;
export type AdminSequentialRunTelemetryResponse = z.infer<typeof api.admin.sequentialRun.telemetry.responses[200]>;
export type AdminSessionSynthesizedReportResponse = z.infer<typeof api.admin.sessions.synthesizedReport.responses[200]>;
export type AdminSessionExecutiveSummaryResponse = z.infer<typeof api.admin.sessions.executiveSummary.responses[200]>;
export type AdminSessionRuntimeLayersResponse = z.infer<typeof api.admin.sessions.runtimeLayers.responses[200]>;
export type AdminSessionContentResponse = z.infer<typeof api.admin.sessions.content.responses[200]>;
export type AdminSessionFullExportResponse = z.infer<typeof api.admin.sessions.fullExport.responses[200]>;
export type AdminBansResponse = z.infer<typeof api.admin.bans.list.responses[200]>;
