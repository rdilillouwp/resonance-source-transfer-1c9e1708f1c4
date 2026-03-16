CREATE TABLE "access_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"company" text,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"admin_note" text,
	"invite_code_id" integer,
	"ip" text,
	"reviewed_at" timestamp,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_auth_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"ip" text NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"reset_at" timestamp NOT NULL,
	CONSTRAINT "admin_auth_attempts_ip_unique" UNIQUE("ip")
);
--> statement-breakpoint
CREATE TABLE "api_access_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"company" text,
	"use_case" text NOT NULL,
	"expected_volume" text,
	"usage_type" text NOT NULL,
	"referral_source" text,
	"invite_code_id" integer,
	"ip" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"admin_note" text,
	"org_id" integer,
	"reviewed_at" timestamp,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"parse_run_id" integer NOT NULL,
	"org_id" integer NOT NULL,
	"credits_charged" integer NOT NULL,
	"tier_id" integer NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "billing_events_parse_run_id_unique" UNIQUE("parse_run_id")
);
--> statement-breakpoint
CREATE TABLE "credits_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"amount" integer NOT NULL,
	"type" text NOT NULL,
	"description" text,
	"parse_run_id" integer,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"key_hash" text NOT NULL,
	"key_prefix" text NOT NULL,
	"label" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_used_at" timestamp,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "api_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "protocol_tiers" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"phase_range" text NOT NULL,
	"credit_cost" integer NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "protocol_tiers_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "app_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer,
	"phase_execution_id" integer,
	"action" text NOT NULL,
	"prompt" text,
	"output" text,
	"details" json,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "behavioral_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"signal_type" text NOT NULL,
	"signal_value" numeric(10, 4),
	"element_id" text,
	"metadata" json,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "behavioral_pattern_archive" (
	"id" serial PRIMARY KEY NOT NULL,
	"pattern_id" text NOT NULL,
	"symbol_stack" text[] DEFAULT '{}'::text[] NOT NULL,
	"tone_code" text,
	"archetype_prediction" text,
	"behavioral_signals" json,
	"research_citation_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"engagement_score" integer DEFAULT 0 NOT NULL,
	"conversion_score" integer DEFAULT 0 NOT NULL,
	"resonance_rating" integer DEFAULT 0 NOT NULL,
	"occurrence_count" integer DEFAULT 1 NOT NULL,
	"confidence" integer DEFAULT 0 NOT NULL,
	"is_emergent" boolean DEFAULT false NOT NULL,
	"matched_session_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "behavioral_pattern_archive_pattern_id_unique" UNIQUE("pattern_id")
);
--> statement-breakpoint
CREATE TABLE "behavioral_resonance_scores" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"symbolic_strength" integer DEFAULT 0 NOT NULL,
	"emotional_alignment" integer DEFAULT 0 NOT NULL,
	"identity_resonance" integer DEFAULT 0 NOT NULL,
	"behavioral_confirmation" integer DEFAULT 0 NOT NULL,
	"combined_score" integer DEFAULT 0 NOT NULL,
	"research_backed_dimensions" json,
	"citation_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "behavioral_resonance_scores_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
