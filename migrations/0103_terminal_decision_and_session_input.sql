-- P0 terminal authority hardening.
--
-- 1. Preserve the canonical user input outside the capped/prunable audit log.
-- 2. Give every terminal tuple a durable decision identity and exact public-body
--    hash (SHA-256 of the empty byte string for non-delivery outcomes).
-- 3. Collapse the legacy session.status='degraded' anomaly.
-- 4. Repair historical terminal tuples, validate 0057, and install a stronger
--    fully relational terminal-tuple constraint.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS session_inputs (
  session_id INTEGER PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  input_text TEXT NOT NULL,
  input_sha256 TEXT NOT NULL,
  receipt_version TEXT NOT NULL DEFAULT 'session-input-v1',
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT session_inputs_hash_shape CHECK (input_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT session_inputs_hash_matches CHECK (
    input_sha256 = encode(digest(convert_to(input_text, 'UTF8'), 'sha256'), 'hex')
  )
);

-- Old sessions stored their prompt only as a session_input audit event.  Keep
-- the earliest non-empty receipt, which is the original request, and never
-- replace it with a later retry/resume event.
INSERT INTO session_inputs (session_id, input_text, input_sha256, receipt_version, recorded_at)
SELECT DISTINCT ON (al.session_id)
  al.session_id,
  al.prompt,
  encode(digest(convert_to(al.prompt, 'UTF8'), 'sha256'), 'hex'),
  'session-input-v1-legacy-backfill',
  al.created_at
FROM audit_logs al
WHERE al.session_id IS NOT NULL
  AND al.action = 'session_input'
  AND al.prompt IS NOT NULL
  AND length(btrim(al.prompt)) > 0
ORDER BY al.session_id, al.created_at ASC, al.id ASC
ON CONFLICT (session_id) DO NOTHING;

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS terminal_decision_id TEXT,
  ADD COLUMN IF NOT EXISTS terminal_decision_body_sha256 TEXT,
  ADD COLUMN IF NOT EXISTS terminal_committed_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS terminal_commit_source TEXT;

-- Plain degraded is not a canonical session status.  Preserve its intended
-- advisory meaning using the already-supported completed_with_errors tuple.
UPDATE sessions
SET status = 'completed_with_errors',
    publication_state = 'advisory',
    publication_reason_code = 'ADVISORY_PARTIAL_GROUNDING',
    final_status = 'degraded',
    output_status = 'degraded',
    updated_at = CURRENT_TIMESTAMP
WHERE status = 'degraded';

-- A historical positive terminal row with no defensible public body is not a
-- publication.  Close it as failed rather than promoting baseline/internal
-- analysis bytes that never passed the public-output gates.
WITH positive_body AS (
  SELECT
    s.id,
    (
      SELECT CASE WHEN length(btrim(pr.rendered_body)) > 0 THEN pr.rendered_body ELSE NULL END
      FROM publication_records pr
      WHERE pr.session_id = s.id
        AND pr.is_active = TRUE
        AND s.publication_state IN ('certified', 'advisory')
        AND pr.publication_state = s.publication_state
        AND length(btrim(pr.publication_id)) > 0
        AND pr.publication_id = s.adaptive_intelligence ->> 'canonicalPublicationDecisionId'
        AND pr.internal_body_hash = encode(digest(convert_to(pr.rendered_body, 'UTF8'), 'sha256'), 'hex')
        AND pr.rendered_body_hash = encode(digest(convert_to(pr.rendered_body, 'UTF8'), 'sha256'), 'hex')
        AND COALESCE(
          NULLIF(s.adaptive_intelligence ->> 'selectedBodySha256', ''),
          NULLIF(s.adaptive_intelligence ->> 'finalPublicAnswerSha256', '')
        ) = encode(digest(convert_to(pr.rendered_body, 'UTF8'), 'sha256'), 'hex')
      ORDER BY pr.publication_version DESC
      LIMIT 1
    ) AS body
  FROM sessions s
  WHERE s.status IN ('completed', 'completed_with_errors')
)
UPDATE sessions s
SET status = 'failed',
    publication_state = 'failed',
    publication_reason_code = 'RUNTIME_FAILURE',
    final_status = 'failed',
    output_status = 'failed',
    failure_reason = COALESCE(s.failure_reason, 'historical_terminal_body_missing'),
    updated_at = CURRENT_TIMESTAMP
FROM positive_body pb
WHERE s.id = pb.id AND pb.body IS NULL;

-- Preserve the prior positive classification without upgrading advisory rows
-- to certified (or silently downgrading a certified record to advisory).
UPDATE sessions
SET status = 'completed_with_errors',
    updated_at = CURRENT_TIMESTAMP
WHERE status = 'completed' AND publication_state = 'advisory';

UPDATE sessions
SET status = 'completed',
    updated_at = CURRENT_TIMESTAMP
WHERE status = 'completed_with_errors' AND publication_state = 'certified';

-- Normalize the six canonical terminal tuples before validating constraints.
UPDATE sessions
SET publication_state = 'certified',
    publication_reason_code = 'CERTIFIED',
    final_status = 'certified',
    output_status = CASE WHEN output_status = 'certified' THEN 'certified' ELSE 'delivered' END
WHERE status = 'completed';

UPDATE sessions
SET publication_state = 'advisory',
    publication_reason_code = CASE
      WHEN publication_reason_code LIKE 'ADVISORY_%' THEN publication_reason_code
      ELSE 'ADVISORY_PARTIAL_GROUNDING'
    END,
    final_status = 'degraded',
    output_status = CASE WHEN output_status = 'delivered' THEN 'delivered' ELSE 'degraded' END
WHERE status = 'completed_with_errors';

UPDATE sessions
SET publication_state = 'withheld',
    publication_reason_code = CASE
      WHEN publication_reason_code LIKE 'WITHHELD_%' THEN publication_reason_code
      ELSE 'WITHHELD_VALIDATOR_BLOCKING'
    END,
    final_status = 'hardlocked',
    output_status = 'hardlocked'
WHERE status = 'hardlocked';

UPDATE sessions
SET publication_state = 'withheld',
    publication_reason_code = CASE
      WHEN publication_reason_code LIKE 'WITHHELD_%' THEN publication_reason_code
      ELSE 'WITHHELD_VALIDATOR_BLOCKING'
    END,
    final_status = 'hardlocked',
    output_status = 'hardlocked'
WHERE status = 'hardlocked_reviewable';

UPDATE sessions
SET publication_state = 'withheld',
    publication_reason_code = CASE
      WHEN publication_reason_code LIKE 'WITHHELD_%' THEN publication_reason_code
      ELSE 'WITHHELD_OTHER'
    END,
    final_status = 'knowledge_gap',
    output_status = 'withheld'
WHERE status = 'knowledge_gap';

UPDATE sessions
SET publication_state = 'failed',
    publication_reason_code = CASE
      WHEN publication_reason_code IN ('RUNTIME_FAILURE', 'FAILED_RECOVERABLE', 'FAILED_TERMINAL')
      THEN publication_reason_code
      ELSE 'RUNTIME_FAILURE'
    END,
    final_status = 'failed',
    output_status = 'failed'
WHERE status = 'failed';

-- Non-delivery decisions cannot retain a public body authority. Preserve the
-- record for forensics, but make it inactive before sealing the terminal row.
UPDATE publication_records pr
SET is_active = FALSE
FROM sessions s
WHERE pr.session_id = s.id
  AND pr.is_active = TRUE
  AND s.publication_state IN ('withheld', 'failed');

-- Backfill a stable receipt.  Positive decisions hash the exact body selected
-- above; non-delivery decisions hash the exact public body, which is empty.
WITH terminal_body AS (
  SELECT
    s.id,
    (
      SELECT pr.publication_id
      FROM publication_records pr
      WHERE pr.session_id = s.id AND pr.is_active = TRUE
      ORDER BY pr.publication_version DESC
      LIMIT 1
    ) AS active_publication_id,
    CASE
      WHEN s.publication_state IN ('certified', 'advisory') THEN (
        SELECT pr.rendered_body
        FROM publication_records pr
        WHERE pr.session_id = s.id AND pr.is_active = TRUE
        ORDER BY pr.publication_version DESC
        LIMIT 1
      )
      ELSE ''
    END AS body
  FROM sessions s
  WHERE s.status IN (
    'failed', 'completed', 'completed_with_errors',
    'knowledge_gap', 'hardlocked', 'hardlocked_reviewable'
  )
)
UPDATE sessions s
SET terminal_decision_body_sha256 = encode(digest(convert_to(tb.body, 'UTF8'), 'sha256'), 'hex'),
    terminal_decision_id = COALESCE(
      NULLIF(s.terminal_decision_id, ''),
      NULLIF(tb.active_publication_id, ''),
      'legacy-' || s.id::text || '-' || substr(
        encode(digest(convert_to(
          concat_ws('|', s.status, s.publication_state, s.final_status, s.output_status, tb.body),
          'UTF8'
        ), 'sha256'), 'hex'),
        1,
        32
      )
    ),
    terminal_committed_at = COALESCE(s.terminal_committed_at, s.updated_at, s.created_at, CURRENT_TIMESTAMP),
    terminal_commit_source = COALESCE(NULLIF(s.terminal_commit_source, ''), 'migration_0103_legacy_backfill')
FROM terminal_body tb
WHERE s.id = tb.id;

-- Deliberately do not manufacture a publication record from synthesized output,
-- adaptive-intelligence mirrors, baseline output, or any other candidate bytes.
-- A legacy positive row without an existing active publication was converted to
-- failed above. The migration also never rewrites publication identity, state,
-- or hashes to make a questionable record appear canonical. Only a record whose
-- preexisting ID, exact-byte hashes, state, and CPA mirror already agree may
-- survive and seed the new terminal receipt.

-- 0057 deliberately no-oped when its Drizzle-owned column was absent on a
-- bare migration fixture.  Ensure the exact constraint exists now, after the
-- schema is materialized, then require historical validation to succeed.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sessions_terminal_publication_state_not_null'
      AND conrelid = 'sessions'::regclass
  ) THEN
    ALTER TABLE sessions
      ADD CONSTRAINT sessions_terminal_publication_state_not_null
      CHECK (
        status NOT IN (
          'failed', 'completed', 'completed_with_errors',
          'knowledge_gap', 'hardlocked', 'hardlocked_reviewable'
        )
        OR publication_state IS NOT NULL
      ) NOT VALID;
  END IF;
