CREATE TABLE IF NOT EXISTS job_listings (
  id TEXT PRIMARY KEY,
  canonical_url TEXT NOT NULL UNIQUE,
  fingerprint TEXT NOT NULL,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  location_raw TEXT NOT NULL DEFAULT '',
  work_mode TEXT NOT NULL DEFAULT 'unknown',
  remote_regions_json TEXT NOT NULL DEFAULT '[]',
  remote_evidence TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  employment_type TEXT NOT NULL DEFAULT '',
  salary TEXT NOT NULL DEFAULT '',
  posted_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_job_listings_fingerprint ON job_listings(fingerprint);
CREATE INDEX IF NOT EXISTS idx_job_listings_posted ON job_listings(posted_at DESC);
CREATE INDEX IF NOT EXISTS idx_job_listings_work_mode ON job_listings(work_mode);
CREATE INDEX IF NOT EXISTS idx_job_listings_source ON job_listings(source);

CREATE TABLE IF NOT EXISTS saved_job_searches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  query_json TEXT NOT NULL,
  autopilot INTEGER NOT NULL DEFAULT 0,
  cadence_minutes INTEGER NOT NULL DEFAULT 360,
  last_run_at TEXT,
  next_run_at TEXT,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS job_applications (
  id TEXT PRIMARY KEY,
  job_listing_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'shortlisted',
  notes TEXT NOT NULL DEFAULT '',
  application_id TEXT,
  cv_document_id TEXT,
  applied_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (job_listing_id) REFERENCES job_listings(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_job_applications_status ON job_applications(status);
