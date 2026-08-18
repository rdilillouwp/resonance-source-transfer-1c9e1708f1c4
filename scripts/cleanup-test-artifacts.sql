-- One-time cleanup: remove test-artifact sessions written to the shared DB
-- by integration test suites before the Task #1795 isolation fix.
-- Run via: psql $DATABASE_URL -f scripts/cleanup-test-artifacts.sql

BEGIN;

-- ── Step 1: Collect test artifact session IDs into a temp table ───────────
CREATE TEMP TABLE _test_session_ids AS
SELECT id FROM sessions
WHERE
  (
    (adaptive_intelligence::jsonb->>'routeFamily') = 'qualitative-advisory'
    AND (adaptive_intelligence::jsonb->>'userInput') = ''
  )
  OR standard_output LIKE 'Standard AI baseline output for Task #1544%'
  OR standard_output LIKE 'Standard AI baseline output for Task #1627%'
  OR failure_reason = 'idempotency test seed: reliable failed/failed terminal state';

DO $$ BEGIN
  RAISE NOTICE 'Test artifact sessions to delete: %', (SELECT COUNT(*) FROM _test_session_ids);
END $$;

-- ── Step 2: Delete child tables (NO ACTION FK, must go before sessions) ───

-- Evidence sub-tree
DELETE FROM evidence_decision_outcomes   WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM evidence_quarantine          WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM evidence_objects             WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM evidence_conflicts           WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM evidence_items               WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM evidence_claims              WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM claim_weight_adjustments     WHERE session_id IN (SELECT id FROM _test_session_ids);

-- Core execution records
DELETE FROM audit_logs                   WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM phase_executions             WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM synthesis_attempts           WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM session_guidance             WHERE session_id IN (SELECT id FROM _test_session_ids);

-- Output and certificate tables
DELETE FROM output_bundles               WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM decision_certificates        WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM decision_proof_objects       WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM executive_summaries          WHERE session_id IN (SELECT id FROM _test_session_ids);

-- Observability and tracking
DELETE FROM run_hardening_logs           WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM runtime_attribution_records  WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM enterprise_audit_entries     WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM falsifiability_records       WHERE run_id      IN (SELECT id FROM _test_session_ids);
DELETE FROM goal_validation_results      WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM billing_events               WHERE parse_run_id IN (
  SELECT id FROM parse_runs WHERE session_id IN (SELECT id FROM _test_session_ids)
);
DELETE FROM parse_phase_events           WHERE parse_run_id IN (
  SELECT id FROM parse_runs WHERE session_id IN (SELECT id FROM _test_session_ids)
);
DELETE FROM credits_ledger               WHERE parse_run_id IN (
  SELECT id FROM parse_runs WHERE session_id IN (SELECT id FROM _test_session_ids)
);
DELETE FROM cross_run_patterns           WHERE first_seen_run_id   IN (SELECT id FROM _test_session_ids);
DELETE FROM cross_run_patterns           WHERE latest_seen_run_id  IN (SELECT id FROM _test_session_ids);
DELETE FROM parse_runs                   WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM session_replay               WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM session_snapshot_corrections WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM symbol_extractions           WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM source_documents             WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM broad_term_definitions       WHERE session_id IN (SELECT id FROM _test_session_ids);

-- Feedback and user data
DELETE FROM feedback                     WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM outcome_feedback             WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM user_reports                 WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM nda_acceptance_events        WHERE session_id IN (SELECT id FROM _test_session_ids);

-- Analytics and behavioral
DELETE FROM behavioral_events            WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM behavioral_resonance_scores  WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM credibility_dimension_scores WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM generated_assets             WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM research_citations           WHERE session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM pattern_evolution_log        WHERE session_id IN (SELECT id FROM _test_session_ids);

-- Benchmark and evaluation
DELETE FROM auto_benchmark_cases         WHERE session_id          IN (SELECT id FROM _test_session_ids);
DELETE FROM benchmark_results            WHERE pipeline_session_id IN (SELECT id FROM _test_session_ids);
DELETE FROM evaluation_sets              WHERE source_session_id   IN (SELECT id FROM _test_session_ids);

-- Memory and cross-run
DELETE FROM memory_entries               WHERE source_session_id   IN (SELECT id FROM _test_session_ids);
DELETE FROM adaptive_memory_entries      WHERE source_session_id   IN (SELECT id FROM _test_session_ids);
DELETE FROM hardening_memory_entries     WHERE last_seen_session_id IN (SELECT id FROM _test_session_ids);

-- ── Step 3: Delete the sessions themselves ─────────────────────────────────
-- 0104 public-run debit receipts are immutable in production, but isolated
-- test artifacts must release the claim FK before deleting their sessions.
CREATE TEMP TABLE _test_public_run_claim_ids AS
SELECT DISTINCT public_run_claim_id AS claim_id
FROM sessions
WHERE id IN (SELECT id FROM _test_session_ids)
  AND public_run_claim_id IS NOT NULL;
UPDATE sessions
SET public_run_claim_id = NULL
WHERE id IN (SELECT id FROM _test_session_ids);
DELETE FROM public_run_debits d
WHERE d.claim_id IN (SELECT claim_id FROM _test_public_run_claim_ids)
  AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.public_run_claim_id = d.claim_id);
DELETE FROM sessions WHERE id IN (SELECT id FROM _test_session_ids);

DO $$ BEGIN
  RAISE NOTICE 'Cleanup complete.';
END $$;

COMMIT;
