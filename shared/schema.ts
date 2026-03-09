import { pgTable, text, serial, integer, timestamp, json, boolean } from "drizzle-orm/pg-core";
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

export const insertProtocolSchema = createInsertSchema(protocols).omit({ id: true, createdAt: true });
export const insertSessionSchema = createInsertSchema(sessions).omit({ id: true, createdAt: true, updatedAt: true, status: true, currentPhaseIndex: true });
export const insertOutputBundleSchema = createInsertSchema(outputBundles).omit({ id: true, createdAt: true });
export const insertFeedbackSchema = createInsertSchema(feedback).omit({ id: true, createdAt: true });
export const insertIpBanSchema = createInsertSchema(ipBans).omit({ id: true, bannedAt: true, updatedAt: true });
export const insertInviteCodeSchema = createInsertSchema(inviteCodes).omit({ id: true, createdAt: true, useCount: true });
export const insertLogSessionSchema = createInsertSchema(logSessions).omit({ id: true, createdAt: true });
export const insertSymbolExtractionSchema = createInsertSchema(symbolExtractions).omit({ id: true, createdAt: true });
export const insertGeneratedAssetSchema = createInsertSchema(generatedAssets).omit({ id: true, createdAt: true });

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

export type CreateSessionRequest = InsertSession;
