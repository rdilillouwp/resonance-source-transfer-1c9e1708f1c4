CREATE TABLE "evaluation_responses" (
	"id" serial PRIMARY KEY NOT NULL,
	"evaluation_set_id" integer NOT NULL,
	"evaluator_id" text NOT NULL,
	"depth_a" integer NOT NULL,
	"depth_b" integer NOT NULL,
	"accuracy_a" integer NOT NULL,
	"accuracy_b" integer NOT NULL,
	"specificity_a" integer NOT NULL,
	"specificity_b" integer NOT NULL,
	"actionability_a" integer NOT NULL,
	"actionability_b" integer NOT NULL,
	"winner" text NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evaluation_sets" (
	"id" serial PRIMARY KEY NOT NULL,
	"input_text" text NOT NULL,
	"output_a" text NOT NULL,
	"output_b" text NOT NULL,
	"output_a_source" text NOT NULL,
	"output_b_source" text NOT NULL,
	"category" text,
	"source_session_id" integer,
	"evaluation_token" text NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "evaluation_sets_evaluation_token_unique" UNIQUE("evaluation_token")
);
--> statement-breakpoint
CREATE TABLE "personalized_invites" (
	"id" serial PRIMARY KEY NOT NULL,
	"invite_code_id" integer NOT NULL,
	"recipient_name" text NOT NULL,
	"age" integer,
	"profession" text,
	"industry" text,
	"pain_points" text[],
	"situation_description" text,
	"generated_pitch" text NOT NULL,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "personalized_invites_invite_code_id_unique" UNIQUE("invite_code_id")
);
--> statement-breakpoint
ALTER TABLE "phase_executions" ADD COLUMN "phase_input_hash" text;--> statement-breakpoint
ALTER TABLE "phase_executions" ADD COLUMN "phase_output_hash" text;--> statement-breakpoint
ALTER TABLE "phase_executions" ADD COLUMN "proof_version" integer DEFAULT 1;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "synthesized_output" text;--> statement-breakpoint
ALTER TABLE "evaluation_responses" ADD CONSTRAINT "evaluation_responses_evaluation_set_id_evaluation_sets_id_fk" FOREIGN KEY ("evaluation_set_id") REFERENCES "public"."evaluation_sets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_sets" ADD CONSTRAINT "evaluation_sets_source_session_id_sessions_id_fk" FOREIGN KEY ("source_session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personalized_invites" ADD CONSTRAINT "personalized_invites_invite_code_id_invite_codes_id_fk" FOREIGN KEY ("invite_code_id") REFERENCES "public"."invite_codes"("id") ON DELETE no action ON UPDATE no action;