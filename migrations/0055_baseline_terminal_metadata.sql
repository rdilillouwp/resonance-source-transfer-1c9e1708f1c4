-- Task #1547: Add baseline_error_code and baseline_completed_at columns to sessions.
-- baseline_error_code: machine-readable terminal failure reason code.
-- baseline_completed_at: timestamp when baseline reached a terminal state.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS baseline_error_code text;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS baseline_completed_at timestamp;
