CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  weight INTEGER NOT NULL DEFAULT 1,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS subtopics (
  id TEXT PRIMARY KEY,
  topic_id TEXT NOT NULL,
  name TEXT NOT NULL,
  weight INTEGER NOT NULL DEFAULT 1,
  archived_at TEXT,
  FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE,
  UNIQUE(topic_id, name)
);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  topic_snapshot_json TEXT NOT NULL,
  prompt TEXT NOT NULL,
  expected_key_points_json TEXT NOT NULL,
  answer TEXT NOT NULL,
  hints_json TEXT NOT NULL,
  follow_up TEXT NOT NULL,
  exercise_json TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (topic_id) REFERENCES topics(id)
);

CREATE TABLE IF NOT EXISTS attempts (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  session_id TEXT,
  kind TEXT NOT NULL,
  answer_or_code TEXT NOT NULL,
  feedback_json TEXT NOT NULL,
  score INTEGER NOT NULL,
  hint_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (question_id) REFERENCES questions(id),
  UNIQUE(request_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  config_json TEXT NOT NULL,
  started_at TEXT NOT NULL,
  deadline_at TEXT,
  ended_at TEXT,
  score REAL
);

CREATE TABLE IF NOT EXISTS session_items (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  started_at TEXT NOT NULL,
  hint_count INTEGER NOT NULL DEFAULT 0,
  answer TEXT,
  attempt_id TEXT,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (question_id) REFERENCES questions(id),
  FOREIGN KEY (attempt_id) REFERENCES attempts(id)
);

CREATE TABLE IF NOT EXISTS review_cards (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL UNIQUE,
  box INTEGER NOT NULL DEFAULT 0,
  due_at TEXT NOT NULL,
  last_attempt_id TEXT,
  FOREIGN KEY (question_id) REFERENCES questions(id),
  FOREIGN KEY (last_attempt_id) REFERENCES attempts(id)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  job_title TEXT NOT NULL,
  company TEXT NOT NULL,
  job_description TEXT NOT NULL,
  user_input TEXT NOT NULL DEFAULT '',
  cover_letter TEXT,
  successful INTEGER NOT NULL DEFAULT 0,
  feedback TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS design_sessions (
  id TEXT PRIMARY KEY,
  scenario TEXT NOT NULL,
  messages_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS design_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  feedback_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS practice_sessions (
  id TEXT PRIMARY KEY,
  exercise_type TEXT NOT NULL,
  code TEXT NOT NULL,
  result_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS prompt_overrides (
  key TEXT PRIMARY KEY,
  template TEXT NOT NULL
);
