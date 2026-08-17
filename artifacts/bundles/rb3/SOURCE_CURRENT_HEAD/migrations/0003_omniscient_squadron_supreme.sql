ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "execution_path" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "display_mode" text DEFAULT 'STANDARD';--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "internal_execution_depth" text DEFAULT 'FULL_PROTOCOL';--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "rendered_compression_level" text DEFAULT 'NONE';--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "has_expandable_deep_view" boolean;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "decisive_reasoning_elements" json;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "compression_integrity_pass" boolean;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD COLUMN "display_mode_preference" text;