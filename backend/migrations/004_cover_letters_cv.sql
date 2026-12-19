ALTER TABLE applications ADD COLUMN files_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE applications ADD COLUMN draft_letter TEXT NOT NULL DEFAULT '';
ALTER TABLE applications ADD COLUMN revision_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE applications ADD COLUMN accepted_at TEXT;

CREATE TABLE IF NOT EXISTS cv_documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  job_url TEXT NOT NULL DEFAULT '',
  job_description TEXT NOT NULL DEFAULT '',
  files_json TEXT NOT NULL DEFAULT '[]',
  user_input TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  draft_content TEXT NOT NULL DEFAULT '',
  successful INTEGER NOT NULL DEFAULT 0,
  feedback TEXT NOT NULL DEFAULT '',
  revision_notes TEXT NOT NULL DEFAULT '',
  accepted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
