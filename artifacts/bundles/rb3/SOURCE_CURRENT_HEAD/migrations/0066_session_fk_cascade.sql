-- Bug 3: Add ON DELETE CASCADE to legacy session FK constraints.
-- These 7 tables were created before the cascade pattern was adopted.
-- Newer tables (evidence_claims, session_guidance) already use CASCADE.
-- Each block drops the existing NO ACTION FK and re-adds it with CASCADE.
-- One combined migration per task spec.

ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_session_id_sessions_id_fk";--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

ALTER TABLE "phase_executions" DROP CONSTRAINT "phase_executions_session_id_sessions_id_fk";--> statement-breakpoint
ALTER TABLE "phase_executions" ADD CONSTRAINT "phase_executions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

ALTER TABLE "feedback" DROP CONSTRAINT "feedback_session_id_sessions_id_fk";--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

ALTER TABLE "symbol_extractions" DROP CONSTRAINT "symbol_extractions_session_id_sessions_id_fk";--> statement-breakpoint
ALTER TABLE "symbol_extractions" ADD CONSTRAINT "symbol_extractions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

ALTER TABLE "generated_assets" DROP CONSTRAINT "generated_assets_session_id_sessions_id_fk";--> statement-breakpoint
ALTER TABLE "generated_assets" ADD CONSTRAINT "generated_assets_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

ALTER TABLE "evidence_items" DROP CONSTRAINT "evidence_items_session_id_sessions_id_fk";--> statement-breakpoint
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

ALTER TABLE "evidence_objects" DROP CONSTRAINT "evidence_objects_session_id_sessions_id_fk";--> statement-breakpoint
ALTER TABLE "evidence_objects" ADD CONSTRAINT "evidence_objects_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;
