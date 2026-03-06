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
  status: text("status").notNull(), // "in_progress", "completed", "hardlocked"
  currentPhaseIndex: integer("current_phase_index").notNull().default(0),
  phaseRoute: json("phase_route"), // null = all 21 phases; array of phase IDs = routed subset
  routeProfile: text("route_profile"), // "full" | "creative" | "analysis"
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
  sessionId: integer("session_id").references(() => sessions.id).notNull(),
  phaseExecutionId: integer("phase_execution_id").references(() => phaseExecutions.id),
  action: text("action").notNull(),
  prompt: text("prompt"),
  output: text("output"),
  details: json("details"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertProtocolSchema = createInsertSchema(protocols).omit({ id: true, createdAt: true });
export const insertSessionSchema = createInsertSchema(sessions).omit({ id: true, createdAt: true, updatedAt: true, status: true, currentPhaseIndex: true });

export type Protocol = typeof protocols.$inferSelect;
export type InsertProtocol = z.infer<typeof insertProtocolSchema>;
export type Session = typeof sessions.$inferSelect;
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type PhaseExecution = typeof phaseExecutions.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;

export type CreateSessionRequest = InsertSession;