CREATE TABLE "billing_api_keys" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"key_hash" text NOT NULL,
	"key_prefix" text NOT NULL,
	"label" text,
	"scopes" text[] DEFAULT '{parse}'::text[] NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"last_used_at" timestamp,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing_organizations" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"plan_name" text DEFAULT 'free' NOT NULL,
	"credit_balance" numeric(12, 4) DEFAULT '0' NOT NULL,
	"contact_email" text,
	"notes" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "billing_organizations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "broad_term_definitions" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"term_name" text NOT NULL,
	"local_operational_definition" text NOT NULL,
	"measurable_indicators" text[] DEFAULT '{}'::text[] NOT NULL,
	"ambiguity_notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claim_objects" (
	"id" serial PRIMARY KEY NOT NULL,
	"evidence_id" integer NOT NULL,
	"claim_text" text NOT NULL,
	"claim_type" text NOT NULL,
	"source_attribution" text,
	"provenance_chain" json,
	"is_memory_eligible" boolean DEFAULT false NOT NULL,
	"memory_ineligible_reason" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claim_weight_adjustments" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"claim_id" integer NOT NULL,
	"pre_conflict_weight" numeric(5, 4) NOT NULL,
	"post_conflict_weight" numeric(5, 4) NOT NULL,
	"adjustment_reason" text NOT NULL,
	"source_conflict_id" integer,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "credibility_dimension_scores" (
	"id" serial PRIMARY KEY NOT NULL,
	"claim_id" integer NOT NULL,
	"session_id" integer NOT NULL,
	"traceability" numeric(5, 4) DEFAULT '0' NOT NULL,
	"verification" numeric(5, 4) DEFAULT '0' NOT NULL,
	"methodological_quality" numeric(5, 4) DEFAULT '0' NOT NULL,
	"sample_adequacy" numeric(5, 4) DEFAULT '0' NOT NULL,
	"domain_relevance" numeric(5, 4) DEFAULT '0' NOT NULL,
	"temporal_relevance" numeric(5, 4) DEFAULT '0' NOT NULL,
	"independence" numeric(5, 4) DEFAULT '0' NOT NULL,
	"internal_consistency" numeric(5, 4) DEFAULT '0' NOT NULL,
	"cross_evidence_consistency" numeric(5, 4) DEFAULT '0' NOT NULL,
	"falsifiability" numeric(5, 4) DEFAULT '0' NOT NULL,
	"construct_precision" numeric(5, 4) DEFAULT '0' NOT NULL,
	"manipulation_risk" numeric(5, 4) DEFAULT '0' NOT NULL,
	"base_credibility_score" numeric(5, 4) DEFAULT '0' NOT NULL,
	"evidentiary_strength" numeric(5, 4) DEFAULT '0' NOT NULL,
	"reasoning_weight" numeric(5, 4) DEFAULT '0' NOT NULL,
	"research_specific" json,
	"telemetry_specific" json,
	"survey_specific" json,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "credibility_scores" (
	"id" serial PRIMARY KEY NOT NULL,
	"claim_id" integer NOT NULL,
	"traceability" real DEFAULT 0 NOT NULL,
	"verification" real DEFAULT 0 NOT NULL,
	"methodological_quality" real DEFAULT 0 NOT NULL,
	"sample_adequacy" real DEFAULT 0 NOT NULL,
	"domain_relevance" real DEFAULT 0 NOT NULL,
	"temporal_relevance" real DEFAULT 0 NOT NULL,
	"independence" real DEFAULT 0 NOT NULL,
	"internal_consistency" real DEFAULT 0 NOT NULL,
	"cross_evidence_consistency" real DEFAULT 0 NOT NULL,
	"falsifiability" real DEFAULT 0 NOT NULL,
	"construct_precision" real DEFAULT 0 NOT NULL,
	"manipulation_risk" real DEFAULT 0 NOT NULL,
	"base_credibility_score" real DEFAULT 0 NOT NULL,
	"scoring_history" json,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cross_run_patterns" (
	"id" serial PRIMARY KEY NOT NULL,
	"pattern_id" text NOT NULL,
	"pattern_type" text NOT NULL,
	"canonization_status" text DEFAULT 'candidate_pattern' NOT NULL,
	"first_seen_run_id" integer,
	"latest_seen_run_id" integer,
	"occurrence_count" integer DEFAULT 1 NOT NULL,
	"confidence_score" integer DEFAULT 0 NOT NULL,
	"linked_phases" text[] DEFAULT '{}'::text[] NOT NULL,
	"linked_symbols" text[] DEFAULT '{}'::text[] NOT NULL,
	"linked_identity_tiers" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"linked_emotional_geometry" json,
	"linked_tone_codes" text[] DEFAULT '{}'::text[] NOT NULL,
	"linked_compositional_hash" text,
	"linked_audience_resonance" json,
	"linked_myth_recursion" json,
	"linked_clss_range" json,
	"linked_use_case" text,
	"linked_platform_risks" text[] DEFAULT '{}'::text[] NOT NULL,
	"drift_warnings" json,
	"suggested_canon_name" text,
	"layer_type" text DEFAULT 'emergent_note' NOT NULL,
	"matched_run_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"pattern_signature" text NOT NULL,
	"notes" text,
	"memory_status" text DEFAULT 'eligible' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "cross_run_patterns_pattern_signature_unique" UNIQUE("pattern_signature")
);
--> statement-breakpoint
CREATE TABLE "ecpe_pattern_memory" (
	"id" serial PRIMARY KEY NOT NULL,
	"claim_id" integer NOT NULL,
	"pattern_signature" text NOT NULL,
	"credibility_score" real NOT NULL,
	"strength_score" real NOT NULL,
	"reasoning_weight" real NOT NULL,
	"independent_source_count" integer DEFAULT 0 NOT NULL,
	"has_unresolved_contradictions" boolean DEFAULT false NOT NULL,
	"memory_status" text DEFAULT 'PENDING' NOT NULL,
	"stored_by" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "emergent_functions" (
	"id" serial PRIMARY KEY NOT NULL,
	"ef_id" text NOT NULL,
	"detection_class" text NOT NULL,
	"registry_bucket" text NOT NULL,
	"approval_status" text DEFAULT 'Observed' NOT NULL,
	"recurrence_count" integer DEFAULT 1 NOT NULL,
	"observed_phases" text[] NOT NULL,
	"modules_involved" text[] NOT NULL,
	"trigger_conditions" text[] NOT NULL,
	"behavior_summary" text NOT NULL,
	"input_pattern" text,
	"output_impact" text,
	"system_impact" text,
	"user_dependency_score" integer DEFAULT 0 NOT NULL,
	"generalization_score" integer DEFAULT 0 NOT NULL,
	"risk_classification" text DEFAULT 'Low' NOT NULL,
	"candidate_module_name" text,
	"signature_hash" text NOT NULL,
	"emergence_confidence_score" integer DEFAULT 0 NOT NULL,
	"confidence_breakdown" json,
	"graph_node_id" text NOT NULL,
	"parent_nodes" text[] DEFAULT '{}'::text[] NOT NULL,
	"child_nodes" text[] DEFAULT '{}'::text[] NOT NULL,
	"is_seed" boolean DEFAULT false NOT NULL,
	"seed_match" text,
	"notes" text,
	"first_seen_session_id" integer,
	"last_seen_session_id" integer,
	"seen_in_session_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "emergent_functions_ef_id_unique" UNIQUE("ef_id")
);
--> statement-breakpoint
CREATE TABLE "emergent_stress_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"input_text" text NOT NULL,
	"config" json NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"current_branch_index" integer DEFAULT 0,
	"branch_results" json,
	"ef_count" integer DEFAULT 0 NOT NULL,
	"branch_session_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"ef_ids_found" text[] DEFAULT '{}'::text[] NOT NULL,
	"termination_reason" text,
	"diagnostic_report" json,
	"started_at" timestamp,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "emergent_stress_runs_run_id_unique" UNIQUE("run_id")
);
--> statement-breakpoint
CREATE TABLE "entitlements" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"tier_id" integer NOT NULL,
	"monthly_credits" integer NOT NULL,
	"max_concurrency" integer DEFAULT 2 NOT NULL,
	"rate_limit_per_minute" integer DEFAULT 10 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"evidence_item_id" integer NOT NULL,
	"session_id" integer NOT NULL,
	"claim_id" text NOT NULL,
	"claim_text" text NOT NULL,
	"claim_category" text NOT NULL,
	"claim_target" text,
	"claim_scope" text,
	"temporal_scope" text,
	"population_scope" text,
	"measurement_type" text,
	"normalized_text" text,
	"original_source_reference" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_conflicts" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"claim_id_a" integer NOT NULL,
	"claim_id_b" integer NOT NULL,
	"scope_mismatch" boolean DEFAULT false NOT NULL,
	"measurement_mismatch" boolean DEFAULT false NOT NULL,
	"reliability_asymmetry" boolean DEFAULT false NOT NULL,
	"independence_check" boolean DEFAULT false NOT NULL,
	"temporal_sequence_check" boolean DEFAULT false NOT NULL,
	"conflict_status" text DEFAULT 'no_real_conflict' NOT NULL,
	"conflict_type" text DEFAULT 'no_conflict' NOT NULL,
	"construct_alignment" numeric(5, 4) DEFAULT '0' NOT NULL,
	"population_alignment" numeric(5, 4) DEFAULT '0' NOT NULL,
	"temporal_alignment" numeric(5, 4) DEFAULT '0' NOT NULL,
	"artifact_alignment" numeric(5, 4) DEFAULT '0' NOT NULL,
	"measurement_alignment" numeric(5, 4) DEFAULT '0' NOT NULL,
	"conflict_severity" numeric(5, 4) DEFAULT '0' NOT NULL,
	"credibility_asymmetry" numeric(5, 4) DEFAULT '0' NOT NULL,
	"source_independence" numeric(5, 4) DEFAULT '0' NOT NULL,
	"resolution_rule" text,
	"winning_claim_id" integer,
	"losing_claim_id" integer,
	"merged_interpretation" text,
	"memory_effect" text DEFAULT 'none' NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_decision_outcomes" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"evidence_item_id" integer NOT NULL,
	"decision_class" integer NOT NULL,
	"decision_label" text NOT NULL,
	"can_influence_predictions" boolean DEFAULT false NOT NULL,
	"can_eliminate_models" boolean DEFAULT false NOT NULL,
	"can_enter_memory" boolean DEFAULT false NOT NULL,
	"reasoning" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"evidence_item_id" text NOT NULL,
	"raw_text" text NOT NULL,
	"source_name" text,
	"source_type" text NOT NULL,
	"source_class" text,
	"evidence_type" text NOT NULL,
	"collection_context" text,
	"timestamp_or_date_range" text,
	"target_model" text,
	"source_default_prior" numeric(4, 2) DEFAULT '0.50' NOT NULL,
	"base_credibility_score" numeric(5, 4),
	"evidentiary_strength" numeric(5, 4),
	"reasoning_weight" numeric(5, 4),
	"decision_class" integer,
	"elimination_privilege" boolean DEFAULT false NOT NULL,
	"memory_status" text DEFAULT 'ineligible' NOT NULL,
	"explanatory_notes" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_objects" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer,
	"run_id" text NOT NULL,
	"source_type" text NOT NULL,
	"evidence_type" text NOT NULL,
	"raw_content" text NOT NULL,
	"normalized_content" text,
	"source_metadata" json,
	"transformation_history" json,
	"is_quarantined" boolean DEFAULT false NOT NULL,
	"quarantine_reason" text,
	"is_flagged_adversarial" boolean DEFAULT false NOT NULL,
	"admin_override" json,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_quarantine" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"claim_id" integer NOT NULL,
	"evidence_item_id" integer NOT NULL,
	"quarantine_reason" text NOT NULL,
	"quarantine_status" text DEFAULT 'active' NOT NULL,
	"review_notes" text,
	"can_influence_elimination" boolean DEFAULT false NOT NULL,
	"can_enter_memory" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "executive_summaries" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"risk_level" text NOT NULL,
	"key_findings" json NOT NULL,
	"emergent_flags" json,
	"recommendations" json,
	"execution_time_ms" integer,
	"model_used" text,
	"summary_text" text NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "executive_summaries_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
CREATE TABLE "feedback" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer,
	"rating" integer NOT NULL,
	"comment" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "generated_assets" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"image_base64" text NOT NULL,
	"prompt" text NOT NULL,
	"size" text DEFAULT '1024x1024' NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "invite_codes" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"label" text,
	"max_uses" integer DEFAULT 1 NOT NULL,
	"use_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "invite_codes_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "ip_bans" (
	"id" serial PRIMARY KEY NOT NULL,
	"ip" text NOT NULL,
	"offense_count" integer DEFAULT 1 NOT NULL,
	"is_permanent" boolean DEFAULT false NOT NULL,
	"banned_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now(),
	CONSTRAINT "ip_bans_ip_unique" UNIQUE("ip")
);
--> statement-breakpoint
CREATE TABLE "ip_intelligence" (
	"id" serial PRIMARY KEY NOT NULL,
	"ip" text NOT NULL,
	"city" text,
	"region" text,
	"country" text,
	"country_code" text,
	"isp" text,
	"org" text,
	"as_number" text,
	"timezone" text,
	"is_vpn" boolean DEFAULT false NOT NULL,
	"is_proxy" boolean DEFAULT false NOT NULL,
	"is_hosting" boolean DEFAULT false NOT NULL,
	"lat" text,
	"lon" text,
	"lookup_status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "ip_intelligence_ip_unique" UNIQUE("ip")
);
--> statement-breakpoint
CREATE TABLE "log_sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"start_date" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"conversation_id" integer NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"contact_email" text NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "output_bundles" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"bundle" json NOT NULL,
	"protocol_version" text,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "output_bundles_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
CREATE TABLE "parse_phase_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"parse_run_id" integer NOT NULL,
	"phase_id" text NOT NULL,
	"status" text NOT NULL,
	"duration_ms" integer,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "parse_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"api_key_id" integer NOT NULL,
	"session_id" integer,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"tier_id" integer NOT NULL,
	"input" text NOT NULL,
	"credits_cost" integer NOT NULL,
	"result" json,
	"error_message" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "pattern_evolution_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"pattern_id" integer NOT NULL,
	"session_id" integer,
	"event_type" text NOT NULL,
	"previous_values" json,
	"new_values" json,
	"details" json,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "paypal_customers" (
	"id" serial PRIMARY KEY NOT NULL,
	"invite_code_id" integer NOT NULL,
	"paypal_payer_id" text NOT NULL,
	"paypal_subscription_id" text,
	"status" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "paypal_customers_invite_code_id_unique" UNIQUE("invite_code_id"),
	CONSTRAINT "paypal_customers_paypal_payer_id_unique" UNIQUE("paypal_payer_id")
);
--> statement-breakpoint
CREATE TABLE "paypal_webhook_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"processed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "paypal_webhook_events_event_id_unique" UNIQUE("event_id")
);
--> statement-breakpoint
CREATE TABLE "phase_executions" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"phase_id" text NOT NULL,
	"status" text NOT NULL,
	"retries" integer DEFAULT 0 NOT NULL,
	"external_constraint_retries" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "protocols" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"version" text NOT NULL,
	"description" text,
	"definition" json NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reasoning_weights" (
	"id" serial PRIMARY KEY NOT NULL,
	"claim_id" integer NOT NULL,
	"directness" real DEFAULT 0 NOT NULL,
	"effect_magnitude" real DEFAULT 0 NOT NULL,
	"specificity" real DEFAULT 0 NOT NULL,
	"claim_type_weight" real DEFAULT 0 NOT NULL,
	"replication_support" real DEFAULT 0 NOT NULL,
	"strength_score" real DEFAULT 0 NOT NULL,
	"reasoning_weight" real DEFAULT 0 NOT NULL,
	"elimination_eligible" boolean DEFAULT false NOT NULL,
	"elimination_condition" text,
	"memory_eligible" boolean DEFAULT false NOT NULL,
	"memory_ineligible_reason" text,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "research_citations" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"paper_title" text NOT NULL,
	"authors" text[] DEFAULT '{}'::text[] NOT NULL,
	"year" integer,
	"doi" text,
	"source_api" text NOT NULL,
	"abstract_excerpt" text,
	"relevance_score" integer DEFAULT 0 NOT NULL,
	"query_terms" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "resonance_patterns" (
	"id" serial PRIMARY KEY NOT NULL,
	"symbol_cluster" text[] DEFAULT '{}'::text[] NOT NULL,
	"tone_cluster" text[] DEFAULT '{}'::text[] NOT NULL,
	"archetype_cluster" text[] DEFAULT '{}'::text[] NOT NULL,
	"behavior_signature" json,
	"average_resonance_score" numeric(8, 4) DEFAULT '0' NOT NULL,
	"confidence" numeric(5, 4) DEFAULT '0' NOT NULL,
	"occurrence_count" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"memory_status" text DEFAULT 'eligible' NOT NULL,
	"session_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"first_seen" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"last_seen" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"protocol_id" integer NOT NULL,
	"provider" text NOT NULL,
	"status" text NOT NULL,
	"current_phase_index" integer DEFAULT 0 NOT NULL,
	"phase_route" json,
	"route_profile" text,
	"client_ip" text,
	"invite_code_id" integer,
	"user_session_id" integer,
	"standard_output" text,
	"standard_error" text,
	"runtime_layers" json,
	"comparison_group_id" text,
	"prior_session_id" integer,
	"prior_context" text,
	"analysis_type" json,
	"symbol_stack" json,
	"tone_code" json,
	"archetype_prediction" json,
	"behavioral_signals" json,
	"research_citations" json,
	"device_info" json,
	"engagement_score" real,
	"conversion_score" real,
	"resonance_rating" real,
	"objective_scores" json,
	"execution_mode" text DEFAULT 'user' NOT NULL,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "symbol_extractions" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" integer NOT NULL,
	"lens" text NOT NULL,
	"symbols" text[] NOT NULL,
	"raw_section" text,
	"created_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "user_profiles" (
	"id" serial PRIMARY KEY NOT NULL,
	"identifier_type" text NOT NULL,
	"identifier_value" text NOT NULL,
	"risk_score" integer,
	"risk_breakdown" json,
	"psych_profile" json,
	"behavioral_summary" json,
	"last_analyzed_at" timestamp,
	"created_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"invite_code_id" integer NOT NULL,
	"session_token" text NOT NULL,
	"has_run" boolean DEFAULT false NOT NULL,
	"is_admin" boolean DEFAULT false NOT NULL,
	"terms_accepted_at" timestamp,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "user_sessions_session_token_unique" UNIQUE("session_token")
);
--> statement-breakpoint
ALTER TABLE "access_requests" ADD CONSTRAINT "access_requests_invite_code_id_invite_codes_id_fk" FOREIGN KEY ("invite_code_id") REFERENCES "public"."invite_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_access_requests" ADD CONSTRAINT "api_access_requests_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_parse_run_id_parse_runs_id_fk" FOREIGN KEY ("parse_run_id") REFERENCES "public"."parse_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_tier_id_protocol_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."protocol_tiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credits_ledger" ADD CONSTRAINT "credits_ledger_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_phase_execution_id_phase_executions_id_fk" FOREIGN KEY ("phase_execution_id") REFERENCES "public"."phase_executions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "behavioral_events" ADD CONSTRAINT "behavioral_events_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "behavioral_resonance_scores" ADD CONSTRAINT "behavioral_resonance_scores_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_api_keys" ADD CONSTRAINT "billing_api_keys_org_id_billing_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."billing_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "broad_term_definitions" ADD CONSTRAINT "broad_term_definitions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_objects" ADD CONSTRAINT "claim_objects_evidence_id_evidence_objects_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."evidence_objects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_weight_adjustments" ADD CONSTRAINT "claim_weight_adjustments_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_weight_adjustments" ADD CONSTRAINT "claim_weight_adjustments_claim_id_evidence_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."evidence_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_weight_adjustments" ADD CONSTRAINT "claim_weight_adjustments_source_conflict_id_evidence_conflicts_id_fk" FOREIGN KEY ("source_conflict_id") REFERENCES "public"."evidence_conflicts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credibility_dimension_scores" ADD CONSTRAINT "credibility_dimension_scores_claim_id_evidence_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."evidence_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credibility_dimension_scores" ADD CONSTRAINT "credibility_dimension_scores_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credibility_scores" ADD CONSTRAINT "credibility_scores_claim_id_claim_objects_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claim_objects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cross_run_patterns" ADD CONSTRAINT "cross_run_patterns_first_seen_run_id_sessions_id_fk" FOREIGN KEY ("first_seen_run_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cross_run_patterns" ADD CONSTRAINT "cross_run_patterns_latest_seen_run_id_sessions_id_fk" FOREIGN KEY ("latest_seen_run_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ecpe_pattern_memory" ADD CONSTRAINT "ecpe_pattern_memory_claim_id_claim_objects_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claim_objects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_tier_id_protocol_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."protocol_tiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_claims" ADD CONSTRAINT "evidence_claims_evidence_item_id_evidence_items_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "public"."evidence_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_claims" ADD CONSTRAINT "evidence_claims_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_conflicts" ADD CONSTRAINT "evidence_conflicts_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_conflicts" ADD CONSTRAINT "evidence_conflicts_claim_id_a_evidence_claims_id_fk" FOREIGN KEY ("claim_id_a") REFERENCES "public"."evidence_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_conflicts" ADD CONSTRAINT "evidence_conflicts_claim_id_b_evidence_claims_id_fk" FOREIGN KEY ("claim_id_b") REFERENCES "public"."evidence_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_decision_outcomes" ADD CONSTRAINT "evidence_decision_outcomes_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_decision_outcomes" ADD CONSTRAINT "evidence_decision_outcomes_evidence_item_id_evidence_items_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "public"."evidence_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_items" ADD CONSTRAINT "evidence_items_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_objects" ADD CONSTRAINT "evidence_objects_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_quarantine" ADD CONSTRAINT "evidence_quarantine_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_quarantine" ADD CONSTRAINT "evidence_quarantine_claim_id_evidence_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."evidence_claims"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_quarantine" ADD CONSTRAINT "evidence_quarantine_evidence_item_id_evidence_items_id_fk" FOREIGN KEY ("evidence_item_id") REFERENCES "public"."evidence_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "executive_summaries" ADD CONSTRAINT "executive_summaries_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generated_assets" ADD CONSTRAINT "generated_assets_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "output_bundles" ADD CONSTRAINT "output_bundles_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parse_phase_events" ADD CONSTRAINT "parse_phase_events_parse_run_id_parse_runs_id_fk" FOREIGN KEY ("parse_run_id") REFERENCES "public"."parse_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parse_runs" ADD CONSTRAINT "parse_runs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parse_runs" ADD CONSTRAINT "parse_runs_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parse_runs" ADD CONSTRAINT "parse_runs_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parse_runs" ADD CONSTRAINT "parse_runs_tier_id_protocol_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."protocol_tiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pattern_evolution_log" ADD CONSTRAINT "pattern_evolution_log_pattern_id_resonance_patterns_id_fk" FOREIGN KEY ("pattern_id") REFERENCES "public"."resonance_patterns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pattern_evolution_log" ADD CONSTRAINT "pattern_evolution_log_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "paypal_customers" ADD CONSTRAINT "paypal_customers_invite_code_id_invite_codes_id_fk" FOREIGN KEY ("invite_code_id") REFERENCES "public"."invite_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phase_executions" ADD CONSTRAINT "phase_executions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reasoning_weights" ADD CONSTRAINT "reasoning_weights_claim_id_claim_objects_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claim_objects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_citations" ADD CONSTRAINT "research_citations_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_protocol_id_protocols_id_fk" FOREIGN KEY ("protocol_id") REFERENCES "public"."protocols"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "symbol_extractions" ADD CONSTRAINT "symbol_extractions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_invite_code_id_invite_codes_id_fk" FOREIGN KEY ("invite_code_id") REFERENCES "public"."invite_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "parse_runs_org_idempotency_idx" ON "parse_runs" USING btree ("org_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "user_profiles_identity_idx" ON "user_profiles" USING btree ("identifier_type","identifier_value");