END
$$;

ALTER TABLE sessions
  VALIDATE CONSTRAINT sessions_terminal_publication_state_not_null;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'sessions_canonical_terminal_tuple_receipt'
      AND conrelid = 'sessions'::regclass
  ) THEN
    ALTER TABLE sessions
      ADD CONSTRAINT sessions_canonical_terminal_tuple_receipt
      CHECK (
        status NOT IN (
          'failed', 'completed', 'completed_with_errors',
          'knowledge_gap', 'hardlocked', 'hardlocked_reviewable'
        )
        OR (
          terminal_decision_id IS NOT NULL
          AND length(btrim(terminal_decision_id)) > 0
          AND terminal_decision_body_sha256 ~ '^[0-9a-f]{64}$'
          AND CASE
            WHEN publication_state IN ('certified', 'advisory')
              THEN terminal_decision_body_sha256 <> 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
            ELSE terminal_decision_body_sha256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
          END
          AND terminal_committed_at IS NOT NULL
          AND terminal_commit_source IS NOT NULL
          AND length(btrim(terminal_commit_source)) > 0
          AND CASE status
            WHEN 'completed' THEN
              publication_state = 'certified'
              AND final_status = 'certified'
              AND output_status IN ('delivered', 'certified')
            WHEN 'completed_with_errors' THEN
              publication_state = 'advisory'
              AND final_status = 'degraded'
              AND output_status IN ('delivered', 'degraded')
            WHEN 'hardlocked' THEN
              publication_state = 'withheld'
              AND final_status = 'hardlocked'
              AND output_status = 'hardlocked'
            WHEN 'hardlocked_reviewable' THEN
              publication_state = 'withheld'
              AND final_status = 'hardlocked'
              AND output_status = 'hardlocked'
            WHEN 'knowledge_gap' THEN
              publication_state = 'withheld'
              AND final_status = 'knowledge_gap'
              AND output_status = 'withheld'
            WHEN 'failed' THEN
              publication_state = 'failed'
              AND final_status = 'failed'
              AND output_status = 'failed'
            ELSE FALSE
          END
        )
      ) NOT VALID;
  END IF;
END
$$;

ALTER TABLE sessions
  VALIDATE CONSTRAINT sessions_canonical_terminal_tuple_receipt;

CREATE UNIQUE INDEX IF NOT EXISTS sessions_terminal_decision_id_unique
  ON sessions (terminal_decision_id)
  WHERE terminal_decision_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_session_inputs_recorded_at
  ON session_inputs (recorded_at);
