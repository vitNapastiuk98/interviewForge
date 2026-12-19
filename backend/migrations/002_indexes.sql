CREATE INDEX IF NOT EXISTS idx_attempts_question_created ON attempts(question_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_kind_started ON sessions(kind, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_session_items_session ON session_items(session_id, position);
CREATE INDEX IF NOT EXISTS idx_review_cards_due ON review_cards(due_at);
