CREATE TABLE "benchmark_cases" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"prompt" text NOT NULL,
	"baseline_output" text NOT NULL,
	"protocol_output" text NOT NULL,
	"protocol_status" text DEFAULT 'completed' NOT NULL,
	"what_baseline_missed" text NOT NULL,
	"what_protocol_added" text NOT NULL,
	"verdict" text DEFAULT 'protocol_win' NOT NULL,
	"confidence" text DEFAULT 'high' NOT NULL,
	"evaluator_rationale" text NOT NULL,
	"source_type" text DEFAULT 'controlled_case' NOT NULL,
	"session_id" integer,
	"baseline_issues" text[] DEFAULT '{}'::text[] NOT NULL,
	"protocol_advantages" text[] DEFAULT '{}'::text[] NOT NULL,
	"methodology_label" text,
	"approved" boolean DEFAULT false NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "benchmark_cases_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "referrals" (
	"id" serial PRIMARY KEY NOT NULL,
	"referrer_invite_code_id" integer NOT NULL,
	"referred_access_request_id" integer,
	"referred_invite_code_id" integer,
	"referred_completed_run" boolean DEFAULT false NOT NULL,
	"reward_granted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rewards_claimed" (
	"id" serial PRIMARY KEY NOT NULL,
	"invite_code_id" integer NOT NULL,
	"reward_type" text NOT NULL,
	"metadata" json,
	"granted_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
ALTER TABLE "access_requests" ADD COLUMN "referred_by" text;--> statement-breakpoint
ALTER TABLE "invite_codes" ADD COLUMN "referral_slug" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "last_phase_completed_at" timestamp;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referrer_invite_code_id_invite_codes_id_fk" FOREIGN KEY ("referrer_invite_code_id") REFERENCES "public"."invite_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referred_access_request_id_access_requests_id_fk" FOREIGN KEY ("referred_access_request_id") REFERENCES "public"."access_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referred_invite_code_id_invite_codes_id_fk" FOREIGN KEY ("referred_invite_code_id") REFERENCES "public"."invite_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rewards_claimed" ADD CONSTRAINT "rewards_claimed_invite_code_id_invite_codes_id_fk" FOREIGN KEY ("invite_code_id") REFERENCES "public"."invite_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rewards_claimed_code_type_idx" ON "rewards_claimed" USING btree ("invite_code_id","reward_type");--> statement-breakpoint
CREATE UNIQUE INDEX "phase_executions_session_phase_unique" ON "phase_executions" USING btree ("session_id","phase_id");--> statement-breakpoint
ALTER TABLE "invite_codes" ADD CONSTRAINT "invite_codes_referral_slug_unique" UNIQUE("referral_slug");