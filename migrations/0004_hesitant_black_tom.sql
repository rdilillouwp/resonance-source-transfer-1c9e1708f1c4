CREATE TABLE "adaptive_memory_entries" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_session_id" integer NOT NULL,
        "pattern_type" text NOT NULL,
        "description" text NOT NULL,
        "triggering_conditions" text,
        "resolution" text,
        "confidence_score" real DEFAULT 0.5 NOT NULL,
        "recurrence_count" integer DEFAULT 1 NOT NULL,
        "impact_weight" real DEFAULT 0.5 NOT NULL,
        "decay_score" real DEFAULT 1 NOT NULL,
        "source_session_id" integer,
        "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
        "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goal_validation_results" (
        "id" serial PRIMARY KEY NOT NULL,
        "session_id" integer NOT NULL,
        "original_goal" text NOT NULL,
        "goal_classification" text NOT NULL,
        "issues_detected" json,
        "refined_goal" text,
        "mutation_type" text,
        "mutation_reasoning" text,
        "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memory_entries" (
        "id" serial PRIMARY KEY NOT NULL,
        "invite_code_id" integer NOT NULL,
        "category" text NOT NULL,
        "content" json NOT NULL,
        "source_session_id" integer,
        "impact_score" real DEFAULT 0 NOT NULL,
        "active" boolean DEFAULT true NOT NULL,
        "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_memory_profiles" (
        "id" serial PRIMARY KEY NOT NULL,
        "invite_code_id" integer NOT NULL,
        "patterns_detected" json DEFAULT '[]'::json NOT NULL,
        "recurring_errors" json DEFAULT '[]'::json NOT NULL,
        "reasoning_preferences" json DEFAULT '[]'::json NOT NULL,
        "past_corrections" json DEFAULT '[]'::json NOT NULL,
        "project_continuity_markers" json DEFAULT '[]'::json NOT NULL,
        "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
        "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
        CONSTRAINT "user_memory_profiles_invite_code_id_unique" UNIQUE("invite_code_id")
);
--> statement-breakpoint
ALTER TABLE "invite_codes" ADD COLUMN "expires_at" timestamp;--> statement-breakpoint
UPDATE "invite_codes" SET "expires_at" = "created_at" + INTERVAL '5 days' WHERE "code" != '__ADMIN__';--> statement-breakpoint
UPDATE "invite_codes" SET "expires_at" = NULL WHERE "code" = '__ADMIN__';--> statement-breakpoint
ALTER TABLE "invite_codes" ALTER COLUMN "expires_at" SET DEFAULT (NOW() + INTERVAL '5 days');--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "adaptive_intelligence" json;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD COLUMN "memory_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "adaptive_memory_entries" ADD CONSTRAINT "adaptive_memory_entries_source_session_id_sessions_id_fk" FOREIGN KEY ("source_session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_validation_results" ADD CONSTRAINT "goal_validation_results_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_entries" ADD CONSTRAINT "memory_entries_invite_code_id_invite_codes_id_fk" FOREIGN KEY ("invite_code_id") REFERENCES "public"."invite_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_entries" ADD CONSTRAINT "memory_entries_source_session_id_sessions_id_fk" FOREIGN KEY ("source_session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory_profiles" ADD CONSTRAINT "user_memory_profiles_invite_code_id_invite_codes_id_fk" FOREIGN KEY ("invite_code_id") REFERENCES "public"."invite_codes"("id") ON DELETE no action ON UPDATE no action;