CREATE TABLE "decision_certificates" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"certificate_hash" text NOT NULL,
	"input_hash" text NOT NULL,
	"constraint_selection_snapshot" json NOT NULL,
	"validated_fields" json NOT NULL,
	"v2_output" text NOT NULL,
	"validation_results" json NOT NULL,
	"timestamp_chain" json NOT NULL,
	"generated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "decision_certificates_session_id_unique" UNIQUE("session_id"),
	CONSTRAINT "decision_certificates_certificate_hash_unique" UNIQUE("certificate_hash")
);
--> statement-breakpoint
CREATE TABLE "decision_proof_objects" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"proof_version" integer DEFAULT 1 NOT NULL,
	"protocol_version" text,
	"execution_version" text,
	"input_hash" text NOT NULL,
	"decision" text NOT NULL,
	"primary_risk" text NOT NULL,
	"reasoning_fingerprint" text NOT NULL,
	"constraint_map" json NOT NULL,
	"confidence" real NOT NULL,
	"execution_hash" text NOT NULL,
	"replay_data" json NOT NULL,
	"timestamp" text NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "decision_proof_objects_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
CREATE TABLE "enterprise_audit_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"input" text NOT NULL,
	"constraints" json NOT NULL,
	"decision" text NOT NULL,
	"risk" text NOT NULL,
	"reasoning_fingerprint" text NOT NULL,
	"confidence" real NOT NULL,
	"execution_path" json NOT NULL,
	"proof_hash" text NOT NULL,
	"timestamps" json NOT NULL,
	"metadata" json,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
ALTER TABLE "claim_weight_adjustments" DROP CONSTRAINT "claim_weight_adjustments_claim_id_evidence_claims_id_fk";
--> statement-breakpoint
ALTER TABLE "claim_weight_adjustments" DROP CONSTRAINT "claim_weight_adjustments_source_conflict_id_evidence_conflicts_id_fk";
--> statement-breakpoint
ALTER TABLE "credibility_dimension_scores" DROP CONSTRAINT "credibility_dimension_scores_claim_id_evidence_claims_id_fk";
--> statement-breakpoint
ALTER TABLE "evidence_claims" DROP CONSTRAINT "evidence_claims_evidence_item_id_evidence_items_id_fk";
--> statement-breakpoint
ALTER TABLE "evidence_conflicts" DROP CONSTRAINT "evidence_conflicts_claim_id_a_evidence_claims_id_fk";
--> statement-breakpoint
ALTER TABLE "evidence_conflicts" DROP CONSTRAINT "evidence_conflicts_claim_id_b_evidence_claims_id_fk";
--> statement-breakpoint
ALTER TABLE "evidence_decision_outcomes" DROP CONSTRAINT "evidence_decision_outcomes_evidence_item_id_evidence_items_id_fk";
--> statement-breakpoint
ALTER TABLE "evidence_quarantine" DROP CONSTRAINT "evidence_quarantine_claim_id_evidence_claims_id_fk";
--> statement-breakpoint
ALTER TABLE "evidence_quarantine" DROP CONSTRAINT "evidence_quarantine_evidence_item_id_evidence_items_id_fk";
--> statement-breakpoint
ALTER TABLE "phase_executions" ADD COLUMN "infrastructure_retries" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "phase_executions" ADD COLUMN "execution_unit_id" text;--> statement-breakpoint
ALTER TABLE "phase_executions" ADD COLUMN "execution_mode" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "execution_version" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "protocol_version" text;--> statement-breakpoint
ALTER TABLE "decision_certificates" ADD CONSTRAINT "decision_certificates_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_proof_objects" ADD CONSTRAINT "decision_proof_objects_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enterprise_audit_entries" ADD CONSTRAINT "enterprise_audit_entries_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_weight_adjustments" ADD CONSTRAINT "claim_weight_adjustments_claim_id_evidence_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."evidence_claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_weight_adjustments" ADD CONSTRAINT "claim_weight_adjustments_source_conflict_id_evidence_conflicts_id_fk" FOREIGN KEY ("source_conflict_id") REFERENCES "public"."evidence_conflicts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credibility_dimension_scores" ADD CONSTRAINT "credibility_dimension_scores_claim_id_evidence_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."evidence_claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_claims" ADD CONSTRAINT "evidence_claims_evidence_item_id_evidence_items_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "public"."evidence_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_conflicts" ADD CONSTRAINT "evidence_conflicts_claim_id_a_evidence_claims_id_fk" FOREIGN KEY ("claim_id_a") REFERENCES "public"."evidence_claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_conflicts" ADD CONSTRAINT "evidence_conflicts_claim_id_b_evidence_claims_id_fk" FOREIGN KEY ("claim_id_b") REFERENCES "public"."evidence_claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_decision_outcomes" ADD CONSTRAINT "evidence_decision_outcomes_evidence_item_id_evidence_items_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "public"."evidence_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_quarantine" ADD CONSTRAINT "evidence_quarantine_claim_id_evidence_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."evidence_claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_quarantine" ADD CONSTRAINT "evidence_quarantine_evidence_item_id_evidence_items_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "public"."evidence_items"("id") ON DELETE cascade ON UPDATE no action;