CREATE TABLE "psych_hypotheses" (
  "id" serial PRIMARY KEY NOT NULL,
  "account_id" integer NOT NULL,
  "family_key" text NOT NULL,
  "hypothesis_text" text NOT NULL,
  "confidence" real DEFAULT 0.5 NOT NULL,
  "confidence_factors" jsonb NOT NULL,
  "status" text DEFAULT 'candidate' NOT NULL,
  "supporting_evidence" text[] DEFAULT '{}'::text[] NOT NULL,
  "contradicting_evidence" text[] DEFAULT '{}'::text[] NOT NULL,
  "domain_family" text NOT NULL,
  CONSTRAINT "psych_hypotheses_domain_family_check" CHECK (domain_family IN ('relationship', 'identity', 'grief', 'career', 'ethics', 'self_worth', 'conflict')),
  "source_phase" text NOT NULL,
  "decay_rate" real DEFAULT 0.04 NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "last_exercised_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
  CONSTRAINT "psych_hypotheses_status_check" CHECK (status IN ('candidate', 'corroborated', 'contradicted', 'retired'))
);--> statement-breakpoint
ALTER TABLE "psych_hypotheses" ADD CONSTRAINT "psych_hypotheses_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE CASCADE ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "psych_hypotheses_account_family_unique" ON "psych_hypotheses" USING btree ("account_id","family_key");
