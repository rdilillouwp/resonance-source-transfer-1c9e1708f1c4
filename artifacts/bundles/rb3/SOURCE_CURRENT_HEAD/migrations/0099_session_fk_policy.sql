-- Migration 0099: Session child-table FK policy
--
-- Inventory and classification of every table referencing sessions.id:
--   CASCADE  — ephemeral runtime data that is meaningless without the parent session
--   SET NULL — audit/memory records retained but session-unlinked after deletion
--   RESTRICT — compliance/legal records that must block session deletion
--
-- Idempotent: each block uses DROP CONSTRAINT IF EXISTS before ADD CONSTRAINT.
-- Already-correct constraints (set by earlier migrations) are not touched.
--   0066 confirmed: phase_executions, feedback, symbol_extractions,
--   generated_assets, evidence_items, evidence_objects CASCADE.
--   session_guidance, shared_records, session_receipts, phase_prerequisite_proxies,
--   publication_records were created with CASCADE in their own migrations.
--
-- Tables with no FK constraint in Drizzle schema (plain integer column):
--   validation_artifacts.session_id — no formal FK, excluded.
--   benchmark_cases.session_id      — no formal FK, excluded.

BEGIN;

-- ── CASCADE: ephemeral runtime data ──────────────────────────────────────────

ALTER TABLE output_bundles
  DROP CONSTRAINT IF EXISTS output_bundles_session_id_sessions_id_fk,
  ADD CONSTRAINT output_bundles_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE executive_summaries
  DROP CONSTRAINT IF EXISTS executive_summaries_session_id_sessions_id_fk,
  ADD CONSTRAINT executive_summaries_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE research_citations
  DROP CONSTRAINT IF EXISTS research_citations_session_id_sessions_id_fk,
  ADD CONSTRAINT research_citations_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE behavioral_resonance_scores
  DROP CONSTRAINT IF EXISTS behavioral_resonance_scores_session_id_sessions_id_fk,
  ADD CONSTRAINT behavioral_resonance_scores_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE goal_validation_results
  DROP CONSTRAINT IF EXISTS goal_validation_results_session_id_sessions_id_fk,
  ADD CONSTRAINT goal_validation_results_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE evidence_claims
  DROP CONSTRAINT IF EXISTS evidence_claims_session_id_sessions_id_fk,
  ADD CONSTRAINT evidence_claims_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE credibility_dimension_scores
  DROP CONSTRAINT IF EXISTS credibility_dimension_scores_session_id_sessions_id_fk,
  ADD CONSTRAINT credibility_dimension_scores_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE evidence_conflicts
  DROP CONSTRAINT IF EXISTS evidence_conflicts_session_id_sessions_id_fk,
  ADD CONSTRAINT evidence_conflicts_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE claim_weight_adjustments
  DROP CONSTRAINT IF EXISTS claim_weight_adjustments_session_id_sessions_id_fk,
  ADD CONSTRAINT claim_weight_adjustments_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE evidence_quarantine
  DROP CONSTRAINT IF EXISTS evidence_quarantine_session_id_sessions_id_fk,
  ADD CONSTRAINT evidence_quarantine_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE broad_term_definitions
  DROP CONSTRAINT IF EXISTS broad_term_definitions_session_id_sessions_id_fk,
  ADD CONSTRAINT broad_term_definitions_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE evidence_decision_outcomes
  DROP CONSTRAINT IF EXISTS evidence_decision_outcomes_session_id_sessions_id_fk,
  ADD CONSTRAINT evidence_decision_outcomes_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE session_snapshot_corrections
  DROP CONSTRAINT IF EXISTS session_snapshot_corrections_session_id_sessions_id_fk,
  ADD CONSTRAINT session_snapshot_corrections_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE auto_benchmark_cases
  DROP CONSTRAINT IF EXISTS auto_benchmark_cases_session_id_sessions_id_fk,
  ADD CONSTRAINT auto_benchmark_cases_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE session_replay
  DROP CONSTRAINT IF EXISTS session_replay_session_id_sessions_id_fk,
  ADD CONSTRAINT session_replay_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE runtime_attribution_records
  DROP CONSTRAINT IF EXISTS runtime_attribution_records_session_id_sessions_id_fk,
  ADD CONSTRAINT runtime_attribution_records_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE synthesis_attempts
  DROP CONSTRAINT IF EXISTS synthesis_attempts_session_id_sessions_id_fk,
  ADD CONSTRAINT synthesis_attempts_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

ALTER TABLE outcome_feedback
  DROP CONSTRAINT IF EXISTS outcome_feedback_session_id_sessions_id_fk,
  ADD CONSTRAINT outcome_feedback_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;

-- ── SET NULL: audit/memory records retained after session deletion ─────────────

