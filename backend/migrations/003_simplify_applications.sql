ALTER TABLE applications ADD COLUMN cv_file_name TEXT;
ALTER TABLE applications ADD COLUMN cv_text TEXT;
ALTER TABLE applications ADD COLUMN job_url TEXT NOT NULL DEFAULT '';
