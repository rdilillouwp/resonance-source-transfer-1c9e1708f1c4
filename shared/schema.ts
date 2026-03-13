import { pgTable, text, serial, integer, timestamp, json, boolean, numeric, uniqueIndex } from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const protocols = pgTable("protocols", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  version: text("version").notNull(),
  description: text("description"),
  definition: json("definition").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const sessions = pgTable("sessions", {
  id: serial("id").primaryKey(),
  protocolId: integer("protocol_id").references(() => protocols.id).notNull(),
  provider: text("provider").notNull(),
  status: text("status").notNull(),
  currentPhaseIndex: integer("current_phase_index").notNull().default(0),
  phaseRoute: json("phase_route"),
  routeProfile: text("route_profile"),
  clientIp: text("client_ip"),
  inviteCodeId: integer("invite_code_id"),
  standardOutput: text("standard_output"),
  comparisonGroupId: text("comparison_group_id"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const phaseExecutions = pgTable("phase_executions", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  phaseId: text("phase_id").notNull(),
  status: text("status").notNull(),
  retries: integer("retries").notNull().default(0),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const auditLogs = pgTable("audit_logs", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id),
  phaseExecutionId: integer("phase_execution_id").references(() => phaseExecutions.id),
  action: text("action").notNull(),
  prompt: text("prompt"),
  output: text("output"),
  details: json("details"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const feedback = pgTable("feedback", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id),
  rating: integer("rating").notNull(),
  comment: text("comment"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const ipBans = pgTable("ip_bans", {
  id: serial("id").primaryKey(),
  ip: text("ip").notNull().unique(),
  offenseCount: integer("offense_count").notNull().default(1),
  isPermanent: boolean("is_permanent").notNull().default(false),
  bannedAt: timestamp("banned_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const inviteCodes = pgTable("invite_codes", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  label: text("label"),
  maxUses: integer("max_uses").notNull().default(1),
  useCount: integer("use_count").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

export const userSessions = pgTable("user_sessions", {
  id: serial("id").primaryKey(),
  inviteCodeId: integer("invite_code_id").notNull().references(() => inviteCodes.id),
  sessionToken: text("session_token").notNull().unique(),
  hasRun: boolean("has_run").notNull().default(false),
  isAdmin: boolean("is_admin").notNull().default(false),
  termsAcceptedAt: timestamp("terms_accepted_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const logSessions = pgTable("log_sessions", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  startDate: timestamp("start_date").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const adminAuthAttempts = pgTable("admin_auth_attempts", {
  id: serial("id").primaryKey(),
  ip: text("ip").notNull().unique(),
  count: integer("count").notNull().default(1),
  resetAt: timestamp("reset_at").notNull(),
});

export const symbolExtractions = pgTable("symbol_extractions", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  lens: text("lens").notNull(),
  symbols: text("symbols").array().notNull(),
  rawSection: text("raw_section"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const generatedAssets = pgTable("generated_assets", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  imageBase64: text("image_base64").notNull(),
  prompt: text("prompt").notNull(),
  size: text("size").notNull().default("1024x1024"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const outputBundles = pgTable("output_bundles", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").references(() => sessions.id).notNull().unique(),
  bundle: json("bundle").notNull(),
  protocolVersion: text("protocol_version"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const emergentFunctions = pgTable("emergent_functions", {
  id: serial("id").primaryKey(),
  efId: text("ef_id").notNull().unique(),
  detectionClass: text("detection_class").notNull(),
  registryBucket: text("registry_bucket").notNull(),
  approvalStatus: text("approval_status").notNull().default("Observed"),
  recurrenceCount: integer("recurrence_count").notNull().default(1),
  observedPhases: text("observed_phases").array().notNull(),
  modulesInvolved: text("modules_involved").array().notNull(),
  triggerConditions: text("trigger_conditions").array().notNull(),
  behaviorSummary: text("behavior_summary").notNull(),
  inputPattern: text("input_pattern"),
  outputImpact: text("output_impact"),
  systemImpact: text("system_impact"),
  userDependencyScore: integer("user_dependency_score").notNull().default(0),
  generalizationScore: integer("generalization_score").notNull().default(0),
  riskClassification: text("risk_classification").notNull().default("Low"),
  candidateModuleName: text("candidate_module_name"),
  signatureHash: text("signature_hash").notNull(),
  emergenceConfidenceScore: integer("emergence_confidence_score").notNull().default(0),
  confidenceBreakdown: json("confidence_breakdown"),
  graphNodeId: text("graph_node_id").notNull(),
  parentNodes: text("parent_nodes").array().notNull().default(sql`'{}'::text[]`),
  childNodes: text("child_nodes").array().notNull().default(sql`'{}'::text[]`),
  isSeed: boolean("is_seed").notNull().default(false),
  seedMatch: text("seed_match"),
  notes: text("notes"),
  firstSeenSessionId: integer("first_seen_session_id"),
  lastSeenSessionId: integer("last_seen_session_id"),
  seenInSessionIds: integer("seen_in_session_ids").array().notNull().default(sql`'{}'::integer[]`),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const emergentStressRuns = pgTable("emergent_stress_runs", {
  id: serial("id").primaryKey(),
  runId: text("run_id").notNull().unique(),
  inputText: text("input_text").notNull(),
  config: json("config").notNull(),
  status: text("status").notNull().default("pending"),
  currentBranchIndex: integer("current_branch_index").default(0),
  branchResults: json("branch_results"),
  efCount: integer("ef_count").notNull().default(0),
  branchSessionIds: integer("branch_session_ids").array().notNull().default(sql`'{}'::integer[]`),
  efIdsFound: text("ef_ids_found").array().notNull().default(sql`'{}'::text[]`),
  terminationReason: text("termination_reason"),
  diagnosticReport: json("diagnostic_report"),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const ipIntelligence = pgTable("ip_intelligence", {
  id: serial("id").primaryKey(),
  ip: text("ip").notNull().unique(),
  city: text("city"),
  region: text("region"),
  country: text("country"),
  countryCode: text("country_code"),
  isp: text("isp"),
  org: text("org"),
  asNumber: text("as_number"),
  timezone: text("timezone"),
  isVpn: boolean("is_vpn").notNull().default(false),
  isProxy: boolean("is_proxy").notNull().default(false),
  isHosting: boolean("is_hosting").notNull().default(false),
  lat: text("lat"),
  lon: text("lon"),
  lookupStatus: text("lookup_status").notNull().default("pending"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const userProfiles = pgTable("user_profiles", {
  id: serial("id").primaryKey(),
  identifierType: text("identifier_type").notNull(),
  identifierValue: text("identifier_value").notNull(),
  riskScore: integer("risk_score"),
  riskBreakdown: json("risk_breakdown"),
  psychProfile: json("psych_profile"),
  behavioralSummary: json("behavioral_summary"),
  lastAnalyzedAt: timestamp("last_analyzed_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
}, (table) => [
  uniqueIndex("user_profiles_identity_idx").on(table.identifierType, table.identifierValue),
]);

export const billingOrganizations = pgTable("billing_organizations", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  planName: text("plan_name").notNull().default("free"),
  creditBalance: numeric("credit_balance", { precision: 12, scale: 4 }).notNull().default("0"),
  contactEmail: text("contact_email"),
  notes: text("notes"),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const billingApiKeys = pgTable("billing_api_keys", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").references(() => billingOrganizations.id).notNull(),
  keyHash: text("key_hash").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  label: text("label"),
  scopes: text("scopes").array().notNull().default(sql`'{parse}'::text[]`),
  status: text("status").notNull().default("active"),
  lastUsedAt: timestamp("last_used_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const protocolTiers = pgTable("protocol_tiers", {
  id: serial("id").primaryKey(),
  tierName: text("tier_name").notNull().unique(),
  phaseRange: text("phase_range").notNull(),
  creditCost: numeric("credit_cost", { precision: 10, scale: 4 }).notNull().default("1"),
  dollarPrice: numeric("dollar_price", { precision: 10, scale: 4 }).notNull().default("0.10"),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const billingEvents = pgTable("billing_events", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").references(() => billingOrganizations.id).notNull(),
  eventType: text("event_type").notNull(),
  amount: numeric("amount", { precision: 12, scale: 4 }).notNull(),
  description: text("description"),
  metadata: json("metadata"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const creditsLedger = pgTable("credits_ledger", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").references(() => billingOrganizations.id).notNull(),
  changeAmount: numeric("change_amount", { precision: 12, scale: 4 }).notNull(),
  balanceAfter: numeric("balance_after", { precision: 12, scale: 4 }).notNull(),
  reason: text("reason").notNull(),
  referenceId: text("reference_id"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertBillingOrgSchema = createInsertSchema(billingOrganizations).omit({ id: true, createdAt: true, updatedAt: true });
export const insertBillingApiKeySchema = createInsertSchema(billingApiKeys).omit({ id: true, createdAt: true });
export const insertProtocolTierSchema = createInsertSchema(protocolTiers).omit({ id: true, updatedAt: true });
export const insertBillingEventSchema = createInsertSchema(billingEvents).omit({ id: true, createdAt: true });
export const insertCreditsLedgerSchema = createInsertSchema(creditsLedger).omit({ id: true, createdAt: true });

export const insertIpIntelligenceSchema = createInsertSchema(ipIntelligence).omit({ id: true, createdAt: true, updatedAt: true });
export const insertUserProfileSchema = createInsertSchema(userProfiles).omit({ id: true, createdAt: true, updatedAt: true });

// ── Billing & API Access Tables ──────────────────────────────────────────────

export const organizations = pgTable("organizations", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  contactEmail: text("contact_email").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const apiKeys = pgTable("api_keys", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").references(() => organizations.id).notNull(),
  keyHash: text("key_hash").notNull().unique(),
  keyPrefix: text("key_prefix").notNull(),
  label: text("label"),
  isActive: boolean("is_active").notNull().default(true),
  lastUsedAt: timestamp("last_used_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const apiProtocolTiers = pgTable("api_protocol_tiers", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  phaseRange: text("phase_range").notNull(),
  creditCost: integer("credit_cost").notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const entitlements = pgTable("entitlements", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").references(() => organizations.id).notNull(),
  tierId: integer("tier_id").references(() => apiProtocolTiers.id).notNull(),
  monthlyCredits: integer("monthly_credits").notNull(),
  maxConcurrency: integer("max_concurrency").notNull().default(2),
  rateLimitPerMinute: integer("rate_limit_per_minute").notNull().default(10),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const apiCreditsLedger = pgTable("api_credits_ledger", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").references(() => organizations.id).notNull(),
  amount: integer("amount").notNull(),
  type: text("type").notNull(),
  description: text("description"),
  parseRunId: integer("parse_run_id"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const parseRuns = pgTable("parse_runs", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").references(() => organizations.id).notNull(),
  apiKeyId: integer("api_key_id").references(() => apiKeys.id).notNull(),
  sessionId: integer("session_id").references(() => sessions.id),
  idempotencyKey: text("idempotency_key").notNull(),
  status: text("status").notNull().default("pending"),
  tierId: integer("tier_id").references(() => apiProtocolTiers.id).notNull(),
  input: text("input").notNull(),
  creditsCost: integer("credits_cost").notNull(),
  result: json("result"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => ({
  orgIdempotencyIdx: uniqueIndex("parse_runs_org_idempotency_idx").on(table.orgId, table.idempotencyKey),
}));

export const parsePhaseEvents = pgTable("parse_phase_events", {
  id: serial("id").primaryKey(),
  parseRunId: integer("parse_run_id").references(() => parseRuns.id).notNull(),
  phaseId: text("phase_id").notNull(),
  status: text("status").notNull(),
  durationMs: integer("duration_ms"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const apiBillingEvents = pgTable("api_billing_events", {
  id: serial("id").primaryKey(),
  parseRunId: integer("parse_run_id").references(() => parseRuns.id).notNull().unique(),
  orgId: integer("org_id").references(() => organizations.id).notNull(),
  creditsCharged: integer("credits_charged").notNull(),
  tierId: integer("tier_id").references(() => apiProtocolTiers.id).notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const apiAccessRequests = pgTable("api_access_requests", {
  id: serial("id").primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  company: text("company"),
  useCase: text("use_case").notNull(),
  expectedVolume: text("expected_volume"),
  usageType: text("usage_type").notNull(),
  referralSource: text("referral_source"),
  inviteCodeId: integer("invite_code_id"),
  ip: text("ip"),
  status: text("status").notNull().default("pending"),
  adminNote: text("admin_note"),
  orgId: integer("org_id").references(() => organizations.id),
  reviewedAt: timestamp("reviewed_at"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertEmergentFunctionSchema = createInsertSchema(emergentFunctions).omit({ id: true, createdAt: true, updatedAt: true });
export const insertEmergentStressRunSchema = createInsertSchema(emergentStressRuns).omit({ id: true, createdAt: true });

export const insertProtocolSchema = createInsertSchema(protocols).omit({ id: true, createdAt: true });
export const insertSessionSchema = createInsertSchema(sessions).omit({ id: true, createdAt: true, updatedAt: true, status: true, currentPhaseIndex: true });
export const insertOutputBundleSchema = createInsertSchema(outputBundles).omit({ id: true, createdAt: true });
export const insertFeedbackSchema = createInsertSchema(feedback).omit({ id: true, createdAt: true });
export const insertIpBanSchema = createInsertSchema(ipBans).omit({ id: true, bannedAt: true, updatedAt: true });
export const insertInviteCodeSchema = createInsertSchema(inviteCodes).omit({ id: true, createdAt: true, useCount: true });
export const insertLogSessionSchema = createInsertSchema(logSessions).omit({ id: true, createdAt: true });
export const insertSymbolExtractionSchema = createInsertSchema(symbolExtractions).omit({ id: true, createdAt: true });
export const insertGeneratedAssetSchema = createInsertSchema(generatedAssets).omit({ id: true, createdAt: true });
export const insertOrganizationSchema = createInsertSchema(organizations).omit({ id: true, createdAt: true });
export const insertApiKeySchema = createInsertSchema(apiKeys).omit({ id: true, createdAt: true, lastUsedAt: true });
export const insertApiProtocolTierSchema = createInsertSchema(apiProtocolTiers).omit({ id: true, createdAt: true });
export const insertEntitlementSchema = createInsertSchema(entitlements).omit({ id: true, createdAt: true });
export const insertApiCreditsLedgerSchema = createInsertSchema(apiCreditsLedger).omit({ id: true, createdAt: true });
export const insertParseRunSchema = createInsertSchema(parseRuns).omit({ id: true, createdAt: true, completedAt: true });
export const insertParsePhaseEventSchema = createInsertSchema(parsePhaseEvents).omit({ id: true, createdAt: true });
export const insertApiBillingEventSchema = createInsertSchema(apiBillingEvents).omit({ id: true, createdAt: true });
export const insertApiAccessRequestSchema = createInsertSchema(apiAccessRequests).omit({ id: true, createdAt: true, reviewedAt: true, status: true, adminNote: true, orgId: true });

export type Protocol = typeof protocols.$inferSelect;
export type InsertProtocol = z.infer<typeof insertProtocolSchema>;
export type Session = typeof sessions.$inferSelect;
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type PhaseExecution = typeof phaseExecutions.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type Feedback = typeof feedback.$inferSelect;
export type InsertFeedback = z.infer<typeof insertFeedbackSchema>;
export type IpBan = typeof ipBans.$inferSelect;
export type InsertIpBan = z.infer<typeof insertIpBanSchema>;
export type InviteCode = typeof inviteCodes.$inferSelect;
export type InsertInviteCode = z.infer<typeof insertInviteCodeSchema>;
export type UserSession = typeof userSessions.$inferSelect;
export type LogSession = typeof logSessions.$inferSelect;
export type InsertLogSession = z.infer<typeof insertLogSessionSchema>;
export type SymbolExtraction = typeof symbolExtractions.$inferSelect;
export type InsertSymbolExtraction = z.infer<typeof insertSymbolExtractionSchema>;
export type GeneratedAsset = typeof generatedAssets.$inferSelect;
export type InsertGeneratedAsset = z.infer<typeof insertGeneratedAssetSchema>;
export type OutputBundleRecord = typeof outputBundles.$inferSelect;
export type InsertOutputBundle = z.infer<typeof insertOutputBundleSchema>;
export type AdminAuthAttempt = typeof adminAuthAttempts.$inferSelect;
export type EmergentFunction = typeof emergentFunctions.$inferSelect;
export type InsertEmergentFunction = z.infer<typeof insertEmergentFunctionSchema>;
export type EmergentStressRun = typeof emergentStressRuns.$inferSelect;
export type InsertEmergentStressRun = z.infer<typeof insertEmergentStressRunSchema>;
export type Organization = typeof organizations.$inferSelect;
export type InsertOrganization = z.infer<typeof insertOrganizationSchema>;
export type ApiKey = typeof apiKeys.$inferSelect;
export type InsertApiKey = z.infer<typeof insertApiKeySchema>;
export type ApiProtocolTier = typeof apiProtocolTiers.$inferSelect;
export type InsertApiProtocolTier = z.infer<typeof insertApiProtocolTierSchema>;
export type Entitlement = typeof entitlements.$inferSelect;
export type InsertEntitlement = z.infer<typeof insertEntitlementSchema>;
export type ApiCreditsLedgerEntry = typeof apiCreditsLedger.$inferSelect;
export type InsertApiCreditsLedger = z.infer<typeof insertApiCreditsLedgerSchema>;
export type ParseRun = typeof parseRuns.$inferSelect;
export type InsertParseRun = z.infer<typeof insertParseRunSchema>;
export type ParsePhaseEvent = typeof parsePhaseEvents.$inferSelect;
export type InsertParsePhaseEvent = z.infer<typeof insertParsePhaseEventSchema>;
export type ApiBillingEvent = typeof apiBillingEvents.$inferSelect;
export type InsertApiBillingEvent = z.infer<typeof insertApiBillingEventSchema>;
export type ApiAccessRequest = typeof apiAccessRequests.$inferSelect;
export type InsertApiAccessRequest = z.infer<typeof insertApiAccessRequestSchema>;

export type IpIntelligenceRecord = typeof ipIntelligence.$inferSelect;
export type InsertIpIntelligence = z.infer<typeof insertIpIntelligenceSchema>;
export type UserProfile = typeof userProfiles.$inferSelect;
export type InsertUserProfile = z.infer<typeof insertUserProfileSchema>;

export const paypalCustomers = pgTable("paypal_customers", {
  id: serial("id").primaryKey(),
  inviteCodeId: integer("invite_code_id").references(() => inviteCodes.id).notNull().unique(),
  paypalPayerId: text("paypal_payer_id").notNull().unique(),
  paypalSubscriptionId: text("paypal_subscription_id"),
  status: text("status"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const paypalWebhookEvents = pgTable("paypal_webhook_events", {
  id: serial("id").primaryKey(),
  eventId: text("event_id").notNull().unique(),
  eventType: text("event_type").notNull(),
  processed: boolean("processed").notNull().default(false),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertPaypalCustomerSchema = createInsertSchema(paypalCustomers).omit({ id: true, createdAt: true, updatedAt: true });
export const insertPaypalWebhookEventSchema = createInsertSchema(paypalWebhookEvents).omit({ id: true, createdAt: true });

export type PaypalCustomer = typeof paypalCustomers.$inferSelect;
export type InsertPaypalCustomer = z.infer<typeof insertPaypalCustomerSchema>;
export type PaypalWebhookEvent = typeof paypalWebhookEvents.$inferSelect;
export type InsertPaypalWebhookEvent = z.infer<typeof insertPaypalWebhookEventSchema>;

export type BillingOrganization = typeof billingOrganizations.$inferSelect;
export type InsertBillingOrg = z.infer<typeof insertBillingOrgSchema>;
export type BillingApiKey = typeof billingApiKeys.$inferSelect;
export type InsertBillingApiKey = z.infer<typeof insertBillingApiKeySchema>;
export type ProtocolTier = typeof protocolTiers.$inferSelect;
export type InsertProtocolTier = z.infer<typeof insertProtocolTierSchema>;
export type BillingEvent = typeof billingEvents.$inferSelect;
export type InsertBillingEvent = z.infer<typeof insertBillingEventSchema>;
export type CreditsLedgerEntry = typeof creditsLedger.$inferSelect;
export type InsertCreditsLedger = z.infer<typeof insertCreditsLedgerSchema>;

export type CreateSessionRequest = InsertSession;
