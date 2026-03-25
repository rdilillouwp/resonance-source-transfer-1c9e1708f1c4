CREATE TABLE "calibration_profiles" (
	"id" serial PRIMARY KEY NOT NULL,
	"invite_code_id" integer NOT NULL,
	"tone_primary" text NOT NULL,
	"tone_tolerance_score" integer NOT NULL,
	"symbolic_literacy_score" integer NOT NULL,
	"emotional_depth_score" integer NOT NULL,
	"decision_style" text NOT NULL,
	"identity_tier" text NOT NULL,
	"context_primary" text NOT NULL,
	"context_secondary" text[],
	"work_type" text,
	"cross_context_gap" text NOT NULL,
	"user_goal_text" text,
	"raw_answers" json NOT NULL,
	"personalized_landing" json,
	"completed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "calibration_profiles_invite_code_id_unique" UNIQUE("invite_code_id")
);
--> statement-breakpoint
ALTER TABLE "invite_codes" ADD COLUMN "adaptive_calibration_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "calibration_profiles" ADD CONSTRAINT "calibration_profiles_invite_code_id_invite_codes_id_fk" FOREIGN KEY ("invite_code_id") REFERENCES "public"."invite_codes"("id") ON DELETE no action ON UPDATE no action;