-- behavioral_events: task taxonomy classifies these as session-unlinked audit history.
-- Column must be made nullable first so the ON DELETE SET NULL policy can fire.
ALTER TABLE behavioral_events
  ALTER COLUMN session_id DROP NOT NULL;

ALTER TABLE behavioral_events
  DROP CONSTRAINT IF EXISTS behavioral_events_session_id_sessions_id_fk,
  ADD CONSTRAINT behavioral_events_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL;

-- audit_logs: was CASCADE (set by 0066); changed to SET NULL so logs survive.
ALTER TABLE audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_session_id_sessions_id_fk,
  ADD CONSTRAINT audit_logs_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE pattern_evolution_log
  DROP CONSTRAINT IF EXISTS pattern_evolution_log_session_id_sessions_id_fk,
  ADD CONSTRAINT pattern_evolution_log_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE source_documents
  DROP CONSTRAINT IF EXISTS source_documents_session_id_sessions_id_fk,
  ADD CONSTRAINT source_documents_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE run_hardening_logs
  DROP CONSTRAINT IF EXISTS run_hardening_logs_session_id_sessions_id_fk,
  ADD CONSTRAINT run_hardening_logs_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE memory_entries
  DROP CONSTRAINT IF EXISTS memory_entries_source_session_id_sessions_id_fk,
  ADD CONSTRAINT memory_entries_source_session_id_sessions_id_fk
    FOREIGN KEY (source_session_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE adaptive_memory_entries
  DROP CONSTRAINT IF EXISTS adaptive_memory_entries_source_session_id_sessions_id_fk,
  ADD CONSTRAINT adaptive_memory_entries_source_session_id_sessions_id_fk
    FOREIGN KEY (source_session_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE cross_run_patterns
  DROP CONSTRAINT IF EXISTS cross_run_patterns_first_seen_run_id_sessions_id_fk,
  ADD CONSTRAINT cross_run_patterns_first_seen_run_id_sessions_id_fk
    FOREIGN KEY (first_seen_run_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE cross_run_patterns
  DROP CONSTRAINT IF EXISTS cross_run_patterns_latest_seen_run_id_sessions_id_fk,
  ADD CONSTRAINT cross_run_patterns_latest_seen_run_id_sessions_id_fk
    FOREIGN KEY (latest_seen_run_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE hardening_memory_entries
  DROP CONSTRAINT IF EXISTS hardening_memory_entries_last_seen_session_id_sessions_id_fk,
  ADD CONSTRAINT hardening_memory_entries_last_seen_session_id_sessions_id_fk
    FOREIGN KEY (last_seen_session_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE user_reports
  DROP CONSTRAINT IF EXISTS user_reports_session_id_sessions_id_fk,
  ADD CONSTRAINT user_reports_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE nda_acceptance_events
  DROP CONSTRAINT IF EXISTS nda_acceptance_events_session_id_sessions_id_fk,
  ADD CONSTRAINT nda_acceptance_events_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE parse_runs
  DROP CONSTRAINT IF EXISTS parse_runs_session_id_sessions_id_fk,
  ADD CONSTRAINT parse_runs_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE benchmark_results
  DROP CONSTRAINT IF EXISTS benchmark_results_pipeline_session_id_sessions_id_fk,
  ADD CONSTRAINT benchmark_results_pipeline_session_id_sessions_id_fk
    FOREIGN KEY (pipeline_session_id) REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE evaluation_sets
  DROP CONSTRAINT IF EXISTS evaluation_sets_source_session_id_sessions_id_fk,
  ADD CONSTRAINT evaluation_sets_source_session_id_sessions_id_fk
    FOREIGN KEY (source_session_id) REFERENCES sessions(id) ON DELETE SET NULL;

-- ── RESTRICT: compliance/legal records that block deletion ────────────────────

ALTER TABLE decision_proof_objects
  DROP CONSTRAINT IF EXISTS decision_proof_objects_session_id_sessions_id_fk,
  ADD CONSTRAINT decision_proof_objects_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE RESTRICT;

ALTER TABLE enterprise_audit_entries
  DROP CONSTRAINT IF EXISTS enterprise_audit_entries_session_id_sessions_id_fk,
  ADD CONSTRAINT enterprise_audit_entries_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE RESTRICT;

ALTER TABLE decision_certificates
  DROP CONSTRAINT IF EXISTS decision_certificates_session_id_sessions_id_fk,
  ADD CONSTRAINT decision_certificates_session_id_sessions_id_fk
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE RESTRICT;

ALTER TABLE falsifiability_records
  DROP CONSTRAINT IF EXISTS falsifiability_records_run_id_sessions_id_fk,
  ADD CONSTRAINT falsifiability_records_run_id_sessions_id_fk
    FOREIGN KEY (run_id) REFERENCES sessions(id) ON DELETE RESTRICT;

COMMIT;
