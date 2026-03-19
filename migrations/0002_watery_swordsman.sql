ALTER TABLE "credits_ledger" ALTER COLUMN "amount" SET DATA TYPE numeric(12, 2);--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "notify_email" text;--> statement-breakpoint
ALTER TABLE "credibility_scores" ADD CONSTRAINT "credibility_scores_claim_id_unique" UNIQUE("claim_id");