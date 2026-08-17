ALTER TABLE "claim_objects" DROP CONSTRAINT IF EXISTS "claim_objects_evidence_id_evidence_objects_id_fk";--> statement-breakpoint
ALTER TABLE "claim_objects" ADD CONSTRAINT "claim_objects_evidence_id_evidence_objects_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."evidence_objects"("id") ON DELETE CASCADE ON UPDATE no action;
