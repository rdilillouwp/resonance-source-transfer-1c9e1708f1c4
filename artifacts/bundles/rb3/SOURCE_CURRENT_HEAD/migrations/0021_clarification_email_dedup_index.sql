CREATE UNIQUE INDEX IF NOT EXISTS audit_logs_clarification_timeout_email_sent_unique
  ON audit_logs (session_id)
  WHERE action = 'clarification_timeout_email_sent';
