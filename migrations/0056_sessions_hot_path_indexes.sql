CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
CREATE INDEX IF NOT EXISTS idx_sessions_created_at ON sessions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_invite_code_id ON sessions(invite_code_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user_session_id ON sessions(user_session_